/**
 * Logique de l'interface PromptFlow.
 *
 * Responsabilités :
 *  - détection de la plateforme active et mise à jour du badge,
 *  - persistance temps réel du brouillon (anti-perte de saisie),
 *  - orchestration optimisation (background) → résultat éditable → injection,
 *  - historique des 10 dernières générations,
 *  - gestion fine des cas d'erreur (offline, clé invalide, quota, content
 *    script absent, aucune plateforme supportée).
 */

import { PLATFORMS, detectPlatform } from './lib/platforms.js';
import { TONES } from './lib/prompt-engine.js';
import {
  getDraft,
  setDraft,
  clearDraft,
  getHistory,
  pushHistory,
  clearHistory,
  getConfig,
  setConfig
} from './lib/storage.js';

/* ----------------------------- Raccourcis DOM ----------------------- */
const $ = (sel) => document.querySelector(sel);

const els = {
  badge: $('#platform-badge'),
  tabs: document.querySelectorAll('.tab'),
  navConfig: $('#nav-config'),
  views: {
    compose: $('#view-compose'),
    history: $('#view-history'),
    config: $('#view-config')
  },
  alert: $('#alert'),
  alertText: $('#alert-text'),
  alertAction: $('#alert-action'),
  // Compose
  noPlatform: $('#no-platform'),
  platformLinks: $('#platform-links'),
  composer: $('#composer'),
  idea: $('#idea'),
  chips: document.querySelectorAll('.chip'),
  optimizeBtn: $('#optimize-btn'),
  optimizeLabel: $('#optimize-btn .btn-label'),
  optimizeSpinner: $('#optimize-btn .spinner'),
  skeleton: $('#skeleton'),
  resultBlock: $('#result-block'),
  output: $('#output'),
  copyBtn: $('#copy-btn'),
  injectBtn: $('#inject-btn'),
  // History
  historyList: $('#history-list'),
  historyEmpty: $('#history-empty'),
  clearHistoryBtn: $('#clear-history'),
  // Config
  provider: $('#provider'),
  apiKey: $('#api-key'),
  model: $('#model'),
  customEndpointField: $('#custom-endpoint-field'),
  customEndpoint: $('#custom-endpoint'),
  saveConfigBtn: $('#save-config'),
  configSaved: $('#config-saved')
};

/* ----------------------------- État local --------------------------- */
const state = {
  platform: null,
  tabId: null,
  tone: 'direct',
  busy: false
};

/* ============================ Initialisation ======================== */
document.addEventListener('DOMContentLoaded', init);

async function init() {
  await detectActiveTab();
  await restoreDraft();
  await loadConfigIntoForm();
  bindEvents();
}

/** Récupère l'onglet actif, détecte la plateforme, met à jour le badge. */
async function detectActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  state.tabId = tab ? tab.id : null;
  state.platform = tab ? detectPlatform(tab.url) : null;
  updateBadge();
  updateComposerAvailability();
}

function updateBadge() {
  if (state.platform) {
    els.badge.textContent = state.platform.label;
    els.badge.className = 'badge';
    els.badge.style.background = state.platform.color;
    els.badge.style.color = '#fff';
  } else {
    els.badge.textContent = 'Aucune IA';
    els.badge.className = 'badge badge--unknown';
    els.badge.style.background = '';
    els.badge.style.color = '';
  }
}

/** Affiche le formulaire ou l'état vide selon la présence d'une plateforme. */
function updateComposerAvailability() {
  if (state.platform) {
    els.noPlatform.hidden = true;
    els.composer.hidden = false;
  } else {
    els.composer.hidden = true;
    els.noPlatform.hidden = false;
    renderPlatformLinks();
  }
}

