# Lot 1 — AI Gateway souverain (Phase 2)

> Objectif : un point d'entrée unique pour tous les appels LLM, avec routage par
> tâche, local-first par défaut, politique de confidentialité, kill switches et
> journal de traçabilité — sans casser les workflows verrouillés.

## 1. Architecture

```
Routes API IA (/api/ia/*, /api/ai/*, /api/aerorisq/*)
        │
        ▼
lib/ia/gateway/index.ts  ── executerTacheIA(tache, requete, contexte)
        │                        │
        │                        ├─ politique.ts : catalogue + confidentialité + kill switches
        │                        ├─ journal.ts   : ia_gateway_logs + logs serveur
        │                        ▼
        │               lib/ia/providers.ts : callWithFallback(requete, options)
        │                        │
        │                        ├─ ollama / aerorisq local (prioritaires)
        │                        └─ providers cloud explicitement activés (IA_ENABLE_*)
        ▼
Réponse + métadonnées (tache, confidentialite, local, dureeMs)
```

- Les routes n'appellent plus `callWithFallback` directement : elles passent par
  `executerTacheIA`.
- `aiClient` transmet `tache` et `agentId` à `/api/ia/analyze` pour le routage,
  la traçabilité et le kill switch par agent.

## 2. Catalogue des tâches et confidentialité

| Tâche | Confidentialité | Cloud par défaut |
|---|---|---|
| `assistant_public`, `supervision_publique`, `quiz_public` | public | autorisé (si provider activé) |
| `chat_interne`, `redaction_ecart`, `analyse_risque`, `analyse_evenement`, `synthese_risque`, `recommandations`, `bowtie`, `plan_actions`, `rapport_surveillance`, `certification`, `checklist`, `registre`, `generation_contenu`, `analyse_generique` | interne | autorisé (si provider activé) |
| `copilote_document`, `transcription_audio` | confidentiel | **bloqué par défaut** (local uniquement) |

Règles :
- **Local-first par défaut** : Ollama / AERORISQ local sont essayés avant le
  cloud. `SGDA_LOCAL_FIRST=false` rétablit un ordre cloud-first.
- **Cloud optionnel et explicitement autorisé** : un provider cloud n'est tenté
  que si `IA_ENABLE_<PROVIDER>=true` (ou valeur par défaut du provider) ET si la
  politique de la tâche l'autorise.
- **Confidentiel** : le cloud est bloqué sans autorisation explicite. Pour
  l'autoriser : `IA_GATEWAY_ALLOW_CONFIDENTIEL_CLOUD=true`, ou tâche par tâche
  `IA_GATEWAY_CLOUD_TASKS=copilote_document,transcription_audio`.
- **Local-only global ou par tâche** : `IA_GATEWAY_LOCAL_ONLY=true` ou
  `IA_GATEWAY_LOCAL_ONLY_TASKS=redaction_ecart,checklist`.
- **Liste blanche de providers** : `IA_GATEWAY_PROVIDERS=ollama,aerorisq` ou par
  tâche `IA_GATEWAY_PROVIDERS_<TACHE>` (ex. `IA_GATEWAY_PROVIDERS_REDACTION_ECART`).
- **Override de sensibilité** : `IA_GATEWAY_CONFIDENTIALITE_<TACHE>` =
  `public|interne|confidentiel`.

## 3. Gouvernance — désactiver l'IA / un agent

- Coupe totale : `SGDA_IA_DISABLED=true` (ou `IA_GATEWAY_DISABLED=true`).
- Couper des tâches : `IA_GATEWAY_DISABLED_TASKS=chat_interne,checklist`.
- Couper des agents : `IA_GATEWAY_DISABLED_AGENTS=risk,ecart,copilote`.
- Désactiver Ollama local : `IA_ENABLE_OLLAMA=false`.
- En cas de refus, le gateway renvoie `IA_DESACTIVEE` / `IA_CONFIDENTIALITE` ;
  `aiClient` ne relance pas les paliers de retry et les modules retombent sur
  leurs logiques déterministes (aucune décision réglementaire automatique).

