-- SGDA V5 — Partie 29 : Plan annuel — traçabilité de la pertinence et clôture (section 46)
--
-- - source : origine de la mission (profil de risque, carry-over écart/PAC/mission N,
--   renouvellement certification/homologation, suggestion AERORISQ, ajout manuel) ;
-- - pertinence : score 0-100, niveau, justifications et impact conservés pour
--   l'audit et l'affichage du plan annuel ;
-- - cloture_le : date de clôture réelle (surveillance clôturée + rapport transmis
--   à l'exploitant) ;
-- - decision_n1 : décision d'arbitrage N+1 (refus / report motivé).
--
-- Idempotent : peut être rejoué sans détruire les données existantes.
-- Les écritures tolèrent l'absence de ces colonnes via ecrireAvecReparation,
-- mais leur exécution est nécessaire pour conserver ces informations en base.

ALTER TABLE plannings ADD COLUMN IF NOT EXISTS source JSONB;
ALTER TABLE plannings ADD COLUMN IF NOT EXISTS pertinence JSONB;
ALTER TABLE plannings ADD COLUMN IF NOT EXISTS cloture_le TIMESTAMPTZ;
ALTER TABLE plannings ADD COLUMN IF NOT EXISTS decision_n1 JSONB;

COMMENT ON COLUMN plannings.source IS
  'Origine de la mission : { type, raison, details[] }';
COMMENT ON COLUMN plannings.pertinence IS
  'Score de pertinence : { score, niveau, justifications[], impact }';
COMMENT ON COLUMN plannings.cloture_le IS
  'Date de clôture réelle : surveillance clôturée et rapport transmis à l''exploitant';
COMMENT ON COLUMN plannings.decision_n1 IS
  'Décision d''arbitrage N+1 conservée pour audit : { statut, motif, le }';