function renderPlatformLinks() {
  els.platformLinks.innerHTML = '';
  Object.values(PLATFORMS).forEach((p) => {
    const a = document.createElement('a');
    a.className = 'platform-link';
    a.textContent = p.label;
    a.href = p.url;
    a.target = '_blank';
    a.rel = 'noopener';
    a.style.background = p.color;
    a.addEventListener('click', (e) => {
      e.preventDefault();
      chrome.tabs.create({ url: p.url });
    });
    els.platformLinks.appendChild(a);
  });
}

/* ============================ Brouillon ============================= */
async function restoreDraft() {
  const draft = await getDraft();
  els.idea.value = draft.idea || '';
  state.tone = draft.tone || 'direct';
  syncToneChips();
  autoGrow(els.idea);

  if (draft.output) {
    els.output.value = draft.output;
    els.resultBlock.hidden = false;
    els.resultBlock.open = true;
    autoGrow(els.output);
  }
}

/** Sauvegarde le brouillon à chaque modification (anti-fermeture accidentelle). */
function persistDraft() {
  setDraft({
    idea: els.idea.value,
    output: els.output.value,
    tone: state.tone
  });
}

/* ============================ Configuration ======================== */
async function loadConfigIntoForm() {
  const cfg = await getConfig();
  els.provider.value = cfg.provider;
  els.apiKey.value = cfg.apiKey;
  els.model.value = cfg.model;
  els.customEndpoint.value = cfg.customEndpoint;
  toggleCustomEndpointField();
}

function toggleCustomEndpointField() {
  els.customEndpointField.hidden = els.provider.value !== 'custom';
}

async function saveConfig() {
  await setConfig({
    provider: els.provider.value,
    apiKey: els.apiKey.value.trim(),
    model: els.model.value.trim(),
    customEndpoint: els.customEndpoint.value.trim()
  });
  els.configSaved.hidden = false;
  clearAlert();
  setTimeout(() => {
    els.configSaved.hidden = true;
  }, 1600);
}

/* ============================ Navigation =========================== */
function switchView(name) {
  els.tabs.forEach((t) => {
    const active = t.dataset.view === name;
    t.classList.toggle('is-active', active);
    if (active) t.classList.remove('tab--alert');
  });
  Object.entries(els.views).forEach(([key, view]) => {
    view.classList.toggle('is-active', key === name);
  });
  if (name === 'history') renderHistory();
}

/* ============================ Ton =================================== */
function syncToneChips() {
  els.chips.forEach((chip) => {
    chip.classList.toggle('is-active', chip.dataset.tone === state.tone);
  });
}

/* ============================ Optimisation ========================= */
async function handleOptimize() {
  if (state.busy) return;
  const idea = els.idea.value.trim();
  if (!idea) {
    showAlert('Saisissez d’abord une idée à optimiser.');
    return;
  }
  if (!navigator.onLine) {
    showAlert('Pas de connexion Internet. Vérifiez votre réseau et réessayez.');
    return;
  }

  const config = await getConfig();
  if (!config.apiKey) {
    showAlert('Aucune clé API configurée.', 'Configurer', () => {
      switchView('config');
      els.apiKey.focus();
    });
    return;
  }

  setBusy(true, 'optimize');
  clearAlert();

  let res;
  try {
    res = await sendMessage({
      action: 'optimizePrompt',
      idea,
      tone: state.tone,
      config
    });
  } catch (err) {
    setBusy(false);
    showAlert('Erreur inattendue lors de l’appel API.');
    return;
  }

  setBusy(false);

  if (!res || !res.ok) {
    handleApiError(res);
    return;
  }

  els.output.value = res.output;
  els.resultBlock.hidden = false;
  els.resultBlock.open = true;
  autoGrow(els.output);
  persistDraft();
}

