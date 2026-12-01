-- ==============================================================
-- SGDA V5 — REPARATION CIBLEE (2026-12-01)
-- A executer dans Supabase > SQL Editor, une seule fois.
-- Idempotent : peut etre rejoue sans risque.
--
-- 1) Convertit les colonnes "date" en timestamptz sans casser les
--    vues dependantes (v5_surveillances, v5_plannings, v5_aerodromes) :
--    le helper sauvegarde les vues, les supprime, convertit, puis les
--    recree a l'identique (colonnes, options et GRANT compris).
-- 2) Complete la table delegations (colonnes manquantes + contrainte
--    statut alignee sur les valeurs ecrites par l'application).
-- ==============================================================

-- 12.0 HELPER — changement de type d'une colonne en présence de vues.
-- PostgreSQL refuse ALTER COLUMN ... TYPE lorsqu'une vue (ou vue matérialisée)
-- dépend de la colonne :
--   ERROR 0A000: cannot alter type of a column used by a view or rule
--   DETAIL: rule _RETURN on view v5_surveillances depends on column "date_debut"
-- Ce helper sauvegarde les définitions des vues dépendantes (directes et
-- indirectes), les supprime, convertit la colonne, puis les recrée à
-- l'identique (liste de colonnes et options type security_invoker comprises).
-- Idempotent : ne fait rien si la colonne n'est plus du type source.
-- La fonction est supprimée en fin de script (PARTIE C) pour ne pas laisser
-- de RPC exécutable inutile.
CREATE OR REPLACE FUNCTION public.sgda_alter_column_type(
  p_table       text,
  p_colonne     text,
  p_type_source text,   -- udt_name attendu : date, int2, _uuid, timestamptz…
  p_type_cible  text,   -- type SQL cible : timestamptz, integer, text[]…
  p_using       text    -- expression USING : date_debut::timestamptz…
) RETURNS void
LANGUAGE plpgsql
AS $fn$
DECLARE
  vue  record;
  gr   record;
  vues jsonb := '[]'::jsonb;
  i    int;
  n    int;
  v    jsonb;
  opts text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name   = p_table
       AND column_name  = p_colonne
       AND udt_name     = p_type_source
  ) THEN
    RETURN;
  END IF;

  -- 1) Vues dépendantes, de la plus profonde (dépendant d'une autre vue) à la
  --    plus directe (dépendant de la table).
  FOR vue IN
    WITH RECURSIVE deps AS (
      SELECT DISTINCT c.oid AS oid, 1 AS depth
        FROM pg_depend d
        JOIN pg_rewrite rw  ON rw.oid = d.objid
        JOIN pg_class c     ON c.oid = rw.ev_class
        JOIN pg_class t     ON t.oid = d.refobjid
        JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = d.refobjsubid
       WHERE t.relnamespace = 'public'::regnamespace
         AND t.relname       = p_table
         AND a.attname       = p_colonne
         AND c.relkind IN ('v','m')
         AND c.oid <> t.oid
      UNION ALL
      SELECT DISTINCT c2.oid, deps.depth + 1
        FROM deps
        JOIN pg_depend d2   ON d2.refobjid = deps.oid
        JOIN pg_rewrite rw2 ON rw2.oid = d2.objid
        JOIN pg_class c2    ON c2.oid = rw2.ev_class
       WHERE c2.relkind IN ('v','m') AND c2.oid <> deps.oid
    ), uniq AS (
      SELECT oid, max(depth) AS depth FROM deps GROUP BY oid
    )
    SELECT n.nspname AS schema_name,
           c.relname AS view_name,
           c.relkind AS kind,
           -- pg_get_viewdef termine parfois par un « ; » : on le retire, sinon
           -- « CREATE VIEW … AS <def> » produirait un point-virgule en trop.
           regexp_replace(pg_get_viewdef(c.oid, true), ';\s*$', '') AS definition,
           (SELECT string_agg(quote_ident(a2.attname), ', ' ORDER BY a2.attnum)
              FROM pg_attribute a2
             WHERE a2.attrelid = c.oid AND a2.attnum > 0 AND NOT a2.attisdropped) AS cols,
           c.reloptions AS options,
           COALESCE((
             SELECT jsonb_agg(jsonb_build_object(
                      'grantee', CASE WHEN g.grantee = 0 THEN 'PUBLIC'
                                      ELSE quote_ident(pg_get_userbyid(g.grantee)) END,
                      'priv',    g.privilege_type,
                      'grantable', g.is_grantable))
               FROM aclexplode(c.relacl) g
           ), '[]'::jsonb) AS grants
      FROM uniq
      JOIN pg_class c     ON c.oid = uniq.oid
      JOIN pg_namespace n ON n.oid = c.relnamespace
     ORDER BY uniq.depth DESC
  LOOP
    vues := vues || jsonb_build_object(
      'schema', vue.schema_name,
      'name',   vue.view_name,
      'kind',   vue.kind,
      'def',    vue.definition,
      'cols',   vue.cols,
      'opts',   to_jsonb(vue.options),
      'grants', vue.grants
    );
    IF vue.kind = 'm' THEN
      EXECUTE format('DROP MATERIALIZED VIEW IF EXISTS %I.%I', vue.schema_name, vue.view_name);
    ELSE
      EXECUTE format('DROP VIEW IF EXISTS %I.%I', vue.schema_name, vue.view_name);
    END IF;
  END LOOP;

  -- 2) Conversion de la colonne.
  EXECUTE format('ALTER TABLE public.%I ALTER COLUMN %I TYPE %s USING %s',
                 p_table, p_colonne, p_type_cible, p_using);

  -- 3) Recréation dans l'ordre des dépendances (vues directes d'abord).
  n := jsonb_array_length(vues);
  IF n > 0 THEN
    n := n - 1;
    FOR i IN REVERSE n..0 LOOP
      v := vues -> i;
      IF v->>'kind' = 'm' THEN
        EXECUTE format('CREATE MATERIALIZED VIEW %I.%I (%s) AS %s WITH DATA',
                       v->>'schema', v->>'name', v->>'cols', v->>'def');
      ELSE
        EXECUTE format('CREATE OR REPLACE VIEW %I.%I (%s) AS %s',
                       v->>'schema', v->>'name', v->>'cols', v->>'def');
      END IF;
      IF jsonb_typeof(v->'opts') = 'array' THEN
        SELECT string_agg(o.opt, ', ') INTO opts
          FROM jsonb_array_elements_text(v->'opts') AS o(opt);
        IF opts IS NOT NULL THEN
          EXECUTE format('ALTER %s %I.%I SET (%s)',
                         CASE WHEN v->>'kind' = 'm' THEN 'MATERIALIZED VIEW' ELSE 'VIEW' END,
                         v->>'schema', v->>'name', opts);
        END IF;
      END IF;
      -- Restaure les GRANT explicites (anon / authenticated / service_role…).
      -- Un DROP VIEW perd les privilèges : sans cela, PostgREST renverrait 401.
      IF jsonb_typeof(v->'grants') = 'array' THEN
        FOR gr IN SELECT value FROM jsonb_array_elements(v->'grants') LOOP
          EXECUTE format('GRANT %s ON %s %I.%I TO %s%s',
                         gr.value->>'priv',
                         CASE WHEN v->>'kind' = 'm' THEN 'MATERIALIZED VIEW' ELSE 'VIEW' END,
                         v->>'schema', v->>'name',
                         gr.value->>'grantee',
                         CASE WHEN (gr.value->>'grantable')::boolean
                              THEN ' WITH GRANT OPTION' ELSE '' END);
        END LOOP;
      END IF;
    END LOOP;
  END IF;
