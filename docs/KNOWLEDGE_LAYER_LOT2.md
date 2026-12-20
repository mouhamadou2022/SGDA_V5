# Lot 2 — Knowledge Layer / RAG hybride

> Objectif : passer d'un RAG lexical simple à une couche de connaissances
> souveraine et traçable — découpage normalisé, recherche hybride locale,
> embeddings locaux optionnels, citations enrichies et historique de versions.

## 1. Composants

| Module | Rôle |
|---|---|
| `lib/ia/knowledge/chunking.ts` | Chunks normalisés avec page, section, paragraphe, offsets et identifiant stable |
| `lib/ia/knowledge/scoring.ts` | BM25, trigrammes locaux, boosts exacts, similarité Jaccard |
| `lib/ia/knowledge/embeddings.ts` | Embeddings Ollama locaux (optionnels) + similarité cosinus |
| `lib/ia/knowledge/rechercheHybride.ts` | Recherche serveur hybride + cache `ia_rag_embeddings` |
| `lib/ia/knowledge/versions.ts` | Empreinte et snapshot de version documentaire |
| `lib/ia/knowledge/hash.ts` | Empreintes déterministes légères |
| `lib/ia/rag/reglementaireRag.ts` | API RAG rétro-compatible branchée sur le moteur hybride local |

## 2. Découpage documentaire

Le chunker (`construireChunksDocument`) produit des chunks citables :

- **extraits manuels** du Kit (prioritaires, `source = extrait`) ;
- **contenu complet** découpé par lignes/paragraphes (1100 caractères max,
  `source = contenu`), avec détection :
  - sauts de page `\f` et marqueurs `Page N` → `page` ;
  - titres `CHAPITRE / SECTION / PARTIE / TITRE / ANNEXE / ARTICLE` → `section` ;
  - numérotation `3.1.2` ou `§ 3.1.2` → `paragraphe` ;
  - offsets début/fin dans le texte normalisé ;
- **résumé** en dernier recours (`source = resume`).

Les chunks sont mis en cache (LRU borné) par empreinte de document pour éviter
de retokeniser tout le Kit à chaque requête.

## 3. Recherche hybride

1. **BM25** sur les tokens (IDF calculée sur les chunks candidats, normalisation
   par la longueur) au lieu d'une simple proportion de tokens trouvés.
2. **Similarité sémantique locale par trigrammes** de caractères : tolère les
   variantes morphologiques et petites fautes sans appel réseau.
3. **Boosts exacts** : phrase exacte, références réglementaires (`RAS 14`,
   `§3.1.2`, `Annexe 14`), nombres présents dans la requête.
4. **Embeddings locaux Ollama** (optionnels, serveur) :
   - embedding de la requête + cosinus sur les meilleurs candidats ;
   - cache persistant dans `ia_rag_embeddings` ;
   - calcul à la volée borné (12 chunks max par recherche à froid), puis
     persistance best-effort ; fallback silencieux si Ollama/modèle absent.
5. **Sélection diversifiée** : déduplication par référence/contenu et filtre
   Jaccard (> 0,85) pour éviter les quasi-doublons, budget `maxChunks`/`maxChars`.

Le formatage cite désormais la localisation : section, §, page.

### Configuration embeddings

| Variable | Défaut | Effet |
|---|---|---|
| `RAG_EMBEDDINGS_ENABLED` | `true` | `false` coupe complètement les embeddings (moteur local seul) |
| `RAG_EMBEDDINGS_MODEL` | `nomic-embed-text` | Modèle Ollama d'embeddings |
| `RAG_EMBEDDINGS_TIMEOUT_MS` | `3000` | Timeout d'un appel d'embedding |
| `RAG_EMBEDDINGS_BATCH` | `8` | Taille des lots de réindexation |
| `OLLAMA_URL` / `AERORISQ_API_URL` | `http://localhost:11434` | Serveur Ollama local |

Installation du modèle recommandé : `ollama pull nomic-embed-text`.
Aucun embedding cloud n'est utilisé.

## 4. Routes API

- `POST /api/ia/rag/rechercher` (authentifié) : recherche hybride.
  Corps : `{ requete, domaines?, type_entite?, maxChunks?, maxChars?, utiliserEmbeddings? }`.
  Retour : `{ extraits, contexte, moteur: 'hybride-embeddings' | 'hybride-local', stats }`.
- `POST /api/ia/rag/reindex` (admin) : indexe tous les chunks du Kit, calcule les
  embeddings locaux par lots, les persiste dans `ia_rag_embeddings` et enregistre
  les snapshots de version. À lancer après installation du modèle ou modification
  massive du Kit.
- `POST /api/ia/rediger-ecart` utilise désormais le RAG hybride serveur (avec
  repli local automatique) pour le contexte réglementaire des écarts.

## 5. Historique de versions documentaire

- Table `kit_document_versions` (section 35, partie `supabase/sql/18_ai_gateway_et_knowledge.sql`) :
  une ligne par état significatif du document (version, contenu, extraits,
  statut…), dédupliquée par `(document_id, empreinte)`.
- Snapshot : métadonnées + extraits + hash/taille du contenu (pas le texte
  intégral pour éviter la duplication massive).
- Alimenté automatiquement par `createKitDocument` / `updateKitDocument`
  (`lib/datastore/kitDocuments.ts`), best-effort si la table n'est pas encore
  créée, et par `/api/ia/rag/reindex`.
- Consultation réservée à `admin`, `inspector`, `dg_anacim` via RLS.

## 6. SQL à exécuter

La définition est intégrée à la **section 35** de la partie idempotente
`supabase/sql/18_ai_gateway_et_knowledge.sql` (tables `ia_rag_embeddings`,
`kit_document_versions`, index et policies RLS). Exécuter les parties
`01` → `18` dans l’ordre dans le SQL Editor Supabase, ou uniquement la partie
18 si les précédentes sont déjà appliquées (voir `supabase/sql/README.md`).

## 7. Tests

`lib/__tests__/knowledgeLayer.test.ts` couvre :
- chunking page/section/paragraphe/offsets et cache ;
- BM25, trigrammes, boosts, Jaccard ;
- embeddings locaux (config, batch, repli indisponibilité, cosinus) ;
- empreinte/snapshot de version ;
- recherche hybride locale et avec embeddings, budget de contexte.

Les tests historiques du RAG (`reglementaireRag.test.ts`) restent verts :
l'API synchrone et le format de citation sont rétro-compatibles.

## 8. Limites connues / suites

- Les embeddings sont stockés en `jsonb` (pas de pgvector) : suffisant pour
  quelques centaines/milliers de chunks, à migrer vers pgvector si le corpus
  grossit fortement.
- L'indexation embeddings à froid est progressive (12 chunks/recherche) ;
  `/api/ia/rag/reindex` permet de tout précalculer.
- Les snapshots de version ne conservent pas le texte intégral historique
  (métadonnées + extraits + hash) ; une restauration complète nécessiterait un
  stockage objet versionné.
