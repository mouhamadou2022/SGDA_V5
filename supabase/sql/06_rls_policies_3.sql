-- ============================================================
-- SGDA V5 ? Partie 06/18 : Policies RLS 3/3 (sections 7.17 ? 7.27)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- ║  7.17 DOSSIERS                                           ║
-- ╚══════════════════════════════════════════════════════════╝

-- Dossiers = internes ANACIM. Les inspecteurs lisent tout (même niveau
-- d'information) mais n'agissent que sur leurs dossiers ; l'admin gère
-- la création, les métadonnées et la suppression. Aucun accès exploitant.
DROP POLICY IF EXISTS "dossiers_write" ON dossiers;
DROP POLICY IF EXISTS "dossiers_select" ON dossiers;
CREATE POLICY "dossiers_select" ON dossiers
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND get_user_role() IN ('admin','inspector')
  );

DROP POLICY IF EXISTS "dossiers_insert" ON dossiers;
CREATE POLICY "dossiers_insert" ON dossiers
  FOR INSERT WITH CHECK (get_user_role() = 'admin');

DROP POLICY IF EXISTS "dossiers_update" ON dossiers;
CREATE POLICY "dossiers_update" ON dossiers
  FOR UPDATE
  USING (
    get_user_role() = 'admin'
    OR (
      get_user_role() = 'inspector'
      AND (
        inspecteur_id = get_user_internal_id()
        OR COALESCE(assignments, '[]'::jsonb) @> jsonb_build_array(
          jsonb_build_object('inspecteur_id', get_user_internal_id()::text)
        )
      )
    )
  )
  WITH CHECK (
    get_user_role() = 'admin'
    OR (
      get_user_role() = 'inspector'
      AND (
        inspecteur_id = get_user_internal_id()
        OR COALESCE(assignments, '[]'::jsonb) @> jsonb_build_array(
          jsonb_build_object('inspecteur_id', get_user_internal_id()::text)
        )
      )
    )
  );

DROP POLICY IF EXISTS "dossiers_delete" ON dossiers;
CREATE POLICY "dossiers_delete" ON dossiers
  FOR DELETE USING (get_user_role() = 'admin');

-- Un inspecteur assigné ne peut modifier que sa propre ligne d'assignation
-- et les artefacts de traitement (progression, checklist, analyses, historique,
-- extensions). Les métadonnées restent réservées à l'admin.
CREATE OR REPLACE FUNCTION protect_dossier_metadata()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id text := get_user_internal_id()::text;
  v_old_assignment jsonb;
  v_new_assignment jsonb;