function handleApiError(res) {
  const error = res ? res.error : 'UNKNOWN';
  switch (error) {
    case 'INVALID_KEY':
      showAlert('Clé API invalide ou refusée.', 'Corriger la clé', () => {
        switchView('config');
        els.apiKey.focus();
      });
      flagConfigTab();
      break;
    case 'QUOTA':
      showAlert('Quota dépassé ou limite de débit atteinte. Réessayez plus tard.');
      break;
    case 'NETWORK':
      showAlert('Erreur réseau : impossible de joindre l’API.');
      break;
    case 'NO_API_KEY':
      showAlert('Aucune clé API configurée.', 'Configurer', () => switchView('config'));
      break;
    case 'EMPTY_RESPONSE':
      showAlert('Le modèle n’a renvoyé aucun contenu. Réessayez.');
      break;
    case 'HTTP':
      showAlert(`Erreur API (HTTP ${res.status || '?'}). ${res.detail || ''}`.trim());
      break;
    default:
      showAlert('Une erreur est survenue lors de l’optimisation.');
  }
}

/* ============================ Injection ============================ */
async function handleInject() {
  if (state.busy) return;
  const text = els.output.value.trim();
  if (!text) {
    showAlert('Aucun prompt à injecter.');
    return;
  }
  if (!state.platform || !state.tabId) {
    showAlert('Ouvrez une plateforme supportée pour injecter le prompt.');
    return;
  }

  setBusy(true, 'inject');
  clearAlert();

  let res;
  try {
    res = await sendMessage({
      action: 'injectPrompt',
      tabId: state.tabId,
      text,
      platformId: state.platform.id,
      selectors: state.platform.selectors
    });
  } catch (err) {
    setBusy(false);
    showAlert('Erreur inattendue lors de l’injection.');
    return;
  }

  setBusy(false);

  if (res && res.ok) {
    await onInjectionSuccess(text);
    return;
  }

  // Content script absent / onglet rechargé.
  if (res && res.error === 'NO_CONTENT_SCRIPT') {
    showAlert(
      'La page n’a pas répondu. Elle vient peut-être d’être rechargée.',
      'Rafraîchir',
      () => {
        if (state.tabId) chrome.tabs.reload(state.tabId);
      }
    );
    return;
  }

  showAlert('Impossible d’injecter le prompt. Cliquez d’abord dans la zone de saisie du site.');
}

async function onInjectionSuccess(text) {
  await pushHistory({
    idea: els.idea.value.trim(),
    output: text,
    tone: state.tone,
    platform: state.platform ? state.platform.id : ''
  });
  await clearDraft();

  // Réinitialise le formulaire.
  els.idea.value = '';
  els.output.value = '';
  els.resultBlock.hidden = true;
  autoGrow(els.idea);

  flashSuccess(els.injectBtn, 'Injecté ✓');
}

/* ============================ Historique =========================== */
async function renderHistory() {
  const history = await getHistory();
  els.historyList.innerHTML = '';
  els.historyEmpty.hidden = history.length > 0;

  history.forEach((item) => {
    const li = document.createElement('li');
    li.className = 'history-item';

    const meta = document.createElement('div');
    meta.className = 'history-meta';
    const tone = document.createElement('span');
    tone.className = 'history-tone';
    tone.textContent = (TONES[item.tone] && TONES[item.tone].label) || item.tone;
    const date = document.createElement('span');
    date.className = 'history-date';
    date.textContent = formatDate(item.createdAt);
    meta.append(tone, date);

    const idea = document.createElement('p');
    idea.className = 'history-idea';
    idea.textContent = item.idea || item.output.slice(0, 120);

    li.append(meta, idea);
    li.addEventListener('click', () => reuseHistory(item));
    els.historyList.appendChild(li);
  });
}

function reuseHistory(item) {
  els.idea.value = item.idea || '';
  els.output.value = item.output || '';
  state.tone = item.tone || 'direct';
  syncToneChips();
  els.resultBlock.hidden = !item.output;
  els.resultBlock.open = true;
  autoGrow(els.idea);
  autoGrow(els.output);
  persistDraft();
  switchView('compose');
}

