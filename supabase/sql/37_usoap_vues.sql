-- SGDA V5 — Partie 37 : USOAP CMA AGA — Vues agrégées, séries et vues
-- partagées entre le module USOAP et l'espace DG (section 54)
--
-- Ces vues ne stockent aucune donnée : elles agrègent à la volée les tables
-- sources uniques. Le module USOAP et le portail DG lisent les mêmes vues.
--
-- Idempotent : peut être rejoué sans détruire les données existantes.

-- ============================================================
-- SECTION 54.1 — SÉRIES EI (HISTORIQUE)
-- ============================================================

CREATE OR REPLACE VIEW v_usoap_ei_series AS
SELECT
  s.id,
  s.cycle_id,
  s.edition_id,
  s.mission_id,
  s.type_ei,
  s.portee,
  s.ec_code,
  s.ppq_only,
  s.portee_calcul,
  s.nb_satisfaisantes,
  s.nb_non_satisfaisantes,
  s.nb_non_applicables,
  s.nb_non_evaluees,
  s.nb_applicables,
  s.valeur,
  s.taux_couverture,
  s.formule_version,
  s.declencheur,
  s.source_evenement_id,
  s.calcule_le,
  s.calcule_par,
  s.details,
  CASE
    WHEN s.valeur IS NULL OR LAG(s.valeur) OVER (
      PARTITION BY s.cycle_id, s.edition_id, s.type_ei, s.portee,
                   COALESCE(s.ec_code, ''), s.ppq_only, s.portee_calcul
      ORDER BY s.calcule_le, s.id
    ) IS NULL THEN NULL
    ELSE round(
      s.valeur - LAG(s.valeur) OVER (
        PARTITION BY s.cycle_id, s.edition_id, s.type_ei, s.portee,
                     COALESCE(s.ec_code, ''), s.ppq_only, s.portee_calcul
        ORDER BY s.calcule_le, s.id
      ), 2)
  END AS variation_points,
  LAG(s.valeur) OVER (
    PARTITION BY s.cycle_id, s.edition_id, s.type_ei, s.portee,
                 COALESCE(s.ec_code, ''), s.ppq_only, s.portee_calcul
    ORDER BY s.calcule_le, s.id
  ) AS valeur_precedente
FROM usoap_ei_snapshots s;

-- ============================================================
-- SECTION 54.2 — SYNTHÈSE PAR ÉLÉMENT CRITIQUE (EC) ET CYCLE
-- ============================================================

CREATE OR REPLACE VIEW v_usoap_ec_synthese AS
SELECT
  c.id AS cycle_id,
  c.edition_id,
  ec.code AS ec_code,
  ec.libelle AS ec_libelle,
  ec.ordre AS ec_ordre,
  (
    SELECT count(*)
    FROM usoap_pq_versions v
    WHERE v.edition_id = c.edition_id
      AND v.ec_code = ec.code
      AND v.statut_ligne = 'active'
  ) AS nb_pq,
  (
    SELECT count(*)
    FROM usoap_pq_versions v
    WHERE v.edition_id = c.edition_id
      AND v.ec_code = ec.code
      AND v.statut_ligne = 'active'
      AND v.ppq = true
  ) AS nb_ppq,
  (
    SELECT count(*)
    FROM usoap_deficiences d
    WHERE d.cycle_id = c.id AND d.ec_code = ec.code
  ) AS nb_deficiences,
  (
    SELECT count(*)
    FROM usoap_deficiences d
    WHERE d.cycle_id = c.id AND d.ec_code = ec.code
      AND d.statut_interne = 'resolue_interne'
  ) AS nb_deficiences_resolues_internes,
  (
    SELECT count(*)
    FROM usoap_deficiences d
    WHERE d.cycle_id = c.id AND d.ec_code = ec.code
      AND d.statut_officiel = 'resolue_oaci'
  ) AS nb_deficiences_resolues_officielles,
  (
    SELECT count(*)
    FROM usoap_pac p
    WHERE p.cycle_id = c.id AND p.ec_principal = ec.code
      AND p.deleted_at IS NULL AND p.statut_mise_en_oeuvre <> 'annule'
  ) AS nb_pac,
  (
    SELECT count(*)
    FROM usoap_pac p
    WHERE p.cycle_id = c.id AND p.ec_principal = ec.code
      AND p.deleted_at IS NULL AND p.statut_mise_en_oeuvre <> 'annule'
      AND p.statut_mise_en_oeuvre = 'deficience_resolue'
  ) AS nb_pac_resolues,
  (
    SELECT count(*)
    FROM usoap_pac p
    WHERE p.cycle_id = c.id AND p.ec_principal = ec.code
      AND p.deleted_at IS NULL AND p.statut_mise_en_oeuvre <> 'annule'
      AND p.statut_soumission_oaci <> 'accepte'
  ) AS nb_pac_non_acceptes,
  (
    SELECT count(*)
    FROM usoap_pac p
    WHERE p.cycle_id = c.id AND p.ec_principal = ec.code
      AND p.deleted_at IS NULL AND p.statut_mise_en_oeuvre <> 'annule'
      AND p.echeance_cible IS NOT NULL AND p.echeance_cible < CURRENT_DATE
      AND p.statut_mise_en_oeuvre <> 'deficience_resolue'
  ) AS nb_pac_en_retard,
  (
    SELECT count(*)
    FROM usoap_alertes a
    WHERE a.cycle_id = c.id AND a.ec_code = ec.code AND a.statut = 'nouvelle'
  ) AS nb_alertes_ouvertes
