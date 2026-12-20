-- ============================================================
-- SGDA V5 ? Partie 12/18 : Checklist templates, AMDEC et FTA (sections 18 ? 20)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- SECTION 18 — CHECKLIST TEMPLATES (2026-07-29)
-- Templates maîtres importés depuis les modèles Word ANACIM
-- (IT, SOP, QSC, SGS, validation de site).
-- L'IA n'est plus utilisée pour générer la baseline ;
-- les templates officiels sont la source de vérité.
-- ============================================================

CREATE TABLE IF NOT EXISTS checklist_templates (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type              text        NOT NULL CHECK (type IN ('IT', 'SOP', 'QSC', 'SGS', 'VALIDATION_SITE', 'HMG', 'COP', 'AUT')),
  code              text        NOT NULL,
  nom               text        NOT NULL,
  version           text        NOT NULL DEFAULT '1.0',
  edition_date      text,
  source_fichier    text,
  fichier_url       text,
  description       text,
  portee            text[]      NOT NULL DEFAULT '{}',
  type_entite_cible text        NOT NULL DEFAULT 'aerodrome' CHECK (type_entite_cible IN ('aerodrome', 'helistation', 'mixte', 'tous')),
  sous_type_entite  text        CHECK (sous_type_entite IN ('helistation_surface', 'helistation_mer', 'heliplateforme')),
  etat              text        NOT NULL DEFAULT 'brouillon' CHECK (etat IN ('brouillon', 'publie', 'archive')),
  categorie         text        NOT NULL DEFAULT 'autres' CHECK (categorie IN ('homologation', 'certification', 'surveillance_continue', 'validation_site', 'autres')),
  regime            text        NOT NULL DEFAULT 'tous' CHECK (regime IN ('certifie', 'homologue', 'tous')),
  hierarchie        jsonb       NOT NULL DEFAULT '[]'::jsonb,
  metadonnees       jsonb       DEFAULT '{}'::jsonb,
  actif             boolean     NOT NULL DEFAULT true,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  created_by        uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by        uuid REFERENCES auth.users(id) ON DELETE SET NULL
);

-- Rattrapage pour bases existantes créées par une version antérieure
-- (la table peut déjà exister SANS ces colonnes) : CREATE TABLE IF NOT
-- EXISTS ne modifie pas une table existante, il faut donc les ajouter.
-- Idempotent : sans effet si la colonne existe déjà.
ALTER TABLE checklist_templates DROP CONSTRAINT IF EXISTS checklist_templates_type_check;
ALTER TABLE checklist_templates ADD CONSTRAINT checklist_templates_type_check
  CHECK (type IN ('IT', 'SOP', 'QSC', 'SGS', 'VALIDATION_SITE', 'HMG', 'COP', 'AUT'));

ALTER TABLE checklist_templates ADD COLUMN IF NOT EXISTS categorie text
  NOT NULL DEFAULT 'autres'
  CHECK (categorie IN ('homologation', 'certification', 'surveillance_continue', 'validation_site', 'autres'));

ALTER TABLE checklist_templates ADD COLUMN IF NOT EXISTS regime text
  NOT NULL DEFAULT 'tous'
  CHECK (regime IN ('certifie', 'homologue', 'tous'));

ALTER TABLE checklist_templates ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE checklist_templates ADD COLUMN IF NOT EXISTS sous_type_entite text
  CHECK (sous_type_entite IN ('helistation_surface', 'helistation_mer', 'heliplateforme'));

COMMENT ON COLUMN checklist_templates.sous_type_entite IS 'Sous-type hélistation quand type_entite_cible = helistation : helistation_surface | helistation_mer | heliplateforme';

-- Unicité : un seul template ACTIF par (type, code) — les versions
-- précédentes passent etat='archive' et conservent leur historique.
-- Remplace la contrainte UNIQUE(type, code, version) d'origine.
ALTER TABLE checklist_templates DROP CONSTRAINT IF EXISTS uq_checklist_template;
CREATE UNIQUE INDEX IF NOT EXISTS uq_checklist_template_active
  ON checklist_templates (type, code) WHERE actif = true;

