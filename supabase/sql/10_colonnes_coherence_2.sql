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