BEGIN
  IF auth.uid() IS NULL OR get_user_role() = 'admin' THEN
    RETURN NEW;
  END IF;

  IF NEW.titre             IS DISTINCT FROM OLD.titre
     OR NEW.reference         IS DISTINCT FROM OLD.reference
     OR NEW.categorie         IS DISTINCT FROM OLD.categorie
     OR NEW.aerodrome_id      IS DISTINCT FROM OLD.aerodrome_id
     OR NEW.demandeur         IS DISTINCT FROM OLD.demandeur
     OR NEW.service_assigne   IS DISTINCT FROM OLD.service_assigne
     OR NEW.inspecteur_id     IS DISTINCT FROM OLD.inspecteur_id
     OR NEW.instructions      IS DISTINCT FROM OLD.instructions
     OR NEW.date_instruction  IS DISTINCT FROM OLD.date_instruction
     OR NEW.date_limite       IS DISTINCT FROM OLD.date_limite
     OR NEW.urgence           IS DISTINCT FROM OLD.urgence
     OR NEW.fichiers          IS DISTINCT FROM OLD.fichiers
     OR NEW.preuve_traitement IS DISTINCT FROM OLD.preuve_traitement
     OR NEW.archived_at       IS DISTINCT FROM OLD.archived_at
     OR NEW.created_by        IS DISTINCT FROM OLD.created_by
     OR NEW.created_at        IS DISTINCT FROM OLD.created_at
     OR NEW.formulaires       IS DISTINCT FROM OLD.formulaires
  THEN
    RAISE EXCEPTION 'Seul un administrateur peut modifier les métadonnées d''un dossier';
  END IF;

  -- Le statut peut évoluer côté inspecteur uniquement vers « en_cours »
  -- (accusé de réception / démarrage du traitement). Les autres transitions
  -- (terminé, archivé, retour) restent réservées à l'administrateur.
  IF NEW.statut IS DISTINCT FROM OLD.statut
     AND NOT (NEW.statut = 'en_cours' AND OLD.statut IN ('en_attente', 'en_cours'))
  THEN
    RAISE EXCEPTION 'Seul un administrateur peut modifier le statut d''un dossier';
  END IF;

  IF COALESCE(NEW.assignments, '[]'::jsonb) IS DISTINCT FROM COALESCE(OLD.assignments, '[]'::jsonb) THEN
    IF jsonb_array_length(COALESCE(NEW.assignments, '[]'::jsonb)) <> jsonb_array_length(COALESCE(OLD.assignments, '[]'::jsonb)) THEN
      RAISE EXCEPTION 'Seul un administrateur peut ajouter ou retirer une assignation';
    END IF;

    FOR v_old_assignment IN
      SELECT value FROM jsonb_array_elements(COALESCE(OLD.assignments, '[]'::jsonb))
    LOOP
      SELECT value INTO v_new_assignment
      FROM jsonb_array_elements(COALESCE(NEW.assignments, '[]'::jsonb))
      WHERE COALESCE(value->>'id', '') = COALESCE(v_old_assignment->>'id', '')
        AND COALESCE(value->>'inspecteur_id', '') = COALESCE(v_old_assignment->>'inspecteur_id', '')
      LIMIT 1;

      IF (v_new_assignment IS NULL OR v_new_assignment IS DISTINCT FROM v_old_assignment)
         AND COALESCE(v_old_assignment->>'inspecteur_id', '') <> COALESCE(v_user_id, '')
      THEN
        RAISE EXCEPTION 'Un inspecteur ne peut modifier que sa propre assignation';
      END IF;
    END LOOP;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_dossier_metadata ON dossiers;
CREATE TRIGGER trg_protect_dossier_metadata
  BEFORE UPDATE ON dossiers
  FOR EACH ROW EXECUTE FUNCTION protect_dossier_metadata();

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.18 PROFILS RISQUE & SCORES                            ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "profils_select" ON profils_risque;
CREATE POLICY "profils_select" ON profils_risque
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "profils_write" ON profils_risque;
CREATE POLICY "profils_write" ON profils_risque
  FOR ALL USING (
    get_user_role() IN ('admin','inspector')
    OR (
      get_user_role() = 'focal_operator'
      AND aerodrome_id = get_user_aerodrome_id()
    )
  );

-- Scores historiques
DROP POLICY IF EXISTS "scores_hist_select" ON scores_historique;
CREATE POLICY "scores_hist_select" ON scores_historique
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "scores_hist_write" ON scores_historique;
CREATE POLICY "scores_hist_write" ON scores_historique
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Risk index feedbacks
DROP POLICY IF EXISTS "risk_feedbacks_select" ON risk_index_feedbacks;
CREATE POLICY "risk_feedbacks_select" ON risk_index_feedbacks
  FOR SELECT USING (
    get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
  );

DROP POLICY IF EXISTS "risk_feedbacks_insert" ON risk_index_feedbacks;
CREATE POLICY "risk_feedbacks_insert" ON risk_index_feedbacks
  FOR INSERT WITH CHECK (get_user_role() IN ('admin','inspector'));

-- Prédictions
DROP POLICY IF EXISTS "prediction_hist_select" ON prediction_history;
CREATE POLICY "prediction_hist_select" ON prediction_history
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "prediction_hist_write" ON prediction_history;
CREATE POLICY "prediction_hist_write" ON prediction_history
  FOR ALL USING (
    get_user_role() IN ('admin','inspector')
    OR (
      get_user_role() = 'focal_operator'
      AND aerodrome_id = get_user_aerodrome_id()
    )
  );