END;
$fn$;

-- La fonction ne doit jamais être exposée en RPC (PostgREST expose les
-- fonctions du schéma public aux rôles anon/authenticated par défaut).
DO $$ BEGIN
  EXECUTE 'REVOKE ALL ON FUNCTION public.sgda_alter_column_type(text,text,text,text,text) FROM PUBLIC';
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.sgda_alter_column_type(text,text,text,text,text) FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.sgda_alter_column_type(text,text,text,text,text) FROM authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.sgda_alter_column_type(text,text,text,text,text) FROM service_role';
  END IF;
END $$;

-- -- 1) Conversions de type -------------------------------------
DO $$ BEGIN
  PERFORM public.sgda_alter_column_type('aerodromes', 'maturite_sgs', 'int2', 'integer', 'maturite_sgs::integer');
  PERFORM public.sgda_alter_column_type('surveillances', 'date_debut', 'date', 'timestamptz', 'date_debut::timestamptz');
  PERFORM public.sgda_alter_column_type('surveillances', 'date_fin',   'date', 'timestamptz', 'date_fin::timestamptz');
  PERFORM public.sgda_alter_column_type('plannings',     'date_debut', 'date', 'timestamptz', 'date_debut::timestamptz');
  PERFORM public.sgda_alter_column_type('plannings',     'date_fin',   'date', 'timestamptz', 'date_fin::timestamptz');
  PERFORM public.sgda_alter_column_type('ecarts_redaction', 'item_ids', '_uuid', 'text[]', 'item_ids::text[]');
END $$;

-- -- 2) Table delegations --------------------------------------
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS created_at              TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS updated_at              TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS domaine_nom             TEXT;
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS type_surveillance       TEXT;
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS items_count             INTEGER;
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS checklist_signature_url TEXT;
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS checklist_signe_le      TIMESTAMPTZ;
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS ecarts_signature_url    TEXT;
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS ecarts_signes_le        TIMESTAMPTZ;
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS transmis_le             TIMESTAMPTZ;

UPDATE delegations SET statut = 'assigne'
 WHERE statut IS NULL OR statut NOT IN (
   'assigne','checklist_en_cours','checklist_signee',
   'ecarts_en_cours','ecarts_signes','transmis_chef',
   'en_cours','termine','bloque'
 );
ALTER TABLE delegations DROP CONSTRAINT IF EXISTS delegations_statut_check;
ALTER TABLE delegations ADD CONSTRAINT delegations_statut_check CHECK (statut IN (
  'assigne','checklist_en_cours','checklist_signee',
  'ecarts_en_cours','ecarts_signes','transmis_chef',
  'en_cours','termine','bloque'
));
ALTER TABLE delegations ALTER COLUMN statut SET DEFAULT 'assigne';

-- -- 3) Nettoyage du helper ------------------------------------
DROP FUNCTION IF EXISTS public.sgda_alter_column_type(text, text, text, text, text);

-- Verification : doit renvoyer 4 lignes en timestamptz.
SELECT table_name, column_name, data_type
  FROM information_schema.columns
 WHERE table_schema = 'public'
   AND table_name IN ('surveillances','plannings')
   AND column_name IN ('date_debut','date_fin')
 ORDER BY table_name, column_name;
