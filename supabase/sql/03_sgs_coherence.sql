-- ============================================================
-- SGDA V5 ? Sch?ma SQL : lot 03/08
-- SGS PAOE et colonnes de coh?rence code ? SQL
-- Regroupe les anciennes parties : 08_sgs_paoe, 09_colonnes_coherence_1, 10_colonnes_coherence_2
-- Idempotent ? ex?cuter les lots 01 ? 08 dans l'ordre dans Supabase SQL Editor.
-- ============================================================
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

-- ============================================================
-- SOURCE: ancienne partie supabase/sql/09_colonnes_coherence_1.sql
-- ============================================================

-- ============================================================
-- SGDA V5 ? Partie 09/18 : Colonnes de coh?rence code/SQL 1/2 (section 13.A ? 13.I)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- SECTION 13 — COLONNES MANQUANTES (cohérence code ↔ SQL)
-- Généré le : 2026-05-21
-- ✅ Idempotent : safe à ré-exécuter
-- ✅ Couvre toutes les colonnes utilisées dans datastore.ts et store.ts
-- ============================================================

-- 13.A SURVEILLANCES — colonnes core
DO $$ BEGIN
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS planning_id            uuid;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS type                   varchar(30) DEFAULT 'programmee';
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS portee                 jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS equipe_ids             jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS chef_id                uuid;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS date_debut             timestamptz;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS date_fin               timestamptz;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS statut                 varchar(30) DEFAULT 'planifiee';
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS score_global           integer DEFAULT 0;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS observations           text;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS justification_declenchement text;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS suggestions_maintien   jsonb;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS rapport_html           text;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS rapport_type           varchar(20);
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS rapport_fichier_url    text;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS rapport_fichier_nom    text;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS rapport_signe_par      text;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS rapport_signe_le       timestamptz;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS rapport_sig_url        text;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS rapport_pdf_url        text;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS checklist_pdf_url      text;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS lettre_html            text;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS lettre_signee_url      text;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS signatures_checklist   jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS signatures_ecarts      jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS signatures_rapport     jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS transmitted_at         timestamptz;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS created_at             timestamptz DEFAULT now();
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS updated_at             timestamptz DEFAULT now();
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS created_by             uuid;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS updated_by             uuid;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS progression            integer DEFAULT 0;
ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS checklist_hierarchy    jsonb DEFAULT '[]'::jsonb;
ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS sgs_evaluation_prepa     jsonb;
ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS sgs_evaluation_signee_le timestamptz;
ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS sgs_ecarts_signes_le     timestamptz;
ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS checklist_suivi_ecarts   jsonb;
ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS checklist_pac            jsonb;
ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS rapport_sections         text;
ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS rapport_versions         text;
ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS deleted_by             uuid;
END $$;

-- 13.A.0 DRIFT DE TYPE — date_debut/date_fin doivent être timestamptz.
-- Sur les bases existantes ces colonnes ont été créées en `date` : un
-- ADD COLUMN IF NOT EXISTS ne change pas un type existant, donc l'heure de
-- début/fin était tronquée à la journée. Les vues de compatibilité
-- (v5_surveillances…) dépendent de ces colonnes : le helper les sauvegarde,
-- les recrée à l'identique autour de la conversion.
DO $$ BEGIN
  PERFORM public.sgda_alter_column_type(
    'surveillances', 'date_debut', 'date', 'timestamptz', 'date_debut::timestamptz'
  );
  PERFORM public.sgda_alter_column_type(
    'surveillances', 'date_fin', 'date', 'timestamptz', 'date_fin::timestamptz'
  );
END $$;

