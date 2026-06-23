/**
 * content.js — Moteur d'injection résilient de PromptFlow.
 *
 * S'exécute dans le contexte de la page (ChatGPT, Claude, Gemini, Mistral).
 * Reçoit un message { action:'injectPrompt', text, selectors, platformId }
 * et insère le texte dans la zone de saisie de la plateforme en simulant
 * une vraie frappe, afin d'activer correctement le bouton « Envoyer ».
 *
 * Aucune dépendance / import : les content scripts déclarés ne supportent
 * pas les modules ES. Les sélecteurs prioritaires sont fournis par le popup.
 */

(() => {
  // Évite la double initialisation si le script est ré-injecté.
  if (window.__promptFlowInjectorReady) return;
  window.__promptFlowInjectorReady = true;

  /**
   * Localise la zone de saisie de la page.
   * 1. essaie les sélecteurs prioritaires fournis ;
   * 2. à défaut, retombe sur l'élément actif contenteditable ou un textarea visible.
   * @param {string[]} selectors
   * @returns {HTMLElement|null}
   */
  function findInputElement(selectors) {
    // 1. Sélecteurs prioritaires (du plus spécifique au plus générique).
    if (Array.isArray(selectors)) {
      for (const sel of selectors) {
        const el = document.querySelector(sel);
        if (el && isVisible(el)) return el;
      }
    }

    // 2. Secours : élément actif éditable.
    const active = document.activeElement;
    if (active && isEditable(active) && isVisible(active)) return active;

    // 3. Secours : premier contenteditable visible.
    const editable = Array.from(
      document.querySelectorAll('[contenteditable="true"]')
    ).find(isVisible);
    if (editable) return editable;

    // 4. Secours : premier textarea visible.
    const textarea = Array.from(document.querySelectorAll('textarea')).find(
      isVisible
    );
    return textarea || null;
  }

  function isEditable(el) {
    return (
      el.tagName === 'TEXTAREA' ||
      el.tagName === 'INPUT' ||
      el.getAttribute('contenteditable') === 'true' ||
      el.isContentEditable
    );
  }

  function isVisible(el) {
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return false;
    const style = window.getComputedStyle(el);
    return style.visibility !== 'hidden' && style.display !== 'none';
  }

  /**
   * Insère le texte dans un <textarea> / <input> en contournant le tracker
   * de valeur de React (qui ignore une simple affectation de .value).
   */
  function setTextareaValue(el, text) {
    const proto =
      el.tagName === 'TEXTAREA'
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    setter.call(el, text);
    dispatchInputEvents(el, text);
  }

  /** Émet les événements natifs attendus par React/Vue. */
  function dispatchInputEvents(el, text) {
    el.dispatchEvent(
      new InputEvent('input', {
        bubbles: true,
        cancelable: true,
        inputType: 'insertText',
        data: text
      })
    );
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(
      new KeyboardEvent('keyup', { bubbles: true, cancelable: true })
    );
  }

  /**
   * Insère le texte dans un éditeur riche (Lexical, ProseMirror, Slate, Quill).
   * Stratégie principale : execCommand('insertText') après focus, reconnue par
   * la plupart des éditeurs riches et qui met à jour leur état interne.
   * Fallback : manipulation du nœud de texte + dispatch d'événements.
   * @returns {boolean} succès estimé
   */
  function setRichTextValue(el, text) {
    el.focus();

    // Sélectionne tout le contenu existant pour le remplacer proprement.
    try {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(el);
      selection.removeAllRanges();
      selection.addRange(range);
    } catch (_) {
      /* sélection non critique */
    }

    // 1. Méthode principale : execCommand insertText.
    let inserted = false;
    try {
      inserted = document.execCommand('insertText', false, text);
    } catch (_) {
      inserted = false;
    }

    // Vérifie que le contenu a bien été pris en compte.
    if (inserted && hasContent(el, text)) {
      dispatchInputEvents(el, text);
      return true;
    }

    // 2. Fallback : on écrit directement le texte puis on notifie.
    try {
      el.textContent = '';
      // Insère un paragraphe quand l'éditeur attend un bloc (ProseMirror/Lexical).
      const p = document.createElement('p');
      p.textContent = text;
      el.appendChild(p);
    } catch (_) {
      el.innerText = text;
    }
    dispatchInputEvents(el, text);

    return hasContent(el, text);
  }

  function hasContent(el, text) {
    const current = (el.value !== undefined ? el.value : el.innerText) || '';
    // On considère réussi si une portion significative du texte est présente.
    const needle = text.slice(0, Math.min(20, text.length));
    return current.includes(needle);
  }

  /** Point d'entrée : injecte le texte et renvoie le statut. */
  function inject(text, selectors) {
    const el = findInputElement(selectors);
    if (!el) {
      return { success: false, reason: 'NO_INPUT_FOUND' };
    }

    el.focus();
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });

    let ok;
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      setTextareaValue(el, text);
      ok = hasContent(el, text);
    } else {
      ok = setRichTextValue(el, text);
    }

    return ok
      ? { success: true }
      : { success: false, reason: 'INJECTION_NOT_CONFIRMED' };
  }

  /* --------------------------- Messagerie --------------------------- */
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message && message.action === 'injectPrompt') {
      try {
        const result = inject(message.text || '', message.selectors);
        sendResponse(result);
      } catch (err) {
        sendResponse({ success: false, reason: String(err && err.message) });
      }
      return true; // réponse (potentiellement) asynchrone
    }
    if (message && message.action === 'ping') {
      sendResponse({ success: true });
      return true;
    }
    return false;
  });
})();
