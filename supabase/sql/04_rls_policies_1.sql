-- ============================================================
-- SGDA V5 ? Partie 04/18 : Policies RLS 1/3 (sections 7.1 ? 7.13)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- SECTION 7 — POLICIES RLS COMPLÈTES
-- Convention : DROP + CREATE (idempotent)
-- Rôles : admin | inspector | dg_anacim | dg_operator
--         focal_operator | staff_operator | guest
-- ============================================================

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.1  UTILISATEURS                                       ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "utilisateurs_select" ON utilisateurs;
CREATE POLICY "utilisateurs_select" ON utilisateurs
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND deleted_at IS NULL
  );
-- Tout utilisateur authentifié voit tous les users actifs
-- (nécessaire pour messagerie, affichage des équipes)

DROP POLICY IF EXISTS "utilisateurs_insert" ON utilisateurs;
CREATE POLICY "utilisateurs_insert" ON utilisateurs
  FOR INSERT WITH CHECK (get_user_role() = 'admin');

DROP POLICY IF EXISTS "utilisateurs_update" ON utilisateurs;
CREATE POLICY "utilisateurs_update" ON utilisateurs
  FOR UPDATE USING (
    get_user_role() = 'admin'
    OR auth_id = auth.uid()   -- chacun peut modifier son propre profil
  );

DROP POLICY IF EXISTS "utilisateurs_delete" ON utilisateurs;
CREATE POLICY "utilisateurs_delete" ON utilisateurs
  FOR DELETE USING (get_user_role() = 'admin');

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.2  AÉRODROMES                                         ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "aerodromes_select"  ON aerodromes;
DROP POLICY IF EXISTS "aerodromes_write"   ON aerodromes;
DROP POLICY IF EXISTS "aerodromes_insert"  ON aerodromes;
DROP POLICY IF EXISTS "aerodromes_update"  ON aerodromes;
DROP POLICY IF EXISTS "aerodromes_delete"  ON aerodromes;

CREATE POLICY "aerodromes_select" ON aerodromes
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND deleted_at IS NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator','guest')
      OR (get_user_role() IN ('focal_operator','staff_operator')
          AND id = get_user_aerodrome_id())
    )
  );

CREATE POLICY "aerodromes_insert" ON aerodromes
  FOR INSERT WITH CHECK (
    get_user_role() IN ('admin','inspector')
  );

CREATE POLICY "aerodromes_update" ON aerodromes
  FOR UPDATE USING (
    get_user_role() IN ('admin','inspector')
  );

CREATE POLICY "aerodromes_delete" ON aerodromes
  FOR DELETE USING (
    get_user_role() = 'admin'
  );

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.3  INSPECTEURS                                        ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "inspecteurs_select" ON inspecteurs;
CREATE POLICY "inspecteurs_select" ON inspecteurs
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND deleted_at IS NULL
  );

DROP POLICY IF EXISTS "inspecteurs_write" ON inspecteurs;
CREATE POLICY "inspecteurs_write" ON inspecteurs
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.4  COMPÉTENCES                                        ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "competences_select" ON competences;
CREATE POLICY "competences_select" ON competences
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "competences_write" ON competences;
CREATE POLICY "competences_write" ON competences
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.5  FORMATIONS                                         ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "formations_select" ON formations;
CREATE POLICY "formations_select" ON formations
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND deleted_at IS NULL
  );

DROP POLICY IF EXISTS "formations_write" ON formations;
CREATE POLICY "formations_write" ON formations
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Formation participants
DROP POLICY IF EXISTS "formation_participants_select" ON formation_participants;
CREATE POLICY "formation_participants_select" ON formation_participants
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR utilisateur_id = get_user_internal_id()
    )
  );

DROP POLICY IF EXISTS "formation_participants_write" ON formation_participants;
CREATE POLICY "formation_participants_write" ON formation_participants
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Inspecteur formations (table jonction)
DROP POLICY IF EXISTS "inspecteur_formations_select" ON inspecteur_formations;
CREATE POLICY "inspecteur_formations_select" ON inspecteur_formations
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "inspecteur_formations_write" ON inspecteur_formations;
CREATE POLICY "inspecteur_formations_write" ON inspecteur_formations
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.6  KIT DOCUMENTS                                      ║
-- ╚══════════════════════════════════════════════════════════╝