-- Action outcomes
DROP POLICY IF EXISTS "action_outcomes_select" ON action_outcomes;
CREATE POLICY "action_outcomes_select" ON action_outcomes
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "action_outcomes_write" ON action_outcomes;
CREATE POLICY "action_outcomes_write" ON action_outcomes
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Change points
DROP POLICY IF EXISTS "change_points_select" ON change_points;
CREATE POLICY "change_points_select" ON change_points
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "change_points_write" ON change_points;
CREATE POLICY "change_points_write" ON change_points
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Alertes proactives
DROP POLICY IF EXISTS "alertes_pro_select" ON alertes_proactives;
CREATE POLICY "alertes_pro_select" ON alertes_proactives
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "alertes_pro_write" ON alertes_proactives;
CREATE POLICY "alertes_pro_write" ON alertes_proactives
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.19 DÉLÉGATIONS & ALERTES SÉCURITÉ                     ║
-- ╚══════════════════════════════════════════════════════════╝

-- Table delegations : était référencée par les policies RLS et la
-- synchro offline (/api/sync) mais n'était créée nulle part.
-- Idempotente : safe à ré-exécuter.
CREATE TABLE IF NOT EXISTS delegations (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Références métier
  surveillance_id       UUID REFERENCES surveillances(id) ON DELETE CASCADE,
  aerodrome_id          UUID REFERENCES aerodromes(id)   ON DELETE CASCADE,
  chef_id               UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,
  assigne_a             UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,
  assigne_par           UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,

  -- Domaine réglementaire délégué (SGS, PHY, OLS, RA…)
  domaine               TEXT NOT NULL,
  domaine_nom           TEXT,
  type_surveillance     TEXT,

  -- Suivi
  items_ids             JSONB NOT NULL DEFAULT '[]'::jsonb,
  items_count           INTEGER,
  progression           INTEGER NOT NULL DEFAULT 0,
  statut                TEXT NOT NULL DEFAULT 'assigne' CHECK (statut IN (
    'assigne','checklist_en_cours','checklist_signee',
    'ecarts_en_cours','ecarts_signes','transmis_chef',
    'en_cours','termine','bloque'
  )),

  -- Signatures
  checklist_signature_url TEXT,
  checklist_signe_le      TIMESTAMPTZ,
  ecarts_signature_url    TEXT,
  ecarts_signes_le        TIMESTAMPTZ,
  transmis_le             TIMESTAMPTZ,

  -- Horodatages d'activité
  assigne_le              TIMESTAMPTZ,
  derniere_activite       TIMESTAMPTZ,
  derniere_sync           TIMESTAMPTZ
);

-- Index pour les requêtes courantes (getDelegationsBySurveillance, par inspecteur, par domaine)
CREATE INDEX IF NOT EXISTS idx_delegations_surveillance ON delegations(surveillance_id);
CREATE INDEX IF NOT EXISTS idx_delegations_assigne_a     ON delegations(assigne_a);
CREATE INDEX IF NOT EXISTS idx_delegations_domaine       ON delegations(domaine);

-- Robustesse (erreurs 42703 / PGRST204 constatées en phase de test) :
-- sur les bases créées avant la version complète, `delegations` n'a que
-- id/surveillance_id/aerodrome_id/chef_id/domaine/assigne_a/assigne_par/
-- items_ids/progression/statut/assigne_le/derniere_activite/derniere_sync.
-- CREATE TABLE IF NOT EXISTS ne complète pas une table préexistante : on
-- ajoute les colonnes manquantes (idempotent) puis on aligne la contrainte
-- statut sur les valeurs réellement écrites par l'application.
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS created_at            TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS updated_at            TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS domaine_nom           TEXT;
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS type_surveillance     TEXT;
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS items_count           INTEGER;
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS checklist_signature_url TEXT;
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS checklist_signe_le    TIMESTAMPTZ;
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS ecarts_signature_url  TEXT;
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS ecarts_signes_le      TIMESTAMPTZ;
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS transmis_le           TIMESTAMPTZ;

