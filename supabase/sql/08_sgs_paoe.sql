-- ============================================================
-- SGDA V5 ? Partie 08/18 : ?valuation SGS PAOE (section 12)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- SECTION 12 — ÉVALUATION SGS PAOE (OACI Annexe 19)
-- Migration de maturite_sgs de 1-5 vers 0-100
-- Ajout de maturite_sgs_detaille (JSONB) et statut_sgs
-- ============================================================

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
          -- PostgreSQL n'accepte pas « GRANT … ON VIEW » : les vues et vues
          -- matérialisées se voient accorder leurs privilèges via « ON TABLE ».
          EXECUTE format('GRANT %s ON TABLE %I.%I TO %s%s',
                         gr.value->>'priv',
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

-- 12.A Ajouter / migrer les colonnes SGS
-- ⚡ FIX 2026-05-21 : L'ancienne contrainte CHECK (maturite_sgs BETWEEN 1 AND 5)
--    bloquait l'UPDATE de migration car les nouvelles valeurs (25, 50, 75, 100)
--    violent la plage 1-5.  On la supprime EN PREMIER, avant tout UPDATE.
DO $$
BEGIN
  -- ── Étape 1 : Supprimer l'ancienne contrainte CHECK ──────────
  -- Safe que la contrainte soit sur l'échelle 1-5 ou 0-100.
  ALTER TABLE aerodromes DROP CONSTRAINT IF EXISTS aerodromes_maturite_sgs_check;

  -- ── Étape 2 : Créer la colonne si elle n'existe pas ──────────
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'aerodromes' AND column_name = 'maturite_sgs'
  ) THEN
    ALTER TABLE aerodromes ADD COLUMN maturite_sgs integer DEFAULT 50;
  END IF;

  -- ── Étape 3 : Changer le type smallint → integer si besoin ───
  -- La vue v5_aerodromes (schéma hérité) dépend de la colonne : le helper
  -- sauvegarde les vues dépendantes, change le type, puis les recrée.
  PERFORM public.sgda_alter_column_type(
    'aerodromes', 'maturite_sgs', 'int2', 'integer', 'maturite_sgs::integer'
  );

  -- ── Étape 4 : Migrer les données encore sur l'échelle 1-5 ────
  -- Couvre : migration initiale + ré-exécution partielle.
  -- Les valeurs déjà sur 0-100 (> 5) ne sont pas touchées.
  UPDATE aerodromes
  SET maturite_sgs = (maturite_sgs - 1) * 25
  WHERE maturite_sgs BETWEEN 1 AND 5;

  -- ── Étape 5 : Corriger les valeurs hors plage (sécurité) ─────
  UPDATE aerodromes
  SET maturite_sgs = 50
  WHERE maturite_sgs IS NULL OR maturite_sgs < 0 OR maturite_sgs > 100;

  -- ── Étape 6 : Remettre la contrainte sur la bonne plage ──────
  ALTER TABLE aerodromes
    ADD CONSTRAINT aerodromes_maturite_sgs_check
    CHECK (maturite_sgs >= 0 AND maturite_sgs <= 100);

  -- ── Étape 7 : Colonnes complémentaires SGS ───────────────────
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'aerodromes' AND column_name = 'maturite_sgs_detaille'
  ) THEN
    ALTER TABLE aerodromes ADD COLUMN maturite_sgs_detaille jsonb;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'aerodromes' AND column_name = 'statut_sgs'
  ) THEN
    ALTER TABLE aerodromes ADD COLUMN statut_sgs varchar(20) DEFAULT 'complet';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'aerodromes' AND column_name = 'sgs_checklist_template'
  ) THEN
    ALTER TABLE aerodromes ADD COLUMN sgs_checklist_template jsonb;
  END IF;
END $$;

-- 12.A.1 Valeur par défaut pour les nouveaux aérodromes
ALTER TABLE aerodromes ALTER COLUMN maturite_sgs SET DEFAULT 50;
ALTER TABLE aerodromes ALTER COLUMN statut_sgs SET DEFAULT 'complet';

-- 12.B Index pour les requêtes de filtrage par statut SGS
CREATE INDEX IF NOT EXISTS idx_aerodromes_statut_sgs ON aerodromes(statut_sgs);
CREATE INDEX IF NOT EXISTS idx_aerodromes_maturite_sgs ON aerodromes(maturite_sgs);

-- 12.C Commentaire sur les colonnes
COMMENT ON COLUMN aerodromes.maturite_sgs IS 'Score de maturité SGS 0-100 (modèle PAOE: P=25, A=50, O=75, E=100)';
COMMENT ON COLUMN aerodromes.maturite_sgs_detaille IS 'Détail de l''évaluation SGS: 5 composantes × éléments PAOE (JSONB)';
COMMENT ON COLUMN aerodromes.statut_sgs IS 'Type de SGS: complet, simplifie (hélistation), non_applicable (piste sans personnel)';

-- ============================================================
-- FIN DU FICHIER — SGDA v5 RLS FINAL CORRIGÉ + SGS PAOE
-- ============================================================

-- ============================================================