-- Colonnes manquantes (idempotent)
ALTER TABLE kit_documents
  ADD COLUMN IF NOT EXISTS format                  text,
  ADD COLUMN IF NOT EXISTS domaines                jsonb default '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS fichier_nom             text,
  ADD COLUMN IF NOT EXISTS fichier_taille          bigint default 0,
  ADD COLUMN IF NOT EXISTS mots_cles               jsonb default '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS resume                  text,
  ADD COLUMN IF NOT EXISTS accessible_exploitant   boolean default false,
  ADD COLUMN IF NOT EXISTS telechargements         integer default 0,
  ADD COLUMN IF NOT EXISTS reference_base          text,
  ADD COLUMN IF NOT EXISTS extraits                jsonb,
  ADD COLUMN IF NOT EXISTS ia_analyse_at           timestamptz,
  ADD COLUMN IF NOT EXISTS ia_impact               text,
  ADD COLUMN IF NOT EXISTS shared_aerodrome_ids    jsonb default '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS partage_exploitant      jsonb default '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS contenu_complet          text,
  ADD COLUMN IF NOT EXISTS texte_extrait_le         timestamptz,
  ADD COLUMN IF NOT EXISTS items_generes            jsonb,
  ADD COLUMN IF NOT EXISTS items_generes_le         timestamptz,
  ADD COLUMN IF NOT EXISTS items_generes_version    text,
  ADD COLUMN IF NOT EXISTS texte_extrait_version    text,
  ADD COLUMN IF NOT EXISTS created_by               uuid;

DROP POLICY IF EXISTS "kit_docs_select" ON kit_documents;
CREATE POLICY "kit_docs_select" ON kit_documents
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR (
        accessible_exploitant = true
        AND get_user_role() IN ('focal_operator','staff_operator','guest','dg_operator')
        AND (
          shared_aerodrome_ids IS NULL
          OR jsonb_array_length(COALESCE(shared_aerodrome_ids, '[]'::jsonb)) = 0
          OR shared_aerodrome_ids ? get_user_aerodrome_id()::text
        )
      )
    )
  );

DROP POLICY IF EXISTS "kit_docs_write" ON kit_documents;
CREATE POLICY "kit_docs_write" ON kit_documents
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Analyses réglementaires
DROP POLICY IF EXISTS "regulation_analyses_select" ON regulation_analyses;
CREATE POLICY "regulation_analyses_select" ON regulation_analyses
  FOR SELECT USING (
    get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
  );

DROP POLICY IF EXISTS "regulation_analyses_write" ON regulation_analyses;
CREATE POLICY "regulation_analyses_write" ON regulation_analyses
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Suggestions de formations
DROP POLICY IF EXISTS "formation_suggestions_select" ON formation_suggestions;
CREATE POLICY "formation_suggestions_select" ON formation_suggestions
  FOR SELECT USING (
    get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
  );

DROP POLICY IF EXISTS "formation_suggestions_write" ON formation_suggestions;
CREATE POLICY "formation_suggestions_write" ON formation_suggestions
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.7  PLANNINGS (était VIDE → lock-out total)            ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "plannings_select" ON plannings;
CREATE POLICY "plannings_select" ON plannings
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND deleted_at IS NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR (get_user_role() IN ('focal_operator','staff_operator')
          AND aerodrome_id = get_user_aerodrome_id())
    )
  );

DROP POLICY IF EXISTS "plannings_write" ON plannings;
CREATE POLICY "plannings_write" ON plannings
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Planning équipe (table jonction)
DROP POLICY IF EXISTS "planning_equipe_select" ON planning_equipe;
CREATE POLICY "planning_equipe_select" ON planning_equipe
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR utilisateur_id = get_user_internal_id()
    )
  );

DROP POLICY IF EXISTS "planning_equipe_write" ON planning_equipe;
CREATE POLICY "planning_equipe_write" ON planning_equipe
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.8  SURVEILLANCES                                      ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "surveillances_select" ON surveillances;
CREATE POLICY "surveillances_select" ON surveillances
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND deleted_at IS NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR (get_user_role() IN ('focal_operator','staff_operator')
          AND aerodrome_id = get_user_aerodrome_id())
    )
  );

DROP POLICY IF EXISTS "surveillances_write" ON surveillances;
CREATE POLICY "surveillances_write" ON surveillances
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Surveillance équipe (table jonction)
DROP POLICY IF EXISTS "surv_equipe_select" ON surveillance_equipe;
CREATE POLICY "surv_equipe_select" ON surveillance_equipe
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR utilisateur_id = get_user_internal_id()
    )
  );

