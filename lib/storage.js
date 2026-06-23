/**
 * Couche d'accès à chrome.storage.local pour PromptFlow.
 *
 * Trois domaines de données distincts :
 *  - draft   : brouillon courant du formulaire (anti-perte de saisie)
 *  - history : 10 dernières générations réussies
 *  - config  : préférences utilisateur (provider, clé API, modèle, endpoint)
 *
 * Toutes les fonctions sont promisifiées et tolérantes aux erreurs.
 */

const KEYS = {
  DRAFT: 'pf_draft',
  HISTORY: 'pf_history',
  CONFIG: 'pf_config'
};

const HISTORY_LIMIT = 10;

const DEFAULT_CONFIG = {
  provider: 'openai', // 'openai' | 'anthropic' | 'custom'
  apiKey: '',
  model: 'gpt-4o-mini',
  customEndpoint: '' // ex: https://openrouter.ai/api/v1 ou http://localhost:11434/v1
};

const DEFAULT_DRAFT = {
  idea: '',
  output: '',
  tone: 'direct'
};

/** Lecture générique d'une clé. */
function get(key) {
  return new Promise((resolve) => {
    chrome.storage.local.get(key, (res) => resolve(res ? res[key] : undefined));
  });
}

/** Écriture générique d'une clé. */
function set(key, value) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [key]: value }, () => resolve());
  });
}

/* ----------------------------- Brouillon ------------------------------ */

export async function getDraft() {
  const draft = await get(KEYS.DRAFT);
  return { ...DEFAULT_DRAFT, ...(draft || {}) };
}

export async function setDraft(partial) {
  const current = await getDraft();
  const next = { ...current, ...partial };
  await set(KEYS.DRAFT, next);
  return next;
}

export async function clearDraft() {
  return new Promise((resolve) => {
    chrome.storage.local.remove(KEYS.DRAFT, () => resolve());
  });
}

/* ----------------------------- Historique ----------------------------- */

export async function getHistory() {
  const history = await get(KEYS.HISTORY);
  return Array.isArray(history) ? history : [];
}

/**
 * Ajoute une entrée en tête d'historique, déduplique sur le texte généré
 * et tronque à HISTORY_LIMIT entrées.
 * @param {{idea:string, output:string, tone:string, platform:string}} entry
 */
export async function pushHistory(entry) {
  const history = await getHistory();
  const record = {
    id: Date.now(),
    createdAt: new Date().toISOString(),
    idea: entry.idea || '',
    output: entry.output || '',
    tone: entry.tone || 'direct',
    platform: entry.platform || ''
  };
  const deduped = history.filter((h) => h.output !== record.output);
  const next = [record, ...deduped].slice(0, HISTORY_LIMIT);
  await set(KEYS.HISTORY, next);
  return next;
}

export async function clearHistory() {
  await set(KEYS.HISTORY, []);
  return [];
}

/* ----------------------------- Configuration -------------------------- */

export async function getConfig() {
  const config = await get(KEYS.CONFIG);
  return { ...DEFAULT_CONFIG, ...(config || {}) };
}

export async function setConfig(partial) {
  const current = await getConfig();
  const next = { ...current, ...partial };
  await set(KEYS.CONFIG, next);
  return next;
}

export { DEFAULT_CONFIG, DEFAULT_DRAFT, HISTORY_LIMIT };