COMMENT ON TABLE  checklist_templates              IS 'Templates maîtres de checklist importés des modèles Word ANACIM (IT, SOP, QSC, SGS, HMG, COP). Source de vérité pour la génération de checklist.';
COMMENT ON COLUMN checklist_templates.type          IS 'Préfixe de code : IT=Inspection Technique (regroupe les domaines PHY, ELEC, MFP, OLS), SOP=Procédures, QSC=Surveillance Continue, SGS=PAOE, VALIDATION_SITE=Validation site, HMG=Homologation, COP=COP, AUT=Autres';
COMMENT ON COLUMN checklist_templates.code          IS 'Identifiant unique du template (type+code = clé d''unicité active). Codes par famille :
IT : un code par domaine/entité — IT_CHKLIST_PHY, IT_CHKLIST_ELEC, IT_CHKLIST_MFP, IT_CHKLIST_OLS, IT_CHKLIST_SLI, IT_CHKLIST_RA, combinés (IT_CHKLIST_ELEC_MFP), suffixe _HELI_* pour hélistation.
QSC : QSC_CERT (aérodrome certifié), QSC_HMG (aérodrome homologué), QSC_HELI_SURFACE, QSC_HELI_MER, QSC_HELI_PLATEFORME.
HMG : HMG_CHKLIST_AERO, HMG_CHKLIST_HELI_SURFACE, HMG_CHKLIST_HELI_MER, HMG_CHKLIST_HELI_PLATEFORME.
VS : VS_CHKLIST_AERO, VS_CHKLIST_HELI_SURFACE, VS_CHKLIST_HELI_MER, VS_CHKLIST_HELI_PLATEFORME.
Autres : SOP_CHKLIST_GENERAL, SGS_PAOE, COP_CHKLIST_GENERAL, AUT_*';
COMMENT ON COLUMN checklist_templates.nom           IS 'Nom lisible (ex: Caractéristiques physiques et surfaces de limitation des obstacles)';
COMMENT ON COLUMN checklist_templates.version       IS 'Version du template (ex: NOV 2025)';
COMMENT ON COLUMN checklist_templates.edition_date  IS 'Date d''édition (ex: Novembre 2025)';
COMMENT ON COLUMN checklist_templates.source_fichier IS 'Nom du fichier Word d''origine importé';
COMMENT ON COLUMN checklist_templates.fichier_url   IS 'URL du fichier source stocké dans Supabase Storage';
COMMENT ON COLUMN checklist_templates.portee         IS 'Codes domaines couverts (PHY, ELEC, MFP, OLS, OPS, SLI, SGS, OBS…)';
COMMENT ON COLUMN checklist_templates.type_entite_cible IS 'aerodrome | helistation | mixte | tous';
COMMENT ON COLUMN checklist_templates.etat           IS 'brouillon | publie | archive';
COMMENT ON COLUMN checklist_templates.categorie      IS 'Famille métier guidée à l''import : homologation | certification | surveillance_continue | validation_site | autres';
COMMENT ON COLUMN checklist_templates.regime         IS 'Régime (surveillance continue) : certifie | homologue | tous';
COMMENT ON COLUMN checklist_templates.hierarchie     IS 'Arbre complet DomaineChecklist[] au format JSON : [{id, nom, description, items, sousDomaines, …}]';
COMMENT ON COLUMN checklist_templates.metadonnees    IS 'Métadonnées additionnelles : auteur, édition, références, nb_items, nb_sections, etc.';
COMMENT ON COLUMN checklist_templates.actif          IS 'Template actif (utilisable) ou désactivé';
COMMENT ON COLUMN checklist_templates.updated_by     IS 'Utilisateur ayant effectué la dernière modification';

-- Index pour recherche rapide par type + portee
CREATE INDEX IF NOT EXISTS idx_checklist_templates_type_portee ON checklist_templates USING GIN (portee);
CREATE INDEX IF NOT EXISTS idx_checklist_templates_type_etat   ON checklist_templates (type, etat);
CREATE INDEX IF NOT EXISTS idx_checklist_templates_actif       ON checklist_templates (actif) WHERE actif = true;
CREATE INDEX IF NOT EXISTS idx_checklist_templates_categorie   ON checklist_templates (categorie);
CREATE INDEX IF NOT EXISTS idx_checklist_templates_regime      ON checklist_templates (regime);

-- Trigger updated_at
CREATE OR REPLACE FUNCTION update_checklist_templates_updated_at()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_checklist_templates_updated_at ON checklist_templates;
CREATE TRIGGER trg_checklist_templates_updated_at
  BEFORE UPDATE ON checklist_templates
  FOR EACH ROW
  EXECUTE FUNCTION update_checklist_templates_updated_at();

-- ── RLS ──────────────────────────────────────────────────────
ALTER TABLE checklist_templates ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  -- Lecture : tous les utilisateurs authentifiés peuvent voir les templates publiés
  CREATE POLICY checklist_templates_select
    ON checklist_templates FOR SELECT
    USING (etat = 'publie' OR etat = 'archive' OR created_by = auth.uid());
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$ BEGIN
  -- Écriture : seuls admin et inspecteur peuvent créer/modifier
  CREATE POLICY checklist_templates_insert
    ON checklist_templates FOR INSERT
    WITH CHECK (get_user_role() IN ('admin', 'inspector'));
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$ BEGIN
  CREATE POLICY checklist_templates_update
    ON checklist_templates FOR UPDATE
    USING (get_user_role() IN ('admin', 'inspector'))
    WITH CHECK (get_user_role() IN ('admin', 'inspector'));
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$ BEGIN
  CREATE POLICY checklist_templates_delete
    ON checklist_templates FOR DELETE
    USING (get_user_role() = 'admin');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

-- Grants
GRANT SELECT ON checklist_templates TO authenticated;
GRANT INSERT, UPDATE ON checklist_templates TO authenticated;

-- ============================================================
-- FIN SECTION 18 — Checklist templates