DROP POLICY IF EXISTS "surv_equipe_write" ON surveillance_equipe;
CREATE POLICY "surv_equipe_write" ON surveillance_equipe
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.9  CERTIFICATIONS & HOMOLOGATIONS                     ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "certs_select" ON certifications;
CREATE POLICY "certs_select" ON certifications
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator','guest')
      OR aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "certs_write" ON certifications;
CREATE POLICY "certs_write" ON certifications
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "homolo_select" ON homologations;
CREATE POLICY "homolo_select" ON homologations
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "homolo_write" ON homologations;
CREATE POLICY "homolo_write" ON homologations
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.10 EXEMPTIONS (était VIDE → lock-out total)           ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "exemptions_select" ON exemptions;
CREATE POLICY "exemptions_select" ON exemptions
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND deleted_at IS NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "exemptions_write" ON exemptions;
CREATE POLICY "exemptions_write" ON exemptions
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Certification exemptions (jonction)
DROP POLICY IF EXISTS "cert_exemptions_select" ON certification_exemptions;
CREATE POLICY "cert_exemptions_select" ON certification_exemptions
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "cert_exemptions_write" ON certification_exemptions;
CREATE POLICY "cert_exemptions_write" ON certification_exemptions
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Homologation exemptions (jonction)
DROP POLICY IF EXISTS "homolo_exemptions_select" ON homologation_exemptions;
CREATE POLICY "homolo_exemptions_select" ON homologation_exemptions
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "homolo_exemptions_write" ON homologation_exemptions;
CREATE POLICY "homolo_exemptions_write" ON homologation_exemptions
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Mesures d'atténuation
DROP POLICY IF EXISTS "mesures_select" ON mesures_attenuation;
CREATE POLICY "mesures_select" ON mesures_attenuation
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "mesures_write" ON mesures_attenuation;
CREATE POLICY "mesures_write" ON mesures_attenuation
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.11 ÉVÉNEMENTS SÉCURITÉ                                ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "evts_select" ON evenements_securite;
CREATE POLICY "evts_select" ON evenements_securite
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND deleted_at IS NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR (get_user_role() IN ('focal_operator','staff_operator')
          AND aerodrome_id = get_user_aerodrome_id())
    )
  );

DROP POLICY IF EXISTS "evts_write" ON evenements_securite;
CREATE POLICY "evts_write" ON evenements_securite
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.12 ÉCARTS                                             ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "ecarts_select" ON ecarts;
CREATE POLICY "ecarts_select" ON ecarts
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND deleted_at IS NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR (
        get_user_role() IN ('focal_operator','staff_operator')
        AND (
          -- Correspondance directe sur aerodrome_id (cas normal)
          aerodrome_id = get_user_aerodrome_id()
          -- Fallback : l'écart est lié à une surveillance de cet aérodrome
          -- (couvre les cas où aerodrome_id n'est pas renseigné directement)
          OR surveillance_id IN (
            SELECT id FROM surveillances
            WHERE aerodrome_id = get_user_aerodrome_id()
          )
        )
      )
    )
  );

DROP POLICY IF EXISTS "ecarts_write" ON ecarts;
CREATE POLICY "ecarts_write" ON ecarts
  FOR ALL USING (
    get_user_role() IN ('admin','inspector')
    OR (
      get_user_role() = 'focal_operator'
      AND (
        aerodrome_id = get_user_aerodrome_id()
        OR surveillance_id IN (
          SELECT id FROM surveillances
          WHERE aerodrome_id = get_user_aerodrome_id()
        )
      )
    )
  );

-- 2026-10-08 — Contraintes CHECK statut alignées sur les unions du code
-- (type Ecart.statut / EvenementSecurite.statut) : la prod rejetait
-- 'en_attente_validation_chef' (évaluation PAC) et rejettera les autres
-- statuts du cycle (preuves_*, attente_operateur, ...). À appliquer dans
-- Supabase. Vérification préalable (doit retourner 0 ligne) :
--   SELECT statut, COUNT(*) FROM ecarts GROUP BY statut;
--   SELECT statut, COUNT(*) FROM evenements_securite GROUP BY statut;
ALTER TABLE ecarts DROP CONSTRAINT IF EXISTS ecarts_statut_check;
ALTER TABLE ecarts ADD CONSTRAINT ecarts_statut_check CHECK (statut IN (
  'ouvert','pac_attendu','pac_soumis','pac_refuse','pac_accepte',
  'preuves_soumises','preuves_evaluees','en_retard','cloture',
  'en_attente_validation_chef'
));
ALTER TABLE evenements_securite DROP CONSTRAINT IF EXISTS evenements_securite_statut_check;
ALTER TABLE evenements_securite ADD CONSTRAINT evenements_securite_statut_check CHECK (statut IN (
  'recu','assigne','accepte','refuse','attente_operateur','en_cours',
  'analyse','ecart_cree','rapport_redige','soumis_validation','retourne','cloture'
));

