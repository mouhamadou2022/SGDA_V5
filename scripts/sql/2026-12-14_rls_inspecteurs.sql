-- ═══════════════════════════════════════════════════════════════════════
-- SGDA V5 — Correctif RLS 2026-12-14
-- Rend les boucles IA utilisables par un INSPECTEUR (test terrain)
--
-- Constat mesuré avec un vrai jeton d'inspecteur :
--   • ia_decisions : SELECT = 0 ligne (admin = 463) ;
--   • ia_decisions : UPDATE = 200 mais 0 ligne modifiée (RLS) ;
--   • createDecision côté app fait un INSERT ... RETURNING : le RETURNING
--     exige le SELECT → 403, donc la décision N'EST PAS créée ;
--   • checklistFeedbackEngine fait créer + appliquer + évaluer dans la
--     foulée : sans ces droits, une signature d'inspecteur n'apprend rien.
--   • score_history : 0 ligne visible pour un inspecteur, 78 pour l'admin
--     → historique et tendances vides dans Profil de risque.
--
-- Cause : ces policies filtrent sur des rôles en FRANÇAIS
-- ('inspecteur', 'operateur') alors que la colonne utilisateurs.role
-- contient les valeurs réelles en ANGLAIS ('inspector', 'focal_operator').
-- Elles ne matchent donc jamais.
--
-- À exécuter dans Supabase → SQL Editor. Idempotent (DROP IF EXISTS).
-- ═══════════════════════════════════════════════════════════════════════

-- 1) HISTORIQUE DES SCORES — lecture par les inspecteurs
DROP POLICY IF EXISTS "score_history_select" ON public.score_history;
CREATE POLICY "score_history_select" ON public.score_history
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','super_admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()
    )
  );

-- 2) DÉCISIONS IA — lecture et suivi par les inspecteurs
--    (les inspecteurs sont nationaux : pas de filtre par aérodrome)
DROP POLICY IF EXISTS ia_decisions_select_all ON public.ia_decisions;
CREATE POLICY ia_decisions_select_all ON public.ia_decisions
  FOR SELECT USING (
    get_user_role() IN ('admin','super_admin','inspector')
    OR (
      get_user_role() = 'focal_operator'
      AND aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS ia_decisions_update_owner ON public.ia_decisions;
CREATE POLICY ia_decisions_update_owner ON public.ia_decisions
  FOR UPDATE
  USING (
    get_user_role() IN ('admin','super_admin','inspector')
    OR (
      get_user_role() = 'focal_operator'
      AND aerodrome_id = get_user_aerodrome_id()
    )
  )
  WITH CHECK (
    get_user_role() IN ('admin','super_admin','inspector')
    OR (
      get_user_role() = 'focal_operator'
      AND aerodrome_id = get_user_aerodrome_id()
    )
  );

-- 3) VÉRIFICATION (facultatif) : liste des policies en place
-- SELECT tablename, policyname, cmd, qual
-- FROM pg_policies
-- WHERE tablename IN ('ia_decisions','score_history')
-- ORDER BY tablename, policyname;
