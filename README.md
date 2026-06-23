# PromptFlow

Extension Chrome (Manifest V3) qui transforme une idée brute en prompt professionnel structuré et l'injecte directement dans la zone de saisie de **ChatGPT**, **Claude**, **Gemini** ou **Mistral**.

## Fonctionnalités

- **Détection automatique** de la plateforme IA active (badge coloré dans le header).
- **Optimisation de prompt** via un LLM : transforme une idée courte en prompt structuré (rôle, contexte, objectif, instructions pas-à-pas, format de sortie).
- **Sélecteur de ton** : Analytique, Créatif ou Direct.
- **Injection robuste** dans les éditeurs riches (Lexical, ProseMirror, Quill, Slate) qui ignorent une simple modification de `.value`.
- **Anti-perte de saisie** : sauvegarde automatique du brouillon (idée + résultat + ton) dans `chrome.storage.local`, restauré à la réouverture du popup.
- **Historique local** des 10 dernières générations réutilisables.
- **Multi-fournisseurs** : OpenAI, Anthropic, ou endpoint personnalisé compatible OpenAI (OpenRouter, Ollama local).
- **Dark / Light** automatique, zéro dépendance externe (Vanilla JS + CSS pur).

## Installation (mode développeur)

1. Ouvrez `chrome://extensions` dans Chrome.
2. Activez le **Mode développeur** (en haut à droite).
3. Cliquez sur **Charger l'extension non empaquetée**.
4. Sélectionnez le dossier racine de ce projet (celui contenant `manifest.json`).
5. L'icône PromptFlow apparaît dans la barre d'outils.

## Configuration

1. Ouvrez le popup, puis l'onglet **Configuration** (icône engrenage).
2. Choisissez votre **fournisseur** :
   - **OpenAI** — clé `sk-…`, modèle par défaut `gpt-4o-mini` (rapide) ou `gpt-4o` (complexe).
   - **Anthropic** — clé API, modèle ex. `claude-3-5-haiku-latest` ou `claude-3-5-sonnet-latest`.
   - **Endpoint personnalisé** — pour OpenRouter (`https://openrouter.ai/api/v1`) ou Ollama local (`http://localhost:11434/v1`). Format compatible OpenAI.
3. Saisissez votre **clé API** et le **modèle**, puis **Enregistrer**.

> La clé API est stockée localement dans `chrome.storage.local` et n'est utilisée que pour les appels au fournisseur choisi (effectués depuis le service worker de l'extension).

## Utilisation

1. Ouvrez ChatGPT, Claude, Gemini ou Mistral.
2. Cliquez sur l'icône PromptFlow.
3. Saisissez votre idée brute, choisissez un ton, puis **Optimiser & Injecter**.
4. Relisez / modifiez le prompt généré dans la zone de prévisualisation, puis **Injecter** (ou **Copier**).

## Plateformes supportées

| Plateforme | Hôte | Éditeur |
|------------|------|---------|
| ChatGPT | `chatgpt.com` | Lexical |
| Claude | `claude.ai` | ProseMirror |
| Gemini | `gemini.google.com` | Quill |
| Mistral | `chat.mistral.ai` | ProseMirror / textarea |

## Architecture

```
manifest.json        Manifest V3 (permissions minimales)
popup.html / .css    Interface (Optimiser / Historique / Configuration)
popup.js             Logique UI, états, persistance, gestion des erreurs
background.js        Service worker : appels LLM + injection résiliente
content.js           Moteur d'injection dans la page (sans dépendance)
lib/platforms.js     Détection plateforme + sélecteurs prioritaires
lib/storage.js       Wrappers chrome.storage.local
lib/prompt-engine.js Prompt système + construction des requêtes API
icons/               Icônes 16 / 48 / 128 px
```

## Gestion des erreurs

- **Aucune plateforme ouverte** : message avec liens directs vers les 4 sites.
- **Hors ligne** : détection de la déconnexion, message réseau clair.
- **Clé API invalide (401/403)** : bandeau rouge + accès direct à la configuration.
- **Quota dépassé (429)** : message dédié.
- **Content script absent** (onglet rechargé) : proposition de rafraîchir la page.

## Confidentialité

Aucune donnée n'est envoyée ailleurs que vers le fournisseur LLM que vous configurez. Brouillons, historique et configuration restent en local dans le navigateur.