-- 13.A.b RAPPORT_TYPE — contrainte d'intégrité
-- Le rapport peut être soit rédigé (redige/importe) soit chargé tel quel (charge).
-- 'importe' = document externe (.docx) importé et modifiable (éditeur TipTap/Word libre).
DO $$
BEGIN
  -- Répare d'abord les valeurs obsolètes pour que l'ajout de la contrainte
  -- ne bloque pas sur des lignes existantes (ex: 'importe' d'anciennes versions).
  UPDATE surveillances
     SET rapport_type = CASE
           WHEN rapport_fichier_url IS NOT NULL THEN 'charge'
           WHEN rapport_sections IS NOT NULL OR rapport_html IS NOT NULL OR rapport_pdf_url IS NOT NULL THEN 'redige'
           ELSE 'redige'
         END
   WHERE rapport_type IS NOT NULL AND rapport_type NOT IN ('redige','importe','charge');

  ALTER TABLE surveillances DROP CONSTRAINT IF EXISTS surveillances_rapport_type_check;
  ALTER TABLE surveillances ADD CONSTRAINT surveillances_rapport_type_check
    CHECK (rapport_type IN ('redige','importe','charge'));
END $$;


-- 13.B ECARTS — colonnes core
DO $$ BEGIN
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS surveillance_id             uuid;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS evenement_id                uuid;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS domaine                     varchar(50);
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS reference                   varchar(50);
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS ref_reglementaire           text;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS libelle                     text;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS niveau_risque               varchar(20);
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS niveau_maturite             varchar(20);
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS cellule_risque_oaci         varchar(10);
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS probabilite_risque          integer;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS gravite_risque              varchar(5);
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS justification_risque_ia     text;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS cellule_ia_suggeree         varchar(10);
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS statut                      varchar(30) DEFAULT 'ouvert';
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS delai_pac                   timestamptz;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS delai_regularisation        timestamptz;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS inspecteur_ref_id           uuid;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS responsable_id              uuid;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS date_detection              timestamptz;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS cout_estime                 numeric(10,2);
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS pac                         jsonb;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS evaluation_pac              jsonb;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS preuves                     jsonb;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS validation_preuves          jsonb;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS validation_chef             jsonb;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS retard_inspecteur           boolean DEFAULT false;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS evaluation_niveau_risque    jsonb;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS cloture_le                  timestamptz;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS motif_cloture               varchar(30);
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS fusionne_vers_id            uuid;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS fusion_depuis_id            uuid;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS rappels_envoyes             jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS created_at                  timestamptz DEFAULT now();
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS updated_at                  timestamptz DEFAULT now();
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS deleted_by                  uuid;
END $$;

-- 13.B-bis ECARTS_REDACTION — colonnes manquantes (miroir d'ecarts)
DO $$ BEGIN
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS domaine                    varchar(50);
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS reference                  varchar(50);
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS ref_reglementaire          text;
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS libelle                    text;
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS niveau_risque              varchar(20);
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS cellule_risque_oaci        varchar(10);
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS probabilite_risque         integer;
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS gravite_risque             varchar(5);
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS justification_risque_ia    text;
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS cellule_ia_suggeree        varchar(10);
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS created_at                 timestamptz DEFAULT now();
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS updated_at                 timestamptz DEFAULT now();
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS item_ids                   text[];
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS surveillance_id            uuid;
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS aerodrome_id               varchar(10);
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS created_by                 uuid;
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS updated_by                 uuid;
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS niveau                     varchar(20);
  -- Convertir item_ids de uuid[] vers text[] si nécessaire (les IDs checklist ne sont pas des UUID)
  -- Le helper recrée les vues dépendantes autour de la conversion.
  PERFORM public.sgda_alter_column_type(
    'ecarts_redaction', 'item_ids', '_uuid', 'text[]', 'item_ids::text[]'
  );
END $$;

-- 13.C PLANNINGS — colonnes manquantes
DO $$ BEGIN
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS type                     varchar(30) DEFAULT 'programmee';
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS date_debut               timestamptz;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS date_fin                 timestamptz;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS portee                   jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS equipe_ids               jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS chef_id                  uuid;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS statut                   varchar(30) DEFAULT 'planifiee';
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS priorite                 varchar(20);
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS objectifs                text;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS observations             text;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS est_proposition          boolean DEFAULT false;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS annee_cible              integer;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS surveillance_id          uuid;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS sgs_evaluation_prepa     jsonb;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS created_at               timestamptz DEFAULT now();
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS updated_at               timestamptz DEFAULT now();
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS deleted_by               uuid;
  -- Colonnes ajoutées par planningGenerator (2026-05-29)
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS rappels_envoyes         jsonb DEFAULT '{}'::jsonb;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS confirme_le             timestamptz;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS confirme_par            text;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS date_confirmee          timestamptz;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS motif_report            text;
  -- Permettre chef_id NULL pour les surveillances auto-créées
  ALTER TABLE plannings ALTER COLUMN chef_id DROP NOT NULL;
END $$;

-- 13.C.0 DRIFT DE TYPE — mêmes colonnes que surveillances (voir 13.A.0).
DO $$ BEGIN
  PERFORM public.sgda_alter_column_type(
    'plannings', 'date_debut', 'date', 'timestamptz', 'date_debut::timestamptz'
  );
  PERFORM public.sgda_alter_column_type(
    'plannings', 'date_fin', 'date', 'timestamptz', 'date_fin::timestamptz'
  );
END $$;

-- 13.D AERODROMES — colonnes manquantes
DO $$ BEGIN
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS type                    varchar(30);
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS type_entite             varchar(50);
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS categorie_sslia         varchar(20);
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS region                  varchar(50);
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS exploitant_id           uuid;
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS exploitant_nom          text;
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS exploitant_adresse      text;
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS exploitant_telephone    text;
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS statut                  varchar(20) DEFAULT 'actif';
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS lat                     numeric(10,7);
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS lon                     numeric(10,7);
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS altitude                integer;
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS piste_principale        jsonb;
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS infrastructure_complexite jsonb;
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS helistation             jsonb;
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS horaires                text;
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS aides_visuelles         jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS contacts                jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS homologue_le            date;
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS numero_homologation     varchar(50);
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS statut_certification    varchar(30) DEFAULT 'non_certifie';
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS certifie_le             date;
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS numero_certificat       varchar(50);
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS created_at              timestamptz DEFAULT now();
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS updated_at              timestamptz DEFAULT now();
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS deleted_by              uuid;
END $$;

COMMENT ON COLUMN aerodromes.homologue_le         IS 'Date d''homologation de l''aérodrome (délivrée par l''autorité compétente)';
COMMENT ON COLUMN aerodromes.numero_homologation  IS 'Numéro de décision d''homologation (ex: HOM/ANACIM/2024/001)';
COMMENT ON COLUMN aerodromes.statut_certification IS 'Statut : certifie | homologue | non_certifie | non_homologue';
COMMENT ON COLUMN aerodromes.certifie_le          IS 'Date de délivrance du certificat (aérodromes internationaux)';
COMMENT ON COLUMN aerodromes.numero_certificat    IS 'Numéro du certificat ANACIM (ex: ANACIM/CERT/2024/001)';

-- 13.E UTILISATEURS — colonnes manquantes
DO $$ BEGIN
  ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS telephone             text;
  ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS password_temporaire   boolean DEFAULT false;
  ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS notifications_sms     boolean DEFAULT false;
  ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS matricule             varchar(30);
  ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS service               varchar(50);
  ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS last_login            timestamptz;
  ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS competences           jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS specialites           jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS notification_email    text;
  ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS deleted_by            uuid;
  -- updated_at : le Dashboard Supabase a créé un trigger "handle_updated_at"
  -- qui référence NEW.updated_at ; sans cette colonne, chaque INSERT/UPDATE
  -- échoue avec `record "new" has no field "updated_at"`.
  ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS updated_at            timestamptz DEFAULT now();
END $$;

-- 13.E.b — Contrainte FK utilisateurs.aerodrome_id → aerodromes(id) ON DELETE SET NULL
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_utilisateurs_aerodrome'
  ) THEN
    ALTER TABLE utilisateurs
      ADD CONSTRAINT fk_utilisateurs_aerodrome
      FOREIGN KEY (aerodrome_id) REFERENCES aerodromes(id)
      ON DELETE SET NULL;
  END IF;
END $$;

-- 13.E.c — FK dossiers.inspecteur_id → utilisateurs(id) : ON DELETE SET NULL
-- (contrainte créée via l'UI Supabase qui bloquait la suppression des
-- utilisateurs ayant des dossiers assignés)
DO $$
DECLARE
  v_fk text;
BEGIN
  SELECT conname INTO v_fk
  FROM pg_constraint
  WHERE conrelid = 'dossiers'::regclass
    AND contype = 'f'
    AND confrelid = 'utilisateurs'::regclass
    AND conname LIKE 'dossiers_inspecteur_id_fkey%'
  LIMIT 1;

  IF v_fk IS NOT NULL THEN
    EXECUTE format('ALTER TABLE dossiers DROP CONSTRAINT %I', v_fk);
  END IF;
END $$;
ALTER TABLE dossiers
  ADD CONSTRAINT dossiers_inspecteur_id_fkey
  FOREIGN KEY (inspecteur_id) REFERENCES utilisateurs(id)
  ON DELETE SET NULL;

-- 13.F CERTIFICATIONS — colonnes manquantes
DO $$ BEGIN
  ALTER TABLE certifications ADD COLUMN IF NOT EXISTS reference           varchar(50);
  ALTER TABLE certifications ADD COLUMN IF NOT EXISTS phase_active        integer DEFAULT 1;
  ALTER TABLE certifications ADD COLUMN IF NOT EXISTS phases_data         jsonb DEFAULT '{}'::jsonb;
  ALTER TABLE certifications ADD COLUMN IF NOT EXISTS statut_global       varchar(30) DEFAULT 'en_cours';
  ALTER TABLE certifications ADD COLUMN IF NOT EXISTS numero_cert         varchar(50);
  ALTER TABLE certifications ADD COLUMN IF NOT EXISTS date_delivrance     timestamptz;
  ALTER TABLE certifications ADD COLUMN IF NOT EXISTS date_expiration     timestamptz;
  ALTER TABLE certifications ADD COLUMN IF NOT EXISTS lettre_signee_url   text;
  ALTER TABLE certifications ADD COLUMN IF NOT EXISTS type_certification  varchar(30);
  ALTER TABLE certifications ADD COLUMN IF NOT EXISTS archived_at         timestamptz;
  ALTER TABLE certifications ADD COLUMN IF NOT EXISTS exemptions_ids      jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE certifications ADD COLUMN IF NOT EXISTS created_at          timestamptz DEFAULT now();
  ALTER TABLE certifications ADD COLUMN IF NOT EXISTS updated_at          timestamptz DEFAULT now();
END $$;

-- 13.G HOMOLOGATIONS — colonnes manquantes
DO $$ BEGIN
  ALTER TABLE homologations ADD COLUMN IF NOT EXISTS reference            varchar(50);
  ALTER TABLE homologations ADD COLUMN IF NOT EXISTS phase_active         integer DEFAULT 1;
  ALTER TABLE homologations ADD COLUMN IF NOT EXISTS phases_data          jsonb DEFAULT '{}'::jsonb;
  ALTER TABLE homologations ADD COLUMN IF NOT EXISTS statut_global        varchar(30) DEFAULT 'en_cours';
  ALTER TABLE homologations ADD COLUMN IF NOT EXISTS numero_decision      varchar(50);
  ALTER TABLE homologations ADD COLUMN IF NOT EXISTS date_delivrance      timestamptz;
  ALTER TABLE homologations ADD COLUMN IF NOT EXISTS date_expiration      timestamptz;
  ALTER TABLE homologations ADD COLUMN IF NOT EXISTS decision_signee_url  text;
  ALTER TABLE homologations ADD COLUMN IF NOT EXISTS type_homologation    varchar(30);
  ALTER TABLE homologations ADD COLUMN IF NOT EXISTS archived_at          timestamptz;
  ALTER TABLE homologations ADD COLUMN IF NOT EXISTS exemptions_ids       jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE homologations ADD COLUMN IF NOT EXISTS created_at           timestamptz DEFAULT now();
  ALTER TABLE homologations ADD COLUMN IF NOT EXISTS updated_at           timestamptz DEFAULT now();
END $$;

-- 13.H DOSSIERS — colonnes manquantes
DO $$ BEGIN
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS aerodrome_id              uuid;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS titre                     text;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS reference                 varchar(50);
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS categorie                 varchar(30);
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS demandeur                 jsonb;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS service_assigne           varchar(50);
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS inspecteur_id             uuid;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS instructions              text;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS date_instruction          timestamptz;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS date_limite               timestamptz;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS fichiers                  jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS progression               integer DEFAULT 0;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS preuve_traitement         jsonb;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS statut                    varchar(30) DEFAULT 'en_attente';
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS historique                jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS archived_at               timestamptz;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS created_at                timestamptz DEFAULT now();
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS updated_at                timestamptz DEFAULT now();
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS created_by                uuid;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS assignments               jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS urgence                   varchar(10) DEFAULT 'normale';
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS checklist_traitement      jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS checklist_generee_le      timestamptz;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS analyses_ia               jsonb DEFAULT '{}'::jsonb;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS formulaires               jsonb DEFAULT '[]'::jsonb;
END $$;

-- 13.H.2 DOSSIERS — index pour la recherche par inspecteur dans les assignments
DROP INDEX IF EXISTS idx_dossiers_assignments_gin;
CREATE INDEX IF NOT EXISTS idx_dossiers_assignments_gin ON dossiers USING GIN (assignments);

-- 13.I FORMATIONS — colonnes manquantes
DO $$ BEGIN
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS reference               varchar(50);
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS titre                   text;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS type                    varchar(30);
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS domaines                jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS date                    timestamptz;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS duree_heures            integer;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS lieu                    text;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS formateur               text;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS formateur_externe       text;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS participants            jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS objectifs               text;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS programme               text;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS documents               jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS budget                  numeric(10,2);
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS certificat              text;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS certificat_nom          text;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS date_debut_reelle       timestamptz;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS statut                  varchar(30);
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS presence                jsonb;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS evaluation              jsonb;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS created_at              timestamptz DEFAULT now();
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS created_by              uuid;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS deleted_by              uuid;
END $$;

-- ============================================================
-- SOURCE: ancienne partie supabase/sql/10_colonnes_coherence_2.sql
-- ============================================================

-- ============================================================
-- SGDA V5 ? Partie 10/18 : Colonnes de coh?rence code/SQL 2/2 (section 13.J ? 13.Q)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- 13.J INSPECTEURS — colonnes manquantes
DO $$ BEGIN
  ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS matricule              varchar(30);
  ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS prenom                 text;
  ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS nom                    text;
  ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS email                  text;
  ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS telephone              text;
  ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS type                   varchar(30);
  ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS service                varchar(50);
  ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS domaine_principal      varchar(50);
  ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS photo                  text;
  ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS statut                 varchar(20) DEFAULT 'actif';
  ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS competences            jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS formations             jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS user_id                uuid;
  ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS created_at             timestamptz DEFAULT now();
  ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS deleted_by             uuid;
END $$;

-- 13.K COMPETENCES — colonnes manquantes
DO $$ BEGIN
  ALTER TABLE competences ADD COLUMN IF NOT EXISTS inspecteur_id          uuid;
  ALTER TABLE competences ADD COLUMN IF NOT EXISTS domaine                varchar(50);
  ALTER TABLE competences ADD COLUMN IF NOT EXISTS niveau                 integer;
  ALTER TABLE competences ADD COLUMN IF NOT EXISTS date_obtention         timestamptz;
  ALTER TABLE competences ADD COLUMN IF NOT EXISTS source                 varchar(30);
  ALTER TABLE competences ADD COLUMN IF NOT EXISTS source_id              uuid;
  ALTER TABLE competences ADD COLUMN IF NOT EXISTS expire_le              timestamptz;
END $$;

-- 13.L EVENEMENTS_SECURITE — colonnes manquantes
DO $$ BEGIN
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS reference      varchar(50);
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS type           varchar(50);
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS gravite        varchar(20);
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS date           timestamptz;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS heure          time;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS localisation   text;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS description    text;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS aeronef        jsonb;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS blesses        jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS dommages_desc  text;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS dommages_estimation numeric(10,2);
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS actions_immediates text;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS services_alertes jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS statut         varchar(30) DEFAULT 'ouvert';
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS inspecteur_id  uuid;
  -- 2026-10-05 — CHECK gravite aligné sur le code (4 niveaux :
  -- critique/eleve/moyen/faible, cf. normaliserGravite — l'OACI 5 niveaux
  -- ORANGE/JAUNE/GRIS/BLEU est déjà purgé partout côté code). L'ancien CHECK
  -- rejetait 100 % des déclarations (table restée vide). Idempotent.
  -- (Bloc DO dédié plus bas : certains éditeurs coupent mal les ALTER multiples.)
  PERFORM 1;
  -- Étape événements : équipe d'instruction désignée une fois (chef pilote).
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS equipe_ids    jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS chef_id        uuid;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS externes       jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS assigne_le     timestamptz;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS assigne_par    text;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS valide_par     uuid;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS date_assignation timestamptz;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS date_cloture   timestamptz;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS ecart_ids      jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS rapport_final_url text;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS created_at     timestamptz DEFAULT now();
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS updated_at     timestamptz DEFAULT now();
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS created_by     uuid;
END $$;

-- 13.L2 CHECK gravite evenements_securite — bloc DO dédié (un seul ordre) :
-- certains éditeurs coupent mal les ALTER multiples envoyés séparément.
DO $$ BEGIN
  ALTER TABLE evenements_securite DROP CONSTRAINT IF EXISTS evenements_securite_gravite_check;
  ALTER TABLE evenements_securite ADD CONSTRAINT evenements_securite_gravite_check
    CHECK (gravite IN ('critique', 'eleve', 'moyen', 'faible'));
END $$;

-- 13.L3 Indice OACI déclaré par l'exploitant (ex. 2A) : la gravité en est
-- dérivée via la matrice, l'inspecteur valide/infirme dans son workflow.
-- Justification obligatoire si indice renseigné (qualité de la déclaration).
-- Risque résiduel après actions immédiates : strictement < initial.
DO $$ BEGIN
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS cellule_oaci varchar(5);
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS cellule_justification text;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS cellule_residuelle varchar(5);
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS cellule_residuelle_justification text;
END $$;

-- 13.L4 WORKFLOW ÉVÉNEMENT — champs d'instruction / validation
-- L'UI écrit ces champs ; sans colonnes, les updates PostgREST échouaient
-- silencieusement (acceptation, analyse, rapport, validation admin).
DO $$ BEGIN
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS analyse_preliminaire text;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS classification varchar(20);
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS impact_securite varchar(20);
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS recommandations text;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS causes jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS facteurs_contributifs jsonb DEFAULT '{}'::jsonb;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS rapport_investigation text;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS rapport_final_contenu text;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS date_acceptation timestamptz;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS validation_admin varchar(20);
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS validation_admin_commentaire text;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS demande_complement text;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS reponse_operateur text;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS date_reponse_operateur timestamptz;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS motif_refus text;
  -- Traçabilité du déclarant (n'importe quel rôle peut notifier).
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS declarant_nom text;
END $$;

-- 13.L5 ENQUÊTES — évaluation de l'inspecteur & retour à l'admin
-- Flux : admin déclenche → exploitant répond → inspecteur responsable évalue
-- et retourne sa synthèse → admin clôture.
DO $$ BEGIN
  ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS evaluation_inspecteur text;
  ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS avis_inspecteur text;
  ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS evaluation_statut varchar(20) DEFAULT 'en_attente';
  ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS evalue_le timestamptz;
  ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS evalue_par uuid;
  -- Champs saisis dans le formulaire de création (étaient perdus : colonnes absentes).
  ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS date_debut timestamptz;
  ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS criticite varchar(20) DEFAULT 'moyenne';
  ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS contexte_securite text;
  ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS impact_securite text;
  ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS objectif_strategique text;
END $$;
UPDATE enquetes SET evaluation_statut = 'en_attente' WHERE evaluation_statut IS NULL;
ALTER TABLE enquetes DROP CONSTRAINT IF EXISTS enquetes_evaluation_statut_check;
ALTER TABLE enquetes ADD CONSTRAINT enquetes_evaluation_statut_check
  CHECK (evaluation_statut IN ('en_attente', 'retournee'));
ALTER TABLE enquetes DROP CONSTRAINT IF EXISTS enquetes_criticite_check;
ALTER TABLE enquetes ADD CONSTRAINT enquetes_criticite_check
  CHECK (criticite IN ('basse', 'moyenne', 'haute', 'critique'));

-- 13.M NOTIFICATIONS — colonnes manquantes
DO $$ BEGIN
  ALTER TABLE notifications ADD COLUMN IF NOT EXISTS type                 varchar(30);
  ALTER TABLE notifications ADD COLUMN IF NOT EXISTS title                text;
  ALTER TABLE notifications ADD COLUMN IF NOT EXISTS message              text;
  ALTER TABLE notifications ADD COLUMN IF NOT EXISTS link                 text;
  ALTER TABLE notifications ADD COLUMN IF NOT EXISTS canal                varchar(20);
  ALTER TABLE notifications ADD COLUMN IF NOT EXISTS sent_at              timestamptz DEFAULT now();
  ALTER TABLE notifications ADD COLUMN IF NOT EXISTS read_at              timestamptz;
  ALTER TABLE notifications ADD COLUMN IF NOT EXISTS data                 jsonb;
  ALTER TABLE notifications ADD COLUMN IF NOT EXISTS exige_accuse        boolean DEFAULT false;
  ALTER TABLE notifications ADD COLUMN IF NOT EXISTS accuse_reception    jsonb;
END $$;

-- 13.N CHECKLIST_ITEMS — colonnes manquantes
DO $$ BEGIN
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS surveillance_id    uuid;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS type_checklist     varchar(30);
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS categorie          varchar(50);
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS reference_ras14    text;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS description        text;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS directive_preuve   text;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS domaine            varchar(50);
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS ordre              integer;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS resultat           varchar(10);
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS observation        text;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS fichiers           jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS last_modified      timestamptz;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS modified_by        uuid;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS numero             varchar(20);
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS reference_reglementaire text;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS point_verification text;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS prediction         varchar(10);
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS confiance          numeric(5,2);
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS justification      text;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS alerte             boolean DEFAULT false;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS prefilled          boolean DEFAULT false;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS observation_stylus_data text;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS directive_sa       text;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS directive_ns       text;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS directive_nv       text;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS directive_na       text;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS mode_saisie_obs    varchar(20);
END $$;

-- 13.O PROFILS_RISQUE — colonnes manquantes
DO $$ BEGIN
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS score_global        integer;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS niveau              varchar(20);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS c1                  integer;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS c2                  integer;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS c3                  integer;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS c4                  integer;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS c5                  integer;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS prediction_3m       numeric(10,2);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS prediction_6m       numeric(10,2);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS prediction_12m      numeric(10,2);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS prediction_interval_3m jsonb;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS prediction_interval_6m jsonb;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS tendance            varchar(20);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS computed_at         timestamptz;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS historical_scores   jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS velocity_metrics    jsonb;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS system_stress       jsonb;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS proactive_alert     jsonb;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS hawkes_intensity    numeric(10,4);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS effectiveness_score numeric(10,2);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS last_change_point   timestamptz;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS incident_prediction_3m  numeric(10,2);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS incident_prediction_6m  numeric(10,2);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS incident_prediction_12m numeric(10,2);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS event_frequency     numeric(10,2);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS event_severity_trend varchar(20);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS days_since_last_event integer;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS event_trend_acceleration numeric(10,4);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS bayesian_posterior  numeric(10,4);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS bayesian_prior      numeric(10,4);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS bayesian_black_swan boolean DEFAULT false;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS scenarios           jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS ensemble_confidence numeric(10,4);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS infrastructure      jsonb;
  -- MODÈLES AVANCÉS Phase 3 (stockés dans le profil côté client)
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS hmm_state       jsonb;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS survival_metrics jsonb;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS extreme_risk     jsonb;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS negbin_metrics   jsonb;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS copula_metrics   jsonb;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS ts_metrics       jsonb;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS quality_score    numeric(10,2);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS qualite          varchar(20);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS bowtie_metrics   jsonb;
END $$;

-- 13.P INDEX pour les colonnes ajoutées
CREATE INDEX IF NOT EXISTS idx_surveillances_statut ON surveillances(statut);
CREATE INDEX IF NOT EXISTS idx_surveillances_type ON surveillances(type);
CREATE INDEX IF NOT EXISTS idx_surveillances_aerodrome ON surveillances(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_surveillances_date_debut ON surveillances(date_debut);
CREATE INDEX IF NOT EXISTS idx_ecarts_surveillance ON ecarts(surveillance_id);
CREATE INDEX IF NOT EXISTS idx_ecarts_statut ON ecarts(statut);
CREATE INDEX IF NOT EXISTS idx_ecarts_niveau ON ecarts(niveau_risque);
CREATE INDEX IF NOT EXISTS idx_ecarts_aerodrome ON ecarts(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_plannings_statut ON plannings(statut);
CREATE INDEX IF NOT EXISTS idx_plannings_date_debut ON plannings(date_debut);
CREATE INDEX IF NOT EXISTS idx_certifications_statut ON certifications(statut_global);
CREATE INDEX IF NOT EXISTS idx_certifications_aerodrome ON certifications(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_homologations_statut ON homologations(statut_global);
CREATE INDEX IF NOT EXISTS idx_homologations_aerodrome ON homologations(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_dossiers_statut ON dossiers(statut);
CREATE INDEX IF NOT EXISTS idx_dossiers_aerodrome ON dossiers(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_dossiers_categorie ON dossiers(categorie);
CREATE INDEX IF NOT EXISTS idx_formations_date ON formations(date);
CREATE INDEX IF NOT EXISTS idx_formations_statut ON formations(statut);
CREATE INDEX IF NOT EXISTS idx_evenements_statut ON evenements_securite(statut);
CREATE INDEX IF NOT EXISTS idx_evenements_date ON evenements_securite(date);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_read ON notifications(read_at);
CREATE INDEX IF NOT EXISTS idx_checklist_surveillance ON checklist_items(surveillance_id);
CREATE INDEX IF NOT EXISTS idx_competences_inspecteur ON competences(inspecteur_id);
CREATE INDEX IF NOT EXISTS idx_profils_risque_aerodrome ON profils_risque(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_inspecteurs_statut ON inspecteurs(statut);
CREATE INDEX IF NOT EXISTS idx_inspecteurs_matricule ON inspecteurs(matricule);

-- 13.Q COMMENTAIRES sur les colonnes critiques
COMMENT ON COLUMN surveillances.portee IS 'Domaines couverts: ["SGS", "Standard", ...]';
COMMENT ON COLUMN surveillances.equipe_ids IS 'UUIDs des inspecteurs assignés';
COMMENT ON COLUMN surveillances.statut IS 'planifiee, en_cours, checklist_signee, ecarts_signes, rapport_signe, lettre_signee, transmise, archivee';
COMMENT ON COLUMN surveillances.signatures_checklist IS 'Array JSON de signatures: [{signataire_id, signataire_nom, date_signature, signature_url, checklist?: standard|suivi_ecarts|pac|sgs}]';
COMMENT ON COLUMN surveillances.signatures_ecarts IS 'Array JSON de signatures';
COMMENT ON COLUMN surveillances.signatures_rapport IS 'Array JSON de signatures';
COMMENT ON COLUMN ecarts.pac IS 'Plan d''actions correctives: {actions, observations, fichiers, soumis_par, soumis_le, version}';
COMMENT ON COLUMN ecarts.evaluation_pac IS 'Évaluation PAC: {note_pertinence, note_exhaustivite, decision, ...}';
COMMENT ON COLUMN ecarts.preuves IS 'Preuves soumises: {fichiers, commentaire, soumis_par, soumis_le}';
COMMENT ON COLUMN ecarts.validation_preuves IS 'Validation preuves: {decision, commentaire, valide_par, valide_le}';
COMMENT ON COLUMN ecarts.validation_chef IS 'Validation chef d''équipe: {type, statut, approuve_par, approuve_le, commentaire}';
COMMENT ON COLUMN certifications.phases_data IS 'Données des 5 phases: {phase1, phase2, phase3, phase4, phase5}';
COMMENT ON COLUMN homologations.phases_data IS 'Données des 3 phases: {phase1, phase2, phase3}';
COMMENT ON COLUMN dossiers.demandeur IS 'Info demandeur: {nom, organisation, contact}';
COMMENT ON COLUMN dossiers.fichiers IS 'Array JSON de fichiers: [{id, nom, url, taille, type, date_upload}]';
COMMENT ON COLUMN dossiers.historique IS 'Array JSON d''historique: [{date, action, utilisateur, commentaire}]';
COMMENT ON COLUMN aerodromes.piste_principale IS 'Info piste: {longueur, largeur, surface, orientation}';
COMMENT ON COLUMN aerodromes.infrastructure_complexite IS 'Complexité de l''infrastructure: {nombre_pistes, configuration_pistes, nombre_voies_circulation, nombre_acces_piste, nombre_postes_stationnement, points_chauds} — alimente la pénalité C3';
COMMENT ON COLUMN profils_risque.scenarios IS 'Scénarios de risque prédits par l''IA';

-- ============================================================
