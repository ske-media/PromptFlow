/**
 * Dictionnaire des plateformes IA supportées par PromptFlow.
 *
 * Chaque plateforme expose :
 *  - id        : identifiant interne stable
 *  - label     : nom affiché dans le badge
 *  - color     : couleur d'accent du badge (spécifique à la plateforme)
 *  - hostMatch : sous-chaîne testée contre le hostname de l'onglet actif
 *  - url       : lien direct utilisé quand aucun onglet supporté n'est ouvert
 *  - selectors : liste ordonnée de sélecteurs CSS prioritaires pour la zone
 *                de saisie. content.js les essaie dans l'ordre avant de
 *                basculer sur l'algorithme de secours générique.
 *
 * Les sélecteurs CSS des IA changent fréquemment : on en fournit donc
 * plusieurs par plateforme, du plus spécifique au plus générique.
 */
export const PLATFORMS = {
  chatgpt: {
    id: 'chatgpt',
    label: 'ChatGPT',
    color: '#10a37f',
    hostMatch: 'chatgpt.com',
    url: 'https://chatgpt.com/',
    selectors: [
      '#prompt-textarea',
      'div[contenteditable="true"]#prompt-textarea',
      'main form div[contenteditable="true"]',
      'textarea[data-id]',
      'form textarea'
    ]
  },
  claude: {
    id: 'claude',
    label: 'Claude',
    color: '#d97757',
    hostMatch: 'claude.ai',
    url: 'https://claude.ai/',
    selectors: [
      'div[contenteditable="true"].ProseMirror',
      'div.ProseMirror[contenteditable="true"]',
      'fieldset div[contenteditable="true"]',
      'div[contenteditable="true"]'
    ]
  },
  gemini: {
    id: 'gemini',
    label: 'Gemini',
    color: '#4285f4',
    hostMatch: 'gemini.google.com',
    url: 'https://gemini.google.com/',
    selectors: [
      'rich-textarea .ql-editor[contenteditable="true"]',
      '.ql-editor[contenteditable="true"]',
      'rich-textarea div[contenteditable="true"]',
      'div[contenteditable="true"][role="textbox"]'
    ]
  },
  mistral: {
    id: 'mistral',
    label: 'Mistral',
    color: '#ff7000',
    hostMatch: 'chat.mistral.ai',
    url: 'https://chat.mistral.ai/',
    selectors: [
      'textarea[name="message.text"]',
      'div[contenteditable="true"].ProseMirror',
      'main textarea',
      'textarea'
    ]
  }
};

/**
 * Détecte la plateforme correspondant à une URL d'onglet.
 * @param {string} url - URL complète de l'onglet actif.
 * @returns {object|null} L'objet plateforme, ou null si non supportée.
 */
export function detectPlatform(url) {
  if (!url) return null;
  let host;
  try {
    host = new URL(url).hostname;
  } catch (_) {
    return null;
  }
  return (
    Object.values(PLATFORMS).find((p) => host.includes(p.hostMatch)) || null
  );
}