async function handleClearHistory() {
  await clearHistory();
  renderHistory();
}

/* ============================ Utilitaires UI ======================= */
function setBusy(busy, which) {
  state.busy = busy;
  els.optimizeBtn.disabled = busy;
  els.injectBtn.disabled = busy;
  els.copyBtn.disabled = busy;

  // Spinner + skeleton uniquement pour l'optimisation (appel long).
  if (which === 'optimize') {
    els.optimizeSpinner.hidden = !busy;
    els.optimizeLabel.style.opacity = busy ? '0.7' : '1';
    els.skeleton.hidden = !busy;
    if (busy) els.resultBlock.hidden = true;
  } else {
    els.optimizeSpinner.hidden = true;
    els.skeleton.hidden = true;
  }
}

function showAlert(text, actionLabel, actionFn) {
  els.alertText.textContent = text;
  els.alert.hidden = false;
  if (actionLabel && actionFn) {
    els.alertAction.hidden = false;
    els.alertAction.textContent = actionLabel;
    els.alertAction.onclick = actionFn;
  } else {
    els.alertAction.hidden = true;
    els.alertAction.onclick = null;
  }
}

function clearAlert() {
  els.alert.hidden = true;
  els.alertAction.hidden = true;
  els.alertAction.onclick = null;
}

function flagConfigTab() {
  const configTab = Array.from(els.tabs).find((t) => t.dataset.view === 'config');
  if (configTab) configTab.classList.add('tab--alert');
}

function flashSuccess(btn, label) {
  const original = btn.textContent;
  btn.textContent = label;
  btn.classList.add('btn--success');
  setTimeout(() => {
    btn.textContent = original;
    btn.classList.remove('btn--success');
  }, 1500);
}

/** Ajuste la hauteur d'un textarea à son contenu. */
function autoGrow(textarea) {
  textarea.style.height = 'auto';
  textarea.style.height = Math.min(textarea.scrollHeight, 180) + 'px';
}

function formatDate(iso) {
  try {
    const d = new Date(iso);
    return d.toLocaleString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch (_) {
    return '';
  }
}

/** Envoie un message au service worker (promisifié). */
function sendMessage(message) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(response);
      }
    });
  });
}

/* ============================ Liaisons ============================= */
function bindEvents() {
  // Navigation par onglets.
  els.tabs.forEach((tab) => {
    tab.addEventListener('click', () => switchView(tab.dataset.view));
  });
  els.navConfig.addEventListener('click', () => switchView('config'));

  // Persistance temps réel.
  els.idea.addEventListener('input', () => {
    autoGrow(els.idea);
    persistDraft();
  });
  els.output.addEventListener('input', () => {
    autoGrow(els.output);
    persistDraft();
  });

  // Sélection du ton.
  els.chips.forEach((chip) => {
    chip.addEventListener('click', () => {
      state.tone = chip.dataset.tone;
      syncToneChips();
      persistDraft();
    });
  });

  // Actions principales.
  els.optimizeBtn.addEventListener('click', handleOptimize);
  els.injectBtn.addEventListener('click', handleInject);
  els.copyBtn.addEventListener('click', handleCopy);

  // Historique.
  els.clearHistoryBtn.addEventListener('click', handleClearHistory);

  // Configuration.
  els.provider.addEventListener('change', toggleCustomEndpointField);
  els.saveConfigBtn.addEventListener('click', saveConfig);

  // Détection des changements de connectivité.
  window.addEventListener('online', clearAlert);
  window.addEventListener('offline', () =>
    showAlert('Pas de connexion Internet.')
  );
}

async function handleCopy() {
  const text = els.output.value;
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    flashSuccess(els.copyBtn, 'Copié ✓');
  } catch (_) {
    // Fallback si l'API Clipboard est indisponible.
    els.output.select();
    document.execCommand('copy');
    flashSuccess(els.copyBtn, 'Copié ✓');
  }
}
