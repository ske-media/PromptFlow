/**
 * Service worker de PromptFlow (Manifest V3).
 *
 * Centralise deux responsabilités :
 *  1. optimizePrompt : appel au LLM (fetch côté worker pour éviter les soucis
 *     CORS et garder la clé API hors du contexte de la page).
 *  2. injectPrompt   : relai vers le content script avec ré-injection
 *     automatique de content.js si l'onglet n'a pas encore le script.
 */

import { buildRequest, parseResponse } from './lib/prompt-engine.js';

/* --------------------------- Appel LLM -------------------------------- */

async function optimizePrompt({ idea, tone, config }) {
  if (!config || !config.apiKey) {
    return { ok: false, error: 'NO_API_KEY' };
  }
  if (!idea || !idea.trim()) {
    return { ok: false, error: 'EMPTY_IDEA' };
  }

  const { url, headers, body, provider } = buildRequest(config, idea.trim(), tone);

  let response;
  try {
    response = await fetch(url, { method: 'POST', headers, body });
  } catch (err) {
    // Échec réseau (hors ligne, DNS, CORS bloqué...).
    return { ok: false, error: 'NETWORK', detail: String(err && err.message) };
  }

  if (!response.ok) {
    let detail = '';
    try {
      const errJson = await response.json();
      detail = (errJson.error && (errJson.error.message || errJson.error.type)) || '';
    } catch (_) {
      /* corps non-JSON */
    }
    if (response.status === 401 || response.status === 403) {
      return { ok: false, error: 'INVALID_KEY', status: response.status, detail };
    }
    if (response.status === 429) {
      return { ok: false, error: 'QUOTA', status: response.status, detail };
    }
    return { ok: false, error: 'HTTP', status: response.status, detail };
  }

  let json;
  try {
    json = await response.json();
  } catch (err) {
    return { ok: false, error: 'PARSE', detail: String(err && err.message) };
  }

  const output = parseResponse(provider, json);
  if (!output) {
    return { ok: false, error: 'EMPTY_RESPONSE' };
  }
  return { ok: true, output };
}

/* --------------------------- Injection -------------------------------- */

/** Envoie un message au content script d'un onglet (promisifié). */
function sendToTab(tabId, message) {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, message, (response) => {
      if (chrome.runtime.lastError) {
        resolve({ delivered: false, error: chrome.runtime.lastError.message });
      } else {
        resolve({ delivered: true, response });
      }
    });
  });
}

async function injectPrompt({ tabId, text, selectors, platformId }) {
  if (!tabId) return { ok: false, error: 'NO_TAB' };

  const message = { action: 'injectPrompt', text, selectors, platformId };

  // 1re tentative : le content script est probablement déjà présent.
  let attempt = await sendToTab(tabId, message);

  // Échec de livraison → l'onglet vient d'être rechargé ou le script n'est
  // pas injecté. On (ré)injecte content.js puis on réessaie une fois.
  if (!attempt.delivered) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ['content.js']
      });
    } catch (err) {
      return { ok: false, error: 'NO_CONTENT_SCRIPT', detail: String(err && err.message) };
    }
    attempt = await sendToTab(tabId, message);
    if (!attempt.delivered) {
      return { ok: false, error: 'NO_CONTENT_SCRIPT', detail: attempt.error };
    }
  }

  const res = attempt.response || {};
  if (res.success) return { ok: true };
  return { ok: false, error: 'INJECTION_FAILED', detail: res.reason };
}

/* --------------------------- Routage ---------------------------------- */

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.action) return false;

  if (message.action === 'optimizePrompt') {
    optimizePrompt(message).then(sendResponse);
    return true; // réponse asynchrone
  }

  if (message.action === 'injectPrompt') {
    injectPrompt(message).then(sendResponse);
    return true; // réponse asynchrone
  }

  return false;
});