-- Aligner la contrainte statut AVANT de normaliser les valeurs : sur les
-- bases anciennes la contrainte n'autorisait pas 'assigne', donc l'UPDATE
-- ci-dessous échouait et bloquait tout le script. On supprime donc toute
-- contrainte CHECK portant sur `statut`, on normalise, puis on recrée.
DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT conname
      FROM pg_constraint
     WHERE conrelid = 'public.delegations'::regclass
       AND contype  = 'c'
       AND pg_get_constraintdef(oid) ILIKE '%statut%'
  LOOP
    EXECUTE format('ALTER TABLE public.delegations DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

-- Normaliser les anciennes valeurs (plus aucune contrainte ne bloque).
UPDATE delegations SET statut = 'assigne'
 WHERE statut IS NULL OR statut NOT IN (
   'assigne','checklist_en_cours','checklist_signee',
   'ecarts_en_cours','ecarts_signes','transmis_chef',
   'en_cours','termine','bloque'
 );
ALTER TABLE delegations ADD CONSTRAINT delegations_statut_check CHECK (statut IN (
  'assigne','checklist_en_cours','checklist_signee',
  'ecarts_en_cours','ecarts_signes','transmis_chef',
  'en_cours','termine','bloque'
));
ALTER TABLE delegations ALTER COLUMN statut SET DEFAULT 'assigne';

-- Trigger updated_at
CREATE OR REPLACE FUNCTION trigger_delegations_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_delegations_updated_at ON delegations;
CREATE TRIGGER trg_delegations_updated_at
  BEFORE UPDATE ON delegations
  FOR EACH ROW EXECUTE FUNCTION trigger_delegations_updated_at();

ALTER TABLE delegations ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON delegations TO authenticated;

DROP POLICY IF EXISTS "delegations_select" ON delegations;
CREATE POLICY "delegations_select" ON delegations
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR chef_id   = get_user_internal_id()
      OR assigne_a = get_user_internal_id()
    )
  );

DROP POLICY IF EXISTS "delegations_write" ON delegations;
CREATE POLICY "delegations_write" ON delegations
  FOR ALL USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector')
      OR chef_id = get_user_internal_id()
    )
  );

DROP POLICY IF EXISTS "alertes_sec_select" ON alertes_securite;
CREATE POLICY "alertes_sec_select" ON alertes_securite
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR declenchee_par = get_user_internal_id()
    )
  );

DROP POLICY IF EXISTS "alertes_sec_write" ON alertes_securite;
CREATE POLICY "alertes_sec_write" ON alertes_securite
  FOR ALL USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector')
      OR declenchee_par = get_user_internal_id()
    )
  );

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.20 SIGNATURES, PRÉSENCES, NOTIFICATIONS               ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "signatures_select" ON signatures;
CREATE POLICY "signatures_select" ON signatures
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "signatures_insert" ON signatures;
CREATE POLICY "signatures_insert" ON signatures
  FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "signatures_delete" ON signatures;
CREATE POLICY "signatures_delete" ON signatures
  FOR DELETE USING (get_user_role() = 'admin');