## 4. Traçabilité

Chaque appel produit :
- une ligne console `[AI-GATEWAY] {...}` ;
- une ligne best-effort dans `ia_gateway_logs` (service_role) avec : tâche,
  agent, utilisateur/rôle, aérodrome, provider, modèle, mode `local|cloud`,
  confidentialité, statut, durée, tokens, empreinte SHA-256 de la requête,
  code/message d'erreur, métadonnées de politique.

**Aucun contenu de prompt ni de document n'est journalisé.** L'empreinte permet
de corréler des appels sans exposer les données.

Consultation : `GET /api/ia/gateway/logs?limit=100&tache=...&statut=succes|echec`
(réservé à `admin` / `dg_anacim`).

### À appliquer sur la base existante

La définition est dans la partie **`supabase/sql/18_ai_gateway_et_knowledge.sql`**
(section 34, idempotente). Dans le SQL Editor Supabase, exécuter les parties
`01` → `18` dans l’ordre, ou seulement la partie 18 si le reste est déjà en
place (voir `supabase/sql/README.md`). Pour référence, le bloc équivalent est :

```sql
CREATE TABLE IF NOT EXISTS ia_gateway_logs (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at        timestamptz NOT NULL DEFAULT now(),
  tache             text NOT NULL,
  agent_id          text,
  user_id           uuid,
  user_role         text,
  aerodrome_id      uuid,
  fournisseur       text,
  modele            text,
  mode              text CHECK (mode IN ('local', 'cloud')),
  confidentialite   text NOT NULL DEFAULT 'interne'
                    CHECK (confidentialite IN ('public', 'interne', 'confidentiel')),
  statut            text NOT NULL CHECK (statut IN ('succes', 'echec')),
  duree_ms          integer,
  tokens_prompt     integer,
  tokens_completion integer,
  tokens_total      integer,
  empreinte_requete text,
  code_erreur       text,
  message_erreur    text,
  metadata          jsonb
);
CREATE INDEX IF NOT EXISTS idx_ia_gateway_logs_created ON ia_gateway_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ia_gateway_logs_tache ON ia_gateway_logs (tache, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ia_gateway_logs_statut ON ia_gateway_logs (statut, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ia_gateway_logs_user ON ia_gateway_logs (user_id, created_at DESC);

ALTER TABLE ia_gateway_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ia_gateway_logs_lecture_admin" ON ia_gateway_logs;
CREATE POLICY "ia_gateway_logs_lecture_admin" ON ia_gateway_logs
  FOR SELECT TO authenticated
  USING (get_user_role() IN ('admin', 'dg_anacim'));
```

Tant que la table n'existe pas, le gateway continue de fonctionner et journalise
dans la console (avertissement unique).

## 5. Tests

`lib/__tests__/aiGateway.test.ts` couvre :
- catalogue et métadonnées des tâches ;
- local-first par défaut + override ;
- cloud autorisé/interdit selon confidentialité et overrides ;
- kill switches global / tâche / agent ;
- filtrage des providers (local-only, liste blanche) ;
- exécution gateway : options transmises, refus `IA_DESACTIVEE` et
  `IA_CONFIDENTIALITE`, journalisation sans contenu de prompt, empreinte stable.

## 6. Limites connues / suites

- La lecture de documents par vision (`/api/ia/lire-document`) utilise déjà un
  modèle Ollama local uniquement (pas de fuite cloud) mais n'est pas encore
  journalisée dans `ia_gateway_logs`.
- Les logs sont best-effort : une panne Supabase ne bloque jamais l'appel IA.
- La politique est configurable par variables d'environnement ; une UI
  d'administration des agents/tâches pourra s'appuyer sur ce même catalogue.