-- ╔══════════════════════════════════════════════════════════╗
-- ║  PARTIE B.2 — ANALYSES (AMDEC / FTA)                     ║
-- ╚══════════════════════════════════════════════════════════╝

-- ============================================================

-- ╔══════════════════════════════════════════════════════════╗
-- ║  SECTION 19 — AMDEC (Analyse des Modes de Défaillance)    ║
-- ║  Criticité IPR = Gravité × Probabilité × Détection        ║
-- ║  Persistée par aérodrome, reliée aux écarts/PAC (ecart_id)║
-- ╚══════════════════════════════════════════════════════════╝

CREATE TABLE IF NOT EXISTS amdec_analyses (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  aerodrome_id     UUID NOT NULL REFERENCES aerodromes(id) ON DELETE CASCADE,
  mode_id          TEXT NOT NULL,
  domaine          TEXT NOT NULL,
  systeme          TEXT NOT NULL,
  equipement       TEXT NOT NULL DEFAULT '',
  mode_defaillance TEXT NOT NULL,
  effet            TEXT NOT NULL DEFAULT '',
  cause            TEXT NOT NULL DEFAULT '',
  detection        TEXT NOT NULL DEFAULT '',
  gravite          TEXT NOT NULL CHECK (gravite IN ('A','B','C','D','E')),
  probabilite      INTEGER NOT NULL DEFAULT 3 CHECK (probabilite BETWEEN 1 AND 5),
  detection_score  INTEGER NOT NULL DEFAULT 3 CHECK (detection_score BETWEEN 1 AND 5),
  ipr              INTEGER NOT NULL DEFAULT 0,
  niveau           TEXT NOT NULL DEFAULT 'faible' CHECK (niveau IN ('critique','eleve','moyen','faible')),
  statut           TEXT NOT NULL DEFAULT 'a_analyser' CHECK (statut IN ('a_analyser','analyse','surveille','corrige')),
  ecart_id         UUID REFERENCES ecarts(id) ON DELETE SET NULL,
  observations     TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_amdec_aerodrome ON amdec_analyses(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_amdec_domaine ON amdec_analyses(aerodrome_id, domaine);
CREATE INDEX IF NOT EXISTS idx_amdec_niveau ON amdec_analyses(statut, niveau);

ALTER TABLE amdec_analyses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "amdec_select" ON amdec_analyses;
CREATE POLICY "amdec_select" ON amdec_analyses
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "amdec_write" ON amdec_analyses;
CREATE POLICY "amdec_write" ON amdec_analyses
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Grants
GRANT SELECT ON amdec_analyses TO authenticated;
GRANT INSERT, UPDATE, DELETE ON amdec_analyses TO authenticated;

-- ============================================================
-- FIN SECTION 19 — AMDEC
-- ============================================================

-- ╔══════════════════════════════════════════════════════════╗
-- ║  SECTION 20 — FTA (Fault Tree Analysis / Arbre de         ║
-- ║  Défaillance)                                             ║
-- ║  Analyse causale top-down des événements (portes ET/OU)   ║
-- ╚══════════════════════════════════════════════════════════╝

CREATE TABLE IF NOT EXISTS fta_analyses (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  evenement_id        UUID NOT NULL REFERENCES evenements_securite(id) ON DELETE CASCADE,
  aerodrome_id        UUID REFERENCES aerodromes(id) ON DELETE CASCADE,
  domaine             TEXT NOT NULL DEFAULT '',
  evenement_label     TEXT NOT NULL DEFAULT '',
  template_id         TEXT NOT NULL DEFAULT 'generique',
  sommet_id           TEXT NOT NULL DEFAULT '',
  noeuds              JSONB NOT NULL DEFAULT '[]'::jsonb,
  statut              TEXT NOT NULL DEFAULT 'en_cours' CHECK (statut IN ('en_cours','termine')),
  probabilite_sommet  REAL NOT NULL DEFAULT 0,
  nb_coupes_minimales INTEGER NOT NULL DEFAULT 0,
  causes_identifiees  TEXT[] NOT NULL DEFAULT '{}'::text[],
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fta_evenement ON fta_analyses(evenement_id);
CREATE INDEX IF NOT EXISTS idx_fta_aerodrome ON fta_analyses(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_fta_domaine ON fta_analyses(aerodrome_id, domaine);

ALTER TABLE fta_analyses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "fta_select" ON fta_analyses;
CREATE POLICY "fta_select" ON fta_analyses
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "fta_write" ON fta_analyses;
CREATE POLICY "fta_write" ON fta_analyses
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Grants
GRANT SELECT ON fta_analyses TO authenticated;
GRANT INSERT, UPDATE, DELETE ON fta_analyses TO authenticated;

-- ============================================================
-- FIN SECTION 20 — FTA
-- ============================================================


-- ╔══════════════════════════════════════════════════════════╗
-- ║  PARTIE B.3 — IA & PERSISTANCE                           ║
-- ╚══════════════════════════════════════════════════════════╝

-- ============================================================