-- Événement-Écart (jonction)
DROP POLICY IF EXISTS "evenement_ecarts_select" ON evenement_ecarts;
CREATE POLICY "evenement_ecarts_select" ON evenement_ecarts
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "evenement_ecarts_write" ON evenement_ecarts;
CREATE POLICY "evenement_ecarts_write" ON evenement_ecarts
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Historique écarts
-- Table longtemps absente du schéma de référence (drift : elle existait en base
-- sans être documentée), d'où un CHECK `type` désaligné du code : les valeurs
-- 'validation_chef', 'ajustement_delais' et 'reconciliation' étaient rejetées
-- (400) et TOUT le lot d'historique d'un écart était perdu silencieusement.
CREATE TABLE IF NOT EXISTS historique_ecarts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ecart_id     uuid REFERENCES ecarts(id) ON DELETE CASCADE,
  type         text NOT NULL,
  date         timestamptz NOT NULL DEFAULT now(),
  acteur       text NOT NULL DEFAULT '',
  role_acteur  text NOT NULL DEFAULT '',
  description  text NOT NULL DEFAULT '',
  details      jsonb,
  fichiers     jsonb NOT NULL DEFAULT '[]'::jsonb
);

-- Aligne le CHECK sur l'union TypeScript (HistoriqueEcart.type) — 12 valeurs.
ALTER TABLE historique_ecarts DROP CONSTRAINT IF EXISTS historique_ecarts_type_check;
ALTER TABLE historique_ecarts ADD CONSTRAINT historique_ecarts_type_check CHECK (type IN (
  'creation','notification','soumission_pac','evaluation_pac','validation_chef',
  'soumission_preuves','validation_preuves','cloture','reconciliation','rappel',
  'retard','ajustement_delais'
));

CREATE INDEX IF NOT EXISTS idx_hist_ecarts_ecart ON historique_ecarts(ecart_id, date);

DROP POLICY IF EXISTS "historique_ecarts_select" ON historique_ecarts;
CREATE POLICY "historique_ecarts_select" ON historique_ecarts
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "historique_ecarts_insert" ON historique_ecarts;
CREATE POLICY "historique_ecarts_insert" ON historique_ecarts
  FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "historique_ecarts_delete" ON historique_ecarts;
CREATE POLICY "historique_ecarts_delete" ON historique_ecarts
  FOR DELETE USING (get_user_role() = 'admin');

-- Écarts rédaction
DROP POLICY IF EXISTS "ecarts_redaction_select" ON ecarts_redaction;
CREATE POLICY "ecarts_redaction_select" ON ecarts_redaction
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "ecarts_redaction_write" ON ecarts_redaction;
CREATE POLICY "ecarts_redaction_write" ON ecarts_redaction
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.13 CHECKLIST                                          ║
-- ╚══════════════════════════════════════════════════════════╝

-- Items (déjà dans schéma, réécrit complet)
DROP POLICY IF EXISTS "checklist_items_select" ON checklist_items;
CREATE POLICY "checklist_items_select" ON checklist_items
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "checklist_items_write" ON checklist_items;
CREATE POLICY "checklist_items_write" ON checklist_items
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Hiérarchie (domaines / sous / sous-sous)
DROP POLICY IF EXISTS "checklist_domaines_select" ON checklist_domaines;
CREATE POLICY "checklist_domaines_select" ON checklist_domaines
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "checklist_domaines_write" ON checklist_domaines;
CREATE POLICY "checklist_domaines_write" ON checklist_domaines
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "checklist_sd_select" ON checklist_sous_domaines;
CREATE POLICY "checklist_sd_select" ON checklist_sous_domaines
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "checklist_sd_write" ON checklist_sous_domaines;
CREATE POLICY "checklist_sd_write" ON checklist_sous_domaines
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "checklist_ssd_select" ON checklist_sous_sous_domaines;
CREATE POLICY "checklist_ssd_select" ON checklist_sous_sous_domaines
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "checklist_ssd_write" ON checklist_sous_sous_domaines;
CREATE POLICY "checklist_ssd_write" ON checklist_sous_sous_domaines
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ╔══════════════════════════════════════════════════════════╗
