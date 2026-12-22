-- SGDA V5 — Partie 36 : USOAP CMA AGA — RLS, gouvernance et stockage (section 53)
--
-- Règle : admin et inspector écrivent les données opérationnelles ; dg_anacim
-- est strictement en lecture seule sur les données USOAP ; les exploitants et
-- invités n'ont aucun accès USOAP. Les tables d'historique/audit/snapshots sont
-- en lecture et insertion seule (écriture via service_role/triggers serveur).
--
-- Idempotent : peut être rejoué sans détruire les données existantes.

-- ============================================================
-- SECTION 53.1 — RLS DES TABLES USOAP
-- ============================================================

DO $$
DECLARE
  t text;
  tables_operationnelles text[] := ARRAY[
    'usoap_editions', 'usoap_ec', 'usoap_pq', 'usoap_pq_versions',
    'usoap_pq_lignage', 'usoap_referentiel_imports', 'usoap_referentiel_amendements',
    'usoap_analyses_impact_referentiel', 'usoap_analyses_impact_lignes',
    'usoap_cycles', 'usoap_missions', 'usoap_mission_pq',
    'usoap_resultats_officiels', 'usoap_deficiences', 'usoap_resultats_officiels_liens',
    'usoap_documents', 'usoap_document_versions', 'usoap_document_extractions',
    'usoap_document_chunks', 'usoap_chunk_embeddings',
    'usoap_rubriques', 'usoap_preuves', 'usoap_pq_preuves',
    'usoap_evaluations', 'usoap_structures', 'usoap_pac', 'usoap_pac_pq',
    'usoap_pac_deficiences', 'usoap_pac_structures', 'usoap_pac_actions',
    'usoap_pac_etapes', 'usoap_pac_preuves', 'usoap_pac_liens_ecarts',
    'usoap_parametres', 'usoap_alertes', 'usoap_preparations',
    'usoap_preparation_pq', 'usoap_preparation_indicateurs', 'usoap_simulations',
    'usoap_suggestions_ia', 'usoap_exports', 'usoap_jobs'
  ];
  tables_historique text[] := ARRAY[
    'usoap_evaluation_historique', 'usoap_ei_snapshots',
    'usoap_pac_evenements', 'usoap_evenements', 'usoap_audit_log'
  ];
BEGIN
  FOREACH t IN ARRAY tables_operationnelles LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);

    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_select', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR SELECT TO authenticated USING (get_user_role() IN (''admin'', ''inspector'', ''dg_anacim''))',
      t || '_select', t
    );

    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_insert', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR INSERT TO authenticated WITH CHECK (get_user_role() IN (''admin'', ''inspector''))',
      t || '_insert', t
    );

    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_update', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR UPDATE TO authenticated USING (get_user_role() IN (''admin'', ''inspector'')) WITH CHECK (get_user_role() IN (''admin'', ''inspector''))',
      t || '_update', t
    );
  END LOOP;

  FOREACH t IN ARRAY tables_historique LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);

    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_select', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR SELECT TO authenticated USING (get_user_role() IN (''admin'', ''inspector'', ''dg_anacim''))',
      t || '_select', t
    );

    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_insert', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR INSERT TO authenticated WITH CHECK (get_user_role() IN (''admin'', ''inspector''))',
      t || '_insert', t
    );
  END LOOP;
END;
$$;

-- ============================================================
-- SECTION 53.2 — STOCKAGE PRIVÉ DES PREUVES
-- ============================================================

DROP POLICY IF EXISTS "usoap_evidence_lecture" ON storage.objects;
CREATE POLICY "usoap_evidence_lecture" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'usoap-evidence'
    AND get_user_role() IN ('admin', 'inspector', 'dg_anacim')
  );

DROP POLICY IF EXISTS "usoap_evidence_insert" ON storage.objects;
CREATE POLICY "usoap_evidence_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'usoap-evidence'
    AND get_user_role() IN ('admin', 'inspector')
  );

-- Aucune politique UPDATE/DELETE : les originaux sont immuables.
-- Les corrections/versions créent un nouvel objet et une nouvelle version.
