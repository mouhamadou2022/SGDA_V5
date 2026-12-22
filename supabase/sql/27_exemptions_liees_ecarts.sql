-- SGDA V5 — Partie 27 : Exemptions rattachées aux écarts (section 44)
--
-- Une exemption est une demande de l'exploitant portant sur un écart qu'il ne
-- peut pas corriger dans les délais requis, en raison de contraintes
-- financières, topographiques, environnementales, techniques, réglementaires
-- ou opérationnelles. L'inspecteur instruit ensuite la demande et suit les
-- mesures d'atténuation en surveillance continue.
--
-- Idempotent : peut être rejoué sans détruire les données existantes.

ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS ecart_id uuid;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS contraintes jsonb DEFAULT '[]'::jsonb;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'ecarts'
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'exemptions_ecart_id_fkey'
  ) THEN
    ALTER TABLE exemptions
      ADD CONSTRAINT exemptions_ecart_id_fkey
      FOREIGN KEY (ecart_id) REFERENCES ecarts(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_exemptions_ecart_id ON exemptions(ecart_id);

COMMENT ON COLUMN exemptions.ecart_id IS
  'Écart concerné : l''exemption couvre un écart que l''exploitant ne peut corriger dans les délais requis';
COMMENT ON COLUMN exemptions.contraintes IS
  'Contraintes justifiant l''exemption : financiere, topographique, environnementale, technique, reglementaire, operationnelle, autre';
