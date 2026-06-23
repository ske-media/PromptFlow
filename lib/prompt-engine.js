/**
 * Moteur d'ingénierie de prompt + construction des requêtes API.
 *
 * Rôle :
 *  1. Fournir le prompt système qui transforme une idée brute en prompt
 *     structuré de qualité professionnelle (rôle, contexte, instructions
 *     pas-à-pas, format de sortie), modulé par le ton choisi.
 *  2. Construire la requête HTTP adaptée au provider sélectionné
 *     (OpenAI, Anthropic, ou endpoint personnalisé compatible OpenAI).
 *  3. Extraire le texte généré de la réponse JSON.
 */

/** Consignes spécifiques injectées selon le ton sélectionné par l'utilisateur. */
export const TONES = {
  analytique: {
    id: 'analytique',
    label: 'Analytique',
    guidance:
      "Adopte un ton analytique et rigoureux. Privilégie la décomposition logique, " +
      "les critères mesurables, les comparaisons structurées et la demande de raisonnement étape par étape."
  },
  creatif: {
    id: 'creatif',
    label: 'Créatif',
    guidance:
      "Adopte un ton créatif et inspirant. Encourage les angles originaux, les analogies, " +
      "l'exploration de plusieurs variantes et une formulation vivante."
  },
  direct: {
    id: 'direct',
    label: 'Direct',
    guidance:
      "Adopte un ton direct et concis. Va à l'essentiel, formule des instructions claires et actionnables, " +
      "sans remplissage."
  }
};

/**
 * Construit le prompt système d'ingénierie de prompt.
 * @param {string} toneId - clé d'un ton défini dans TONES.
 */
export function buildSystemPrompt(toneId) {
  const tone = TONES[toneId] || TONES.direct;
  return [
    "Tu es un ingénieur de prompts expert. Ta mission est de transformer une idée brute, courte ou mal formulée, " +
      "en un prompt structuré, complet et prêt à l'emploi pour un grand modèle de langage.",
    '',
    'Le prompt que tu produis DOIT contenir, de manière claire et organisée :',
    "1. RÔLE : le rôle ou la persona que le modèle doit adopter.",
    "2. CONTEXTE : le contexte utile, les hypothèses raisonnables et les contraintes.",
    "3. OBJECTIF : l'objectif précis à atteindre.",
    "4. INSTRUCTIONS : des instructions pas-à-pas, ordonnées et sans ambiguïté.",
    "5. FORMAT DE SORTIE : la structure attendue de la réponse (titres, listes, longueur, langue).",
    '',
    tone.guidance,
    '',
    "Règles strictes :",
    "- Réponds UNIQUEMENT avec le prompt final, sans préambule, sans commentaire, sans balises de code.",
    "- Conserve la langue de l'idée fournie par l'utilisateur (généralement le français).",
    "- N'invente pas de faits spécifiques ; quand une information manque, demande-la explicitement dans le prompt ou pose une hypothèse clairement signalée.",
    "- Le résultat doit être directement copiable et exploitable tel quel."
  ].join('\n');
}

/**
 * Construit la requête HTTP (url, headers, body) selon le provider.
 * @param {object} config - { provider, apiKey, model, customEndpoint }
 * @param {string} userIdea - l'idée brute saisie par l'utilisateur.
 * @param {string} toneId - ton sélectionné.
 * @returns {{url:string, headers:object, body:string, provider:string}}
 */
export function buildRequest(config, userIdea, toneId) {
  const system = buildSystemPrompt(toneId);
  const provider = config.provider || 'openai';
  const model = (config.model || '').trim();

  if (provider === 'anthropic') {
    return {
      provider,
      url: 'https://api.anthropic.com/v1/messages',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': config.apiKey,
        'anthropic-version': '2023-06-01',
        // Nécessaire pour appeler l'API Anthropic depuis une extension.
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model: model || 'claude-3-5-haiku-latest',
        max_tokens: 1500,
        temperature: 0.7,
        system,
        messages: [{ role: 'user', content: userIdea }]
      })
    };
  }

  // OpenAI et endpoints personnalisés compatibles OpenAI (OpenRouter, Ollama...).
  let base;
  if (provider === 'custom' && config.customEndpoint) {
    base = config.customEndpoint.replace(/\/+$/, '');
  } else {
    base = 'https://api.openai.com/v1';
  }
  const url = `${base}/chat/completions`;

  return {
    provider: provider === 'custom' ? 'custom' : 'openai',
    url,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`
    },
    body: JSON.stringify({
      model: model || 'gpt-4o-mini',
      temperature: 0.7,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: userIdea }
      ]
    })
  };
}

/**
 * Extrait le texte généré de la réponse JSON, selon le provider.
 * @param {string} provider
 * @param {object} json
 * @returns {string}
 */
export function parseResponse(provider, json) {
  if (!json) return '';
  if (provider === 'anthropic') {
    if (Array.isArray(json.content)) {
      return json.content
        .map((part) => (part && part.type === 'text' ? part.text : ''))
        .join('')
        .trim();
    }
    return '';
  }
  // Format OpenAI / compatible.
  const choice = json.choices && json.choices[0];
  if (choice && choice.message && typeof choice.message.content === 'string') {
    return choice.message.content.trim();
  }
  return '';
}
