-- ============================================================
-- SGDA V5 ? Partie 03/18 : Activation RLS des tables (section 6)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- SECTION 6 — ACTIVATION RLS (tables manquantes)
-- ============================================================

ALTER TABLE conversations                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE conversation_participants     ENABLE ROW LEVEL SECURITY;
ALTER TABLE planning_equipe               ENABLE ROW LEVEL SECURITY;
ALTER TABLE surveillance_equipe           ENABLE ROW LEVEL SECURITY;
ALTER TABLE inspecteur_formations         ENABLE ROW LEVEL SECURITY;
ALTER TABLE checklist_domaines            ENABLE ROW LEVEL SECURITY;
ALTER TABLE checklist_sous_domaines       ENABLE ROW LEVEL SECURITY;
ALTER TABLE checklist_sous_sous_domaines  ENABLE ROW LEVEL SECURITY;
ALTER TABLE enquete_aerodromes            ENABLE ROW LEVEL SECURITY;
ALTER TABLE reponses_enquete              ENABLE ROW LEVEL SECURITY;
ALTER TABLE alertes_securite              ENABLE ROW LEVEL SECURITY;
ALTER TABLE alertes_proactives            ENABLE ROW LEVEL SECURITY;
ALTER TABLE scores_historique             ENABLE ROW LEVEL SECURITY;
ALTER TABLE presence_entries              ENABLE ROW LEVEL SECURITY;
ALTER TABLE change_points                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE action_outcomes               ENABLE ROW LEVEL SECURITY;
ALTER TABLE prediction_history            ENABLE ROW LEVEL SECURITY;
ALTER TABLE risk_index_feedbacks          ENABLE ROW LEVEL SECURITY;
ALTER TABLE mesures_attenuation           ENABLE ROW LEVEL SECURITY;
ALTER TABLE homologation_exemptions       ENABLE ROW LEVEL SECURITY;
ALTER TABLE certification_exemptions      ENABLE ROW LEVEL SECURITY;
ALTER TABLE kit_documents                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE regulation_analyses           ENABLE ROW LEVEL SECURITY;
ALTER TABLE formation_suggestions         ENABLE ROW LEVEL SECURITY;
ALTER TABLE historique_ecarts             ENABLE ROW LEVEL SECURITY;
ALTER TABLE evenement_ecarts              ENABLE ROW LEVEL SECURITY;
ALTER TABLE ecarts_redaction              ENABLE ROW LEVEL SECURITY;
ALTER TABLE model_performance             ENABLE ROW LEVEL SECURITY;
ALTER TABLE pac_learning_feedbacks        ENABLE ROW LEVEL SECURITY;
ALTER TABLE preuve_learning_feedbacks     ENABLE ROW LEVEL SECURITY;

-- Tables déjà activées dans le schéma original (rappel idempotent)
ALTER TABLE utilisateurs                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE aerodromes                    ENABLE ROW LEVEL SECURITY;
ALTER TABLE inspecteurs                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE competences                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE formations                    ENABLE ROW LEVEL SECURITY;
ALTER TABLE formation_participants        ENABLE ROW LEVEL SECURITY;
ALTER TABLE plannings                     ENABLE ROW LEVEL SECURITY;
ALTER TABLE surveillances                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE ecarts                        ENABLE ROW LEVEL SECURITY;
ALTER TABLE evenements_securite           ENABLE ROW LEVEL SECURITY;
ALTER TABLE checklist_items               ENABLE ROW LEVEL SECURITY;
ALTER TABLE certifications                ENABLE ROW LEVEL SECURITY;
ALTER TABLE homologations                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE exemptions                    ENABLE ROW LEVEL SECURITY;
ALTER TABLE enquetes                      ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages                      ENABLE ROW LEVEL SECURITY;
ALTER TABLE dossiers                      ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE codes_acces                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs                    ENABLE ROW LEVEL SECURITY;
ALTER TABLE registre_entries              ENABLE ROW LEVEL SECURITY;
ALTER TABLE profils_risque                ENABLE ROW LEVEL SECURITY;
ALTER TABLE signatures                    ENABLE ROW LEVEL SECURITY;
ALTER TABLE prefill_aerodrome_feedbacks   ENABLE ROW LEVEL SECURITY;
ALTER TABLE ecarts_oaci_feedbacks         ENABLE ROW LEVEL SECURITY;
ALTER TABLE suggestion_feedbacks          ENABLE ROW LEVEL SECURITY;
ALTER TABLE ml_model_weights              ENABLE ROW LEVEL SECURITY;

-- ============================================================
