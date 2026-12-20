# Lot 3 — AERORISQ AI Orchestrator

> Objectif : doter AERORISQ d'un coordinateur de tâches IA qui route une demande
> vers les **agents existants**, les **modèles existants**, le **Knowledge Layer**
> et l'**AI Gateway**, sans recréer ni dupliquer aucun modèle ni aucun agent.

## 1. Principe : extension de l'existant

Le dépôt contenait déjà :

- `lib/ia/orchestrateur/` : diagnostic multi-agents déterministe (5 votes) ;
- `lib/ia/engines/modelOrchestrator.ts` : sélection parmi 11 modèles existants ;
- `lib/ia/registry/agentRegistry.ts` : registre des 9 agents IA ;
- `lib/ia/decisionEngine.ts` + `orchestrateurConfiance.ts` : décisions et autonomie ;
- `lib/ia/gateway/` (Lot 1) : routage/confidentialité/journalisation LLM ;
- `lib/ia/knowledge/` (Lot 2) : RAG hybride et embeddings locaux.

Le Lot 3 **étend** ces briques :

- extraction du catalogue pur des agents dans `lib/ia/registry/agentCatalogue.ts`
  (source unique, partagée client/serveur ; `agentRegistry.ts` ré-exporte et
  ajoute seulement les singletons d'exécution) ;
- ajout de `planificateur.ts` (routage d'intention → agent/tâche existants) ;
- ajout de `orchestrateurTaches.ts` (exécution RAG → AI Gateway) ;
- enrichissement du diagnostic existant avec `selectionModele` issue de
  `modelOrchestrator` (réutilisation directe, aucune liste de modèles dupliquée) ;
- nouvelle route `POST /api/ia/orchestrator/run`.

## 2. Planification (`planificateur.ts`)

Fonction pure `planifierOrchestrationIA(demande)` :

1. **Classification d'intention** déterministe : `risque`, `ecart`,
   `surveillance`, `planning`, `certification`, `checklist`, `registre`,
   `evenement`, `formation`, `document`, `general` (ou intention explicite).
2. **Routage vers un agent existant** de `AGENT_REGISTRY` (ex. `ecart` →
   agent `ecart`, `risque` → agent `risk`) + agents associés existants.
3. **Tâche AI Gateway existante** (`redaction_ecart`, `analyse_risque`,
   `rapport_surveillance`, `certification`, `checklist`, `registre`,
   `analyse_evenement`, `chat_interne`, `analyse_generique`).
4. **Knowledge Layer** activé si la tâche l'exige (écart, certification,
   registre, document) et désactivable via `utiliserRag: false`.
5. **Sélection du modèle** : si un profil de risque est fourni, appelle
   `modelOrchestrator.selectModel(...)` (les 11 modèles déjà définis) et
   expose `modeleAnalyse`.
6. **Gouvernance** : `validationHumaineRequise: true` toujours ; le plan
   contient une étape de validation humaine explicite.

Aucun tableau de modèles ni de fournisseurs n'est redéfini dans ce module.

## 3. Exécution (`orchestrateurTaches.ts`)

`executerOrchestrationIA(demande, contexte)` :

1. construit le plan ;
2. si RAG requis : charge le Kit Inspecteur (service role) et interroge
   `rechercherConnaissancesHybrides` (BM25 + trigrammes + embeddings locaux) ;
3. compose un prompt système rappelant l'agent existant, le modèle recommandé,
   les règles anti-fabrication et l'interdiction de décider à la place de
   l'humain ;
4. appelle `executerTacheIA(plan.tacheGateway, ..., { agentId: plan.agentPrincipal.id })`
   — donc local-first, confidentialité, kill switches et journalisation
   `ia_gateway_logs` s'appliquent automatiquement ;
5. retourne `{ plan, reponse, sources, fournisseur, modele, mode, tokens,
   validationHumaineRequise: true, avertissements }`.

En cas de panne RAG ou d'absence de table, un avertissement est ajouté et la
réponse est produite avec la règle anti-fabrication stricte.

## 4. API

`POST /api/ia/orchestrator/run` (authentifié, `maxDuration = 300`)

Corps :
```json
{
  "requete": "Rédige un écart sur le balisage de GOBD",
  "intention": "ecart",
  "aerodromeId": "…",
  "aerodromeNom": "GOBD",
  "domaines": ["ELEC"],
  "profil": { "...": "ProfilRisque optionnel" },
  "utiliserRag": true,
  "maxTokens": 1500,
  "historique": [{ "role": "user", "content": "…" }]
}
```

Retour : `ResultatOrchestrationIA` (plan détaillé, sources citées, réponse,
métadonnées fournisseur/modèle/mode, avertissements, validation humaine).

Erreurs : `400` requête/intention invalide ; `503` refus de politique IA
(`IA_DESACTIVEE`, `IA_CONFIDENTIALITE`) ou indisponibilité des providers.

## 5. Diagnostic existant enrichi

`lancerDiagnosticOrchestrateur` conserve ses 5 votes et son journal, et ajoute
`selectionModele` (résultat de `modelOrchestrator.selectModel`) ainsi que
`modelOrchestrator → <modèle>` dans `modelesAppeles`. L'UI de préparation
(`OrchestrateurDiagnosticPrepa`) affiche le modèle recommandé.

## 6. Tests

`lib/__tests__/orchestrateurTaches.test.ts` couvre :
- classification d'intention ;
- planification (agent existant, tâche gateway, RAG, validation humaine) ;
- réutilisation stricte de `modelOrchestrator` (aucun nouveau modèle) ;
- exécution avec/sans RAG, propagation d'erreur gateway ;
- conservation des 5 votes du diagnostic et exposition de `selectionModele`.

Les tests existants `orchestrateur.test.ts` et `agentRegistry.test.ts` restent
verts.

## 7. Limites / suites

- Le coordinateur de tâches est exposé via API ; il n'est pas encore branché
  comme unique point d'entrée de l'UI Copilote (le Copilote et le pilote
  existants restent inchangés pour ne pas casser les workflows verrouillés).
- Les agents associés sont mentionnés dans le plan et le prompt ; leur
  exécution parallèle outillée pourra être ajoutée dans un lot ultérieur en
  réutilisant leurs méthodes existantes.
- Le plan ne déclenche aucune écriture : toute action reste soumise à
  confirmation humaine dans les modules métier.
