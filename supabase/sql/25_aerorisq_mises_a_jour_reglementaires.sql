-- ============================================================
-- SGDA V5 — Partie 25 : mises à jour réglementaires & formations
-- Fichier idempotent — exécuter après 24_aerorisq_campagnes_auto_evaluation.sql.
-- ============================================================
-- SECTION 42 — VEILLE RÉGLEMENTAIRE DIFFUSÉE AUX EXPLOITANTS
--
-- L'ANACIM publie une mise à jour liée à un document du Kit (ex. nouveau RAS
-- remplaçant un RAS existant) avec :
--   - les parties amendées (référence, titre, contenu) ;
--   - l'impact et l'échéance de mise en conformité ;
--   - une formation requise éventuelle sur les nouvelles exigences ;
--   - les aérodromes ciblés (vide = tous les exploitants ayant accès au doc).
--
-- L'exploitant (point focal) accuse lecture, marque les amendements appliqués
-- et planifie / réalise la formation. Le DG exploitant et le personnel sont en
-- lecture seule. L'ANACIM consulte le suivi de tous les aérodromes.
-- ============================================================

CREATE TABLE IF NOT EXISTS regulatory_updates (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id            uuid NOT NULL REFERENCES kit_documents(id) ON DELETE CASCADE,
  titre                  text NOT NULL,
  version_precedente     text,
  version_nouvelle       text,
  impact                 text NOT NULL DEFAULT 'modere'
                         CHECK (impact IN ('majeur', 'modere', 'mineur')),
  resume                 text NOT NULL DEFAULT '',
  parties_amendees       jsonb NOT NULL DEFAULT '[]'::jsonb,
  date_publication       timestamptz NOT NULL DEFAULT now(),
  echeance               timestamptz,
  shared_aerodrome_ids   jsonb NOT NULL DEFAULT '[]'::jsonb,
  formation_requise      boolean NOT NULL DEFAULT false,
  formation_titre        text,
  formation_description  text,
  formation_duree_heures integer,
  statut                 text NOT NULL DEFAULT 'publie'
                         CHECK (statut IN ('publie', 'archive')),
  created_by             uuid,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_regulatory_updates_document
  ON regulatory_updates (document_id, date_publication DESC);
CREATE INDEX IF NOT EXISTS idx_regulatory_updates_statut
  ON regulatory_updates (statut, date_publication DESC);

CREATE TABLE IF NOT EXISTS regulatory_update_suivi (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  update_id              uuid NOT NULL REFERENCES regulatory_updates(id) ON DELETE CASCADE,
  aerodrome_id           uuid NOT NULL REFERENCES aerodromes(id) ON DELETE CASCADE,
  statut                 text NOT NULL DEFAULT 'a_traiter'
                         CHECK (statut IN ('a_traiter', 'lu', 'amendements_appliques')),
  formation_statut       text NOT NULL DEFAULT 'non_requise'
                         CHECK (formation_statut IN ('non_requise', 'a_planifier', 'planifiee', 'realisee')),
  lu_par                 uuid,
  lu_le                  timestamptz,
  formation_date_prevue  date,
  formation_date_realisee date,
  formation_participants text,
  commentaire            text,
  updated_by             uuid,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (update_id, aerodrome_id)
);

CREATE INDEX IF NOT EXISTS idx_regulatory_suivi_update
  ON regulatory_update_suivi (update_id);
CREATE INDEX IF NOT EXISTS idx_regulatory_suivi_aerodrome
  ON regulatory_update_suivi (aerodrome_id);

ALTER TABLE regulatory_updates ENABLE ROW LEVEL SECURITY;
ALTER TABLE regulatory_update_suivi ENABLE ROW LEVEL SECURITY;

-- Lecture des mises à jour : rôles ANACIM + exploitants dont le document est
-- accessible et l'aérodrome ciblé (liste vide = tous les exploitants du doc).
DROP POLICY IF EXISTS "regulatory_updates_select" ON regulatory_updates;
CREATE POLICY "regulatory_updates_select" ON regulatory_updates
  FOR SELECT TO authenticated
  USING (
    get_user_role() IN ('admin', 'inspector', 'dg_anacim')
    OR (
      get_user_role() IN ('dg_operator', 'focal_operator', 'staff_operator')
      AND (
        jsonb_array_length(COALESCE(shared_aerodrome_ids, '[]'::jsonb)) = 0
        OR shared_aerodrome_ids ? get_user_aerodrome_id()::text
      )
      AND EXISTS (
        SELECT 1 FROM kit_documents k
        WHERE k.id = regulatory_updates.document_id
          AND k.accessible_exploitant = true
          AND (
            jsonb_array_length(COALESCE(k.shared_aerodrome_ids, '[]'::jsonb)) = 0
            OR k.shared_aerodrome_ids ? get_user_aerodrome_id()::text
          )
      )
    )
  );

DROP POLICY IF EXISTS "regulatory_updates_write" ON regulatory_updates;
CREATE POLICY "regulatory_updates_write" ON regulatory_updates
  FOR ALL TO authenticated
  USING (get_user_role() IN ('admin', 'inspector'))
  WITH CHECK (get_user_role() IN ('admin', 'inspector'));

-- Suivi par aérodrome : lecture ANACIM + exploitants de l'aérodrome ;
-- écriture admin/inspector + point focal de l'aérodrome.
DROP POLICY IF EXISTS "regulatory_suivi_select" ON regulatory_update_suivi;
CREATE POLICY "regulatory_suivi_select" ON regulatory_update_suivi
  FOR SELECT TO authenticated
  USING (
    get_user_role() IN ('admin', 'inspector', 'dg_anacim')
    OR (
      get_user_role() IN ('dg_operator', 'focal_operator', 'staff_operator')
      AND aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "regulatory_suivi_write" ON regulatory_update_suivi;
CREATE POLICY "regulatory_suivi_write" ON regulatory_update_suivi
  FOR ALL TO authenticated
  USING (
    get_user_role() IN ('admin', 'inspector')
    OR (get_user_role() = 'focal_operator' AND aerodrome_id = get_user_aerodrome_id())
  )
  WITH CHECK (
    get_user_role() IN ('admin', 'inspector')
    OR (get_user_role() = 'focal_operator' AND aerodrome_id = get_user_aerodrome_id())
  );

GRANT SELECT, INSERT, UPDATE ON regulatory_updates TO authenticated;
GRANT SELECT, INSERT, UPDATE ON regulatory_update_suivi TO authenticated;

-- ============================================================
-- FIN SECTION 42 — VEILLE RÉGLEMENTAIRE DIFFUSÉE AUX EXPLOITANTS
-- ============================================================
