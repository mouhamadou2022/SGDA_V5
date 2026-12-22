-- SGDA V5 — Partie 28 : Groupes de vérification (section 45)
--
-- Permet de définir des groupes d'inspecteurs (chef de groupe, domaines
-- attribués, membres) directement depuis les modules Planning et Surveillance.
-- Les groupes sont persistés en JSONB sur le planning (préparation) et sur la
-- surveillance (exécution), puis synchronisés avec les dossiers liés.
--
-- Idempotent : peut être rejoué sans détruire les données existantes.

ALTER TABLE plannings ADD COLUMN IF NOT EXISTS groupes JSONB DEFAULT '[]'::jsonb;
ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS groupes JSONB DEFAULT '[]'::jsonb;

COMMENT ON COLUMN plannings.groupes IS
  'Groupes de vérification du planning : [{ id, nom, chef_id, membres_ids, experts_externes, domaines }]';
COMMENT ON COLUMN surveillances.groupes IS
  'Groupes de vérification de la surveillance : [{ id, nom, chef_id, membres_ids, experts_externes, domaines }]';