FROM usoap_cycles c
CROSS JOIN usoap_ec ec
WHERE ec.actif = true;

-- ============================================================
-- SECTION 54.3 — VUE ALERTES ACTIVES ET SITUATION CYCLES
-- ============================================================

CREATE OR REPLACE VIEW v_usoap_alertes_actives AS
SELECT a.*
FROM usoap_alertes a
WHERE a.statut IN ('nouvelle', 'en_revue');

CREATE OR REPLACE VIEW v_usoap_cycles_situation AS
SELECT
  c.id,
  c.domaine_code,
  c.code,
  c.libelle,
  c.statut,
  c.date_ouverture,
  c.date_cloture,
  c.edition_id,
  e.code_edition,
  e.revision,
  e.libelle AS edition_libelle,
  (
    SELECT count(*)
    FROM usoap_missions m
      JOIN usoap_cycles mc ON mc.id = m.cycle_id
    WHERE mc.domaine_code = c.domaine_code AND m.type_mission = 'icvm'
      AND m.statut = 'realisee'
  ) AS nb_icvm_realisees,
  (
    SELECT m.date_fin
    FROM usoap_missions m
      JOIN usoap_cycles mc ON mc.id = m.cycle_id
    WHERE mc.domaine_code = c.domaine_code AND m.type_mission = 'icvm'
      AND m.statut = 'realisee'
    ORDER BY m.date_fin DESC NULLS LAST, m.date_debut DESC NULLS LAST, m.ordre_sequence DESC
    LIMIT 1
  ) AS date_derniere_icvm,
  (
    SELECT m.date_fin
    FROM usoap_missions m
      JOIN usoap_cycles mc ON mc.id = m.cycle_id
    WHERE mc.domaine_code = c.domaine_code AND m.type_mission = 'full_scope'
      AND m.statut = 'realisee'
    ORDER BY m.date_fin DESC NULLS LAST, m.date_debut DESC NULLS LAST, m.ordre_sequence DESC
    LIMIT 1
  ) AS date_dernier_full_scope,
  (
    SELECT m.code_oaci
    FROM usoap_missions m
      JOIN usoap_cycles mc ON mc.id = m.cycle_id
    WHERE mc.domaine_code = c.domaine_code AND m.type_mission = 'full_scope'
      AND m.statut = 'realisee'
    ORDER BY m.date_fin DESC NULLS LAST, m.date_debut DESC NULLS LAST, m.ordre_sequence DESC
    LIMIT 1
  ) AS reference_dernier_full_scope,
  (
    SELECT m.date_debut
    FROM usoap_missions m
    WHERE m.cycle_id = c.id
      AND m.statut = 'confirmee_oaci'
      AND m.date_debut IS NOT NULL
      AND m.date_debut >= CURRENT_DATE
    ORDER BY m.date_debut ASC
    LIMIT 1
  ) AS date_prochaine_mission_confirmee,
  (
    SELECT m.titre
    FROM usoap_missions m
    WHERE m.cycle_id = c.id
      AND m.statut = 'confirmee_oaci'
      AND m.date_debut IS NOT NULL
      AND m.date_debut >= CURRENT_DATE
    ORDER BY m.date_debut ASC
    LIMIT 1
  ) AS libelle_prochaine_mission_confirmee,
  (
    SELECT m.reference_oaci
    FROM usoap_missions m
    WHERE m.cycle_id = c.id
      AND m.statut = 'confirmee_oaci'
      AND m.date_debut IS NOT NULL
      AND m.date_debut >= CURRENT_DATE
    ORDER BY m.date_debut ASC
    LIMIT 1
  ) AS reference_prochaine_mission_confirmee,
  c.created_at,
  c.updated_at,
  (
    SELECT m.date_debut
    FROM usoap_missions m
      JOIN usoap_cycles mc ON mc.id = m.cycle_id
    WHERE mc.domaine_code = c.domaine_code AND m.type_mission = 'icvm'
      AND m.statut = 'realisee'
    ORDER BY m.date_fin DESC NULLS LAST, m.date_debut DESC NULLS LAST, m.ordre_sequence DESC
    LIMIT 1
  ) AS date_debut_derniere_icvm,
  (
    SELECT m.date_debut
    FROM usoap_missions m
      JOIN usoap_cycles mc ON mc.id = m.cycle_id
    WHERE mc.domaine_code = c.domaine_code AND m.type_mission = 'full_scope'
      AND m.statut = 'realisee'
    ORDER BY m.date_fin DESC NULLS LAST, m.date_debut DESC NULLS LAST, m.ordre_sequence DESC
    LIMIT 1
  ) AS date_debut_dernier_full_scope
