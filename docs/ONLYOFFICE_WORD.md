# Édition Word avancée avec ONLYOFFICE Docs

SGDA V5 conserve son éditeur structuré AERORISQ (TipTap) et ajoute un **mode
finalisation Word** : le rapport est généré au format DOCX par le moteur unique
ANACIM, puis ouvert dans **ONLYOFFICE Docs** pour une édition libre comme dans
Word (mise en forme complète, suivi des modifications, commentaires, tableaux,
images, en-têtes/pieds de page…).

## Principe

1. L'inspecteur clique sur **Éditeur Word** dans la barre du rapport.
2. Le navigateur génère le DOCX courant (même moteur que l'export Word) et l'envoie
   à `POST /api/rapports/onlyoffice`.
3. Le serveur :
   - vérifie l'authentification, le rôle et le droit d'édition de la surveillance ;
   - refuse tout rapport signé ;
   - stocke le DOCX dans le bucket privé Supabase **`rapport-documents`** ;
   - enregistre une version dans la table **`rapport_documents_word`** (source
     `aerorisq`, statut `brouillon`) ;
   - renvoie une configuration `DocsAPI.DocEditor` signée en **JWT HS256**.
4. ONLYOFFICE télécharge le DOCX via `GET /api/rapports/onlyoffice/fichier` (jeton signé).
5. À chaque sauvegarde ONLYOFFICE (`status: 2` ou `6`), le callback
   `POST /api/rapports/onlyoffice/callback` :
   - vérifie le **JWT du Document Server** et le jeton de session signé ;
   - télécharge le DOCX édité ;
   - calcule son **SHA-256** (idempotence + intégrité) ;
   - crée une **nouvelle version** `source = onlyoffice` (jamais d'écrasement,
     jamais de modification d'un rapport signé).
6. L'historique du rapport affiche les versions Word (auteur, date, taille, SHA-256)
   avec téléchargement via `GET /api/rapports/onlyoffice/telecharger`.

Le modèle structuré (`rapport_sections`, versions AERORISQ, annexes générées)
reste conservé : l'édition ONLYOFFICE est une couche de finalisation, pas un
remplacement du socle documentaire.

## Déploiement du Document Server

ONLYOFFICE ne s'héberge pas sur Vercel : il faut un serveur Docker/VM interne
ANACIM joignable par les navigateurs des inspecteurs **et** par l'application.

```bash
# Démarrage (port HTTP interne 8082 ; mettre un reverse proxy HTTPS devant en prod)
ONLYOFFICE_JWT_SECRET="secret-tres-long-et-unique" \
  docker compose -f docker-compose.onlyoffice.yml up -d
```

Fichier fourni : `docker-compose.onlyoffice.yml` (volumes persistants, JWT
activé, `ALLOW_PRIVATE_IP_ADDRESS=true` pour les URL internes).

Variables d'environnement de l'application :

| Variable | Rôle | Exemple |
|---|---|---|
| `ONLYOFFICE_DOCUMENT_SERVER_URL` | URL vue par le **navigateur** | `https://onlyoffice.anacim.sn` |
| `ONLYOFFICE_JWT_SECRET` | Secret partagé avec le Document Server | même valeur que `JWT_SECRET` Docker |
| `ONLYOFFICE_APP_URL` | URL de l'application vue par le **Document Server** | `https://sgda.anacim.sn` |
| `ONLYOFFICE_INTERNAL_URL` | Optionnel : URL interne pour télécharger les fichiers callback | `http://onlyoffice-documentserver` |
| `ONLYOFFICE_HTTP_PORT` | Optionnel (compose) : port HTTP publié | `8082` |

### Développement local

- Application Next : `http://localhost:3000`
- Document Server (Docker) : `http://localhost:8082`
- `ONLYOFFICE_DOCUMENT_SERVER_URL=http://localhost:8082`
- `ONLYOFFICE_APP_URL=http://host.docker.internal:3000` (Docker Desktop Windows/macOS)
  ou l'IP LAN de la machine (Linux/Windows) pour que le conteneur puisse appeler
  le callback et télécharger le DOCX.

### Schéma SQL

Le lot `supabase/sql/04_evolutions_metier.sql` contient la table
`rapport_documents_word`, son index, sa RLS en lecture seule (`admin`,
`inspector`, `dg_anacim`) et le bucket privé `rapport-documents`.
Exécuter ce lot dans Supabase SQL Editor (ou `npm run sql:build` pour vérifier
la structure des 8 lots).

## Sécurité et immuabilité

- Le secret JWT reste **exclusivement côté serveur**.
- Le callback exige deux preuves indépendantes : JWT ONLYOFFICE + jeton de
  session signé (émis à l'ouverture de l'édition).
- Le corps JSON brut d'un callback n'est jamais accepté sans JWT valide.
- Un rapport dont le statut est `rapport_signe`, `lettre_signee`, `transmise` ou
  `archivee` ne peut être ni ouvert à l'édition avancée ni écrasé par un callback.
- Le bucket `rapport-documents` est privé ; le navigateur ne télécharge que via
  l'API authentifiée `/api/rapports/onlyoffice/telecharger`.
- Chaque version Word possède sa taille et son empreinte SHA-256 ; le callback est
  idempotent si le contenu n'a pas changé.

## Dépannage

| Symptôme | Cause probable |
|---|---|
| « ONLYOFFICE non configuré » | `ONLYOFFICE_DOCUMENT_SERVER_URL` ou `ONLYOFFICE_JWT_SECRET` absent |
| « Le document security token is not correctly formed » | secret différent entre `.env.local` et `JWT_SECRET` du conteneur |
| « Download failed » dans l'éditeur | le Document Server ne joint pas `ONLYOFFICE_APP_URL` (réseau/Docker) |
| Callback ne crée pas de version | `ONLYOFFICE_APP_URL` n'est pas joignable par le Document Server, ou table SQL 04 non exécutée |
| Erreur CORS/script | l'URL `ONLYOFFICE_DOCUMENT_SERVER_URL` n'est pas accessible depuis le navigateur |
