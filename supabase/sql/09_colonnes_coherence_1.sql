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