DROP POLICY IF EXISTS "presence_select" ON presence_entries;
CREATE POLICY "presence_select" ON presence_entries
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "presence_write" ON presence_entries;
-- 2026-10-08 — les points focaux remplissent aussi les fiches de présence :
-- INSERT ouvert aux opérateurs, UPDATE/DELETE réservés admin/inspecteur.
-- (À appliquer dans Supabase. DROP préalables : CREATE POLICY n'a pas
-- d'IF NOT EXISTS, le bloc doit rester réexécutable sans erreur 42710.)
DROP POLICY IF EXISTS "presence_insert_tous" ON presence_entries;
DROP POLICY IF EXISTS "presence_update_admin" ON presence_entries;
DROP POLICY IF EXISTS "presence_delete_admin" ON presence_entries;
CREATE POLICY "presence_insert_tous" ON presence_entries
  FOR INSERT WITH CHECK (
    auth.uid() IS NOT NULL
    AND get_user_role() IN ('admin','inspector','dg_anacim','dg_operator','focal_operator','staff_operator')
  );
CREATE POLICY "presence_update_admin" ON presence_entries
  FOR UPDATE USING (get_user_role() IN ('admin','inspector'));
CREATE POLICY "presence_delete_admin" ON presence_entries
  FOR DELETE USING (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "notifications_select" ON notifications;
CREATE POLICY "notifications_select" ON notifications
  FOR SELECT USING (
    user_id = get_user_internal_id()
    OR get_user_role() = 'admin'
  );

DROP POLICY IF EXISTS "notifications_update" ON notifications;
CREATE POLICY "notifications_update" ON notifications
  FOR UPDATE USING (user_id = get_user_internal_id());

DROP POLICY IF EXISTS "notifications_insert" ON notifications;
CREATE POLICY "notifications_insert" ON notifications
  FOR INSERT WITH CHECK (
    auth.uid() IS NOT NULL
    AND get_user_role() IN ('admin','inspector','dg_anacim','dg_operator','focal_operator','staff_operator')
  );

-- Chaque utilisateur peut supprimer ses propres notifications.
DROP POLICY IF EXISTS "notifications_delete" ON notifications;
CREATE POLICY "notifications_delete" ON notifications
  FOR DELETE USING (user_id = get_user_internal_id());

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.21 STORAGE — BUCKET DOCUMENTS                          ║
-- ╚══════════════════════════════════════════════════════════╝
-- Création idempotente du bucket (ignorée s'il existe déjà)
INSERT INTO storage.buckets (id, name, public)
SELECT 'documents', 'documents', true
WHERE NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'documents');

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.22 STORAGE — POLITIQUES BUCKET DOCUMENTS               ║
-- ╚══════════════════════════════════════════════════════════╝
-- FIX : l'upload du dossier PAC (PDF) par focal_operator
--       utilise supabase.storage avec la clé anon → RLS bloquait.
--       Ces politiques sur storage.objects autorisent le upload/download.

DROP POLICY IF EXISTS "documents_select" ON storage.objects;
CREATE POLICY "documents_select" ON storage.objects
  FOR SELECT USING (
    bucket_id = 'documents'
    AND auth.role() = 'authenticated'
  );

DROP POLICY IF EXISTS "documents_insert" ON storage.objects;
CREATE POLICY "documents_insert" ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'documents'
    AND auth.role() = 'authenticated'
  );

DROP POLICY IF EXISTS "documents_update" ON storage.objects;
CREATE POLICY "documents_update" ON storage.objects
  FOR UPDATE USING (
    bucket_id = 'documents'
    AND auth.role() = 'authenticated'
  );

DROP POLICY IF EXISTS "documents_delete" ON storage.objects;
CREATE POLICY "documents_delete" ON storage.objects
  FOR DELETE USING (
    bucket_id = 'documents'
    AND auth.role() = 'authenticated'
  );

-- 2026-10-05 — Upload Kit sans session Supabase : l'app travaille le plus
-- souvent en anon (pas de session Auth ouverte) → l'INSERT échouait en
-- « row-level security policy » et les docs étaient sauvés SANS fichier
-- (illisibles pour l'IA, avec un faux « Document ajouté »).
-- Le bucket 'documents' est déjà public en lecture et la clé anon est déjà
-- dans le client : on autorise l'INSERT anonyme sur ce seul bucket.
-- (UPDATE/DELETE restent réservés aux authentifiés.)
DROP POLICY IF EXISTS "documents_insert_anon" ON storage.objects;
CREATE POLICY "documents_insert_anon" ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'documents'
  );

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.23 CODES D'ACCÈS                                      ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "codes_select" ON codes_acces;
CREATE POLICY "codes_select" ON codes_acces
  FOR SELECT USING (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "codes_write" ON codes_acces;
CREATE POLICY "codes_write" ON codes_acces
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Policy spéciale pour la lecture du code au moment du login
-- (la requête loginWithCode tourne sans session Auth → anon)
DROP POLICY IF EXISTS "codes_anon_read" ON codes_acces;
CREATE POLICY "codes_anon_read" ON codes_acces
  FOR SELECT
  TO anon
  USING ("statut" = 'actif');
-- Seuls les codes actifs sont visibles sans session, et seulement
-- les colonnes nécessaires à la validation (code, aerodrome_id,
-- code_type, expires_at). L'appli ne peut pas filtrer les colonnes
-- ici — c'est à gérer dans votre logique applicative.

-- ── Fix: laisser les admins/inspecteurs créer/révoquer des codes ──
ALTER TABLE codes_acces DROP CONSTRAINT IF EXISTS codes_acces_statut_check;
ALTER TABLE codes_acces ADD CONSTRAINT codes_acces_statut_check
  CHECK (statut IN ('actif', 'expire', 'revogue'));

DROP POLICY IF EXISTS "codes_acces_insert" ON codes_acces;
CREATE POLICY "codes_acces_insert" ON codes_acces
  FOR INSERT WITH CHECK (
    -- Rôles réels en base : 'inspector' (jamais 'inspecteur').
    get_user_role() IN ('admin', 'inspector', 'super_admin')
  );

DROP POLICY IF EXISTS "codes_acces_update" ON codes_acces;
CREATE POLICY "codes_acces_update" ON codes_acces
  FOR UPDATE USING (
    get_user_role() IN ('admin', 'inspector', 'super_admin')
  );

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.24 AUDIT LOGS                                         ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "audit_select" ON audit_logs;
CREATE POLICY "audit_select" ON audit_logs
  FOR SELECT USING (get_user_role() = 'admin');

DROP POLICY IF EXISTS "audit_insert" ON audit_logs;
CREATE POLICY "audit_insert" ON audit_logs
  FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.25 FEEDBACKS IA                                       ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "prefill_feedbacks_select" ON prefill_aerodrome_feedbacks;
CREATE POLICY "prefill_feedbacks_select" ON prefill_aerodrome_feedbacks
  FOR SELECT USING (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "prefill_feedbacks_insert" ON prefill_aerodrome_feedbacks;
CREATE POLICY "prefill_feedbacks_insert" ON prefill_aerodrome_feedbacks
  FOR INSERT WITH CHECK (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "ecarts_oaci_feedbacks_select" ON ecarts_oaci_feedbacks;
CREATE POLICY "ecarts_oaci_feedbacks_select" ON ecarts_oaci_feedbacks
  FOR SELECT USING (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "ecarts_oaci_feedbacks_insert" ON ecarts_oaci_feedbacks;
CREATE POLICY "ecarts_oaci_feedbacks_insert" ON ecarts_oaci_feedbacks
  FOR INSERT WITH CHECK (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "pac_feedbacks_select" ON pac_learning_feedbacks;
CREATE POLICY "pac_feedbacks_select" ON pac_learning_feedbacks
  FOR SELECT USING (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "pac_feedbacks_insert" ON pac_learning_feedbacks;
CREATE POLICY "pac_feedbacks_insert" ON pac_learning_feedbacks
  FOR INSERT WITH CHECK (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "preuve_feedbacks_select" ON preuve_learning_feedbacks;
CREATE POLICY "preuve_feedbacks_select" ON preuve_learning_feedbacks
  FOR SELECT USING (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "preuve_feedbacks_insert" ON preuve_learning_feedbacks;
CREATE POLICY "preuve_feedbacks_insert" ON preuve_learning_feedbacks
  FOR INSERT WITH CHECK (get_user_role() IN ('admin','inspector'));

-- Performances modèles IA
DROP POLICY IF EXISTS "model_perf_select" ON model_performance;
CREATE POLICY "model_perf_select" ON model_performance
  FOR SELECT USING (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "model_perf_write" ON model_performance;
CREATE POLICY "model_perf_write" ON model_performance
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.26 SUGGESTION FEEDBACKS (APPRENTISSAGE IA)           ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "suggestion_fb_select" ON suggestion_feedbacks;
CREATE POLICY "suggestion_fb_select" ON suggestion_feedbacks
  FOR SELECT USING (get_user_role() IN ('admin','inspector','dg_anacim','dg_operator'));

DROP POLICY IF EXISTS "suggestion_fb_insert" ON suggestion_feedbacks;
CREATE POLICY "suggestion_fb_insert" ON suggestion_feedbacks
  FOR INSERT WITH CHECK (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "suggestion_fb_update" ON suggestion_feedbacks;
CREATE POLICY "suggestion_fb_update" ON suggestion_feedbacks
  FOR UPDATE USING (get_user_role() = 'admin');

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.27 ML MODEL WEIGHTS (PERSISTANCE MODÈLE)             ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "ml_weights_select" ON ml_model_weights;
CREATE POLICY "ml_weights_select" ON ml_model_weights
  FOR SELECT USING (get_user_role() IN ('admin','inspector','dg_anacim','dg_operator'));

DROP POLICY IF EXISTS "ml_weights_upsert" ON ml_model_weights;
CREATE POLICY "ml_weights_upsert" ON ml_model_weights
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ============================================================