FROM usoap_cycles c
LEFT JOIN usoap_editions e ON e.id = c.edition_id;

-- ============================================================
-- SECTION 54.4 — SYNTHÈSE PAC GLOBALE PAR CYCLE
-- ============================================================

CREATE OR REPLACE VIEW v_usoap_pac_synthese_cycle AS
SELECT
  p.cycle_id,
  count(*) AS total_pac,
  count(*) FILTER (WHERE p.statut_soumission_oaci = 'non_soumis') AS non_soumis,
  count(*) FILTER (WHERE p.date_soumission IS NOT NULL OR p.statut_soumission_oaci <> 'non_soumis') AS soumis,
  count(*) FILTER (WHERE p.statut_soumission_oaci = 'soumis_en_attente') AS en_attente_evaluation,
  count(*) FILTER (WHERE p.statut_soumission_oaci = 'accepte') AS acceptes,
  count(*) FILTER (WHERE p.statut_soumission_oaci = 'retourne_complement') AS retournes_complement,
  count(*) FILTER (WHERE p.statut_soumission_oaci = 'rejete') AS rejetes,
  count(*) FILTER (WHERE p.statut_mise_en_oeuvre IN ('en_cours', 'declare_realise', 'mise_en_oeuvre_demontree', 'efficacite_verifiee', 'deficience_resolue')) AS en_cours_mise_en_oeuvre,
  count(*) FILTER (WHERE p.statut_mise_en_oeuvre IN ('declare_realise', 'mise_en_oeuvre_demontree', 'efficacite_verifiee', 'deficience_resolue')) AS declares_realises,
  count(*) FILTER (WHERE p.statut_mise_en_oeuvre IN ('mise_en_oeuvre_demontree', 'efficacite_verifiee', 'deficience_resolue')) AS mise_en_oeuvre_demontree,
  count(*) FILTER (WHERE p.statut_mise_en_oeuvre IN ('efficacite_verifiee', 'deficience_resolue')) AS efficacite_verifiee,
  count(*) FILTER (WHERE p.statut_mise_en_oeuvre = 'deficience_resolue') AS deficience_resolue,
  count(*) FILTER (WHERE p.statut_mise_en_oeuvre <> 'deficience_resolue' AND p.echeance_cible IS NOT NULL AND p.echeance_cible < CURRENT_DATE) AS en_retard
FROM usoap_pac p
WHERE p.deleted_at IS NULL AND p.statut_mise_en_oeuvre <> 'annule'
GROUP BY p.cycle_id;

-- ============================================================
-- SECTION 54.5 — DERNIERS SNAPSHOTS EI PAR PORTÉE (VUE PARTAGÉE)
-- ============================================================

CREATE OR REPLACE VIEW v_usoap_ei_courant AS
SELECT DISTINCT ON (
  cycle_id, edition_id, type_ei, portee, COALESCE(ec_code, ''), ppq_only, portee_calcul
)
  *
FROM usoap_ei_snapshots
ORDER BY cycle_id, edition_id, type_ei, portee, COALESCE(ec_code, ''), ppq_only,
         portee_calcul, calcule_le DESC, id DESC;
