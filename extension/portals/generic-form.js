import { SP_COPY } from '../shared/copy.es.js';
import { cleanText, isDisabledByAncestor, isElementVisible, queryAllDeep } from './dom-helpers.js';

function getOptionLabel(el) {
  const lbl = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : el.closest('label');
  return cleanText(lbl ? lbl.textContent : (el.getAttribute('aria-label') || el.value || el.textContent));
}

const GENERIC_PLACEHOLDER_RE = /^(escribe|ingresa|introduce|completa|digita)?\s*(tu\s*)?(respuesta|texto|comentario|aquí|aqui)(\s*aquí|\s*aqui)?$/i;
const INTRO_HEADING_RE = /^(preguntas de selecci[oó]n|ya casi estamos|responde las preguntas|es importante para la empresa|postularme|enviar)/i;

function findVisualQuestionLabel(el, scopeRoot) {
  const scope = (scopeRoot && scopeRoot !== document.body)
    ? scopeRoot
    : (el.closest('[data-offers-grid-apply-container], [form-apply-kq], #form-preguntas, [role="dialog"], form, main') || document.body);
  const elRect = el.getBoundingClientRect();
  const candidates = [];

  for (const node of queryAllDeep('legend, label, h1, h2, h3, h4, h5, p, strong, span, div', scope)) {
    if (!isElementVisible(node) || node.contains(el) || el.contains(node)) continue;
    if (node.closest('button, a, [role="button"], select, header, nav')) continue;
    if (node.querySelector('input, textarea, select')) continue;

    const txt = cleanText(node.textContent);
    if (txt.length < 4 || txt.length > 240) continue;
    if (INTRO_HEADING_RE.test(txt) || GENERIC_PLACEHOLDER_RE.test(txt)) continue;

    // Preferir nodo hoja (evitar contenedor padre duplicando el mismo texto)
    const childMatchesSame = [...node.children].some((ch) => cleanText(ch.textContent) === txt);
    if (childMatchesSame) continue;

    const rect = node.getBoundingClientRect();
    const isAbove = rect.bottom <= elRect.top + 20 && rect.height <= 140;
    const isLeftSameRow = Math.abs(rect.top - elRect.top) <= 32 && rect.right <= elRect.left + 16;
    if (!isAbove && !isLeftSameRow) continue;

    const dist = isAbove ? Math.max(0, elRect.top - rect.bottom) : Math.max(0, elRect.left - rect.right);
    const score = dist - (txt.includes('?') ? 220 : 0);
    candidates.push({ txt, score });
  }

  candidates.sort((a, b) => a.score - b.score);
  return candidates[0]?.txt || '';
}

function findFieldLabel(el, scopeRoot = null) {
  if (el.id) {
    const explicit = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
    if (explicit) {
      const txt = cleanText(explicit.textContent);
      if (txt && !GENERIC_PLACEHOLDER_RE.test(txt)) return txt;
    }
  }
  const parentLabel = el.closest('label');
  if (parentLabel) {
    const clone = parentLabel.cloneNode(true);
    clone.querySelectorAll('input, select, textarea').forEach((n) => n.remove());
    const txt = cleanText(clone.textContent);
    if (txt && !GENERIC_PLACEHOLDER_RE.test(txt)) return txt;
  }
  const aria = cleanText(el.getAttribute('aria-label') || '');
  if (aria && !GENERIC_PLACEHOLDER_RE.test(aria)) return aria;

  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    const ref = document.getElementById(labelledBy);
    const txt = cleanText(ref?.textContent || '');
    if (txt && !INTRO_HEADING_RE.test(txt) && !GENERIC_PLACEHOLDER_RE.test(txt)) return txt;
  }

  const tightQuestionRow = el.closest('[div-kq], [data-step], .question');
  if (tightQuestionRow) {
    const rowLabel = findVisualQuestionLabel(el, tightQuestionRow);
    if (rowLabel) return rowLabel;
  }

  const visualLabel = findVisualQuestionLabel(el, scopeRoot);
  if (visualLabel) return visualLabel;

  const rawPh = cleanText(el.getAttribute('placeholder') || '');
  if (rawPh && !GENERIC_PLACEHOLDER_RE.test(rawPh)) return rawPh;
  const rawName = cleanText(el.name || '');
  return rawName || SP_COPY.portals.defaultFieldLabel;
}

function findScopeRoot(preferredContainerSelectors = []) {
  for (const sel of preferredContainerSelectors) {
    const candidate = document.querySelector(sel);
    if (candidate && isElementVisible(candidate)) return candidate;
  }

  const modal = document.querySelector('[role="dialog"], .modal.show, .modal[style*="display: block"], [class*="Modal"]');
  if (modal && isElementVisible(modal)) return modal;

  const forms = [...document.querySelectorAll('form')].filter((f) => {
    if (!isElementVisible(f)) return false;
    const role = (f.getAttribute('role') || '').toLowerCase();
    const idCls = `${f.id} ${f.className}`.toLowerCase();
    return role !== 'search' && !/(search|buscador|login|header)/.test(idCls);
  });
  if (forms.length) return forms[forms.length - 1];

  return document.querySelector('main') || document.body;
}

export function extractSemanticFormFields(
  preferredContainerSelectors = [],
  { mutateDom = true, excludeElement = null, markPreApply = false } = {}
) {
  const root = findScopeRoot(preferredContainerSelectors);
  const fields = [];
  const seenRadioKeys = new Set();
  let counter = 0;

  const elements = queryAllDeep('input, textarea, select', root);
  for (const el of elements) {
    if (!isElementVisible(el) || isDisabledByAncestor(el)) continue;
    if (typeof excludeElement === 'function' && excludeElement(el)) continue;
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') || (tag === 'textarea' ? 'textarea' : tag === 'select' ? 'select' : 'text')).toLowerCase();

    if (['hidden', 'submit', 'button', 'reset', 'file', 'image'].includes(type)) continue;
    if (el.closest('header, nav, [role="search"]')) continue;

    if (type === 'radio') {
      const groupKey = el.name ? `named:${el.name}` : `anon:${counter}`;
      if (seenRadioKeys.has(groupKey)) continue;
      seenRadioKeys.add(groupKey);

      const radios = el.name
        ? [...root.querySelectorAll(`input[type="radio"][name="${CSS.escape(el.name)}"]`)]
        : [el];
      const fieldset = el.closest('fieldset, [div-kq], [data-step], .question, [class*="question"], [class*="pregunta"], div');
      const legend = fieldset?.querySelector('legend, p, h3, h4, span.title, label:first-child');
      const groupLabel = (legend && !INTRO_HEADING_RE.test(cleanText(legend.textContent)))
        ? cleanText(legend.textContent)
        : findFieldLabel(el, root);
      const options = radios.map((r) => ({ value: r.value, label: getOptionLabel(r) }));

      const fieldId = `submitt_rg_${counter++}`;
      if (mutateDom) {
        radios.forEach((r) => { r.dataset.submittGroup = fieldId; });
      }
      fields.push({ id: fieldId, type: 'radio', label: groupLabel, required: el.required, options, isPreApply: markPreApply });
      continue;
    }

    const fieldId = `submitt_f_${counter++}`;
    if (mutateDom) {
      el.dataset.submittId = fieldId;
    }

    const field = {
      id: fieldId,
      type,
      label: findFieldLabel(el, root),
      placeholder: cleanText(el.getAttribute('placeholder') || ''),
      required: Boolean(el.required || el.getAttribute('aria-required') === 'true'),
      currentValue: el.value || '',
      isPreApply: markPreApply
    };

    if (tag === 'select') {
      field.options = [...el.options]
        .filter((opt) => opt.value !== '' || cleanText(opt.textContent))
        .map((opt) => ({ value: opt.value, label: cleanText(opt.textContent) }));
    }

    fields.push(field);
  }

  for (const group of queryAllDeep('[role="radiogroup"]', root)) {
    if (!isElementVisible(group) || isDisabledByAncestor(group)) continue;
    if (group.querySelector('input[type="radio"]')) continue;
    const roleRadios = [...group.querySelectorAll('[role="radio"]')].filter((r) => isElementVisible(r) && !isDisabledByAncestor(r));
    if (!roleRadios.length) continue;

    const fieldId = `submitt_rg_${counter++}`;
    if (mutateDom) roleRadios.forEach((r) => { r.dataset.submittGroup = fieldId; });
    fields.push({
      id: fieldId,
      type: 'radio',
      label: findFieldLabel(group),
      required: group.getAttribute('aria-required') === 'true',
      options: roleRadios.map((r, i) => ({
        value: r.getAttribute('data-value') || getOptionLabel(r) || String(i),
        label: getOptionLabel(r)
      })),
      isPreApply: markPreApply
    });
  }

  for (const combo of queryAllDeep('[role="combobox"], button[aria-haspopup="listbox"], [aria-haspopup="listbox"]', root)) {
    if (!isElementVisible(combo) || isDisabledByAncestor(combo)) continue;
    if (combo.tagName === 'INPUT' || combo.tagName === 'SELECT' || combo.closest('header, nav, [role="search"]')) continue;
    if (combo.dataset.submittId) continue;

    const fieldId = `submitt_f_${counter++}`;
    if (mutateDom) combo.dataset.submittId = fieldId;
    const controlledId = combo.getAttribute('aria-controls');
    const popupBox = controlledId ? document.getElementById(controlledId) : null;
    const rawOpts = popupBox ? [...popupBox.querySelectorAll('[role="option"], li')] : [];

    fields.push({
      id: fieldId,
      type: rawOpts.length ? 'select' : 'text',
      label: findFieldLabel(combo),
      placeholder: cleanText(combo.textContent),
      required: combo.getAttribute('aria-required') === 'true',
      currentValue: cleanText(combo.getAttribute('data-value') || ''),
      ...(rawOpts.length ? {
        options: rawOpts.map((opt) => ({
          value: opt.getAttribute('data-value') || cleanText(opt.textContent),
          label: cleanText(opt.textContent)
        }))
      } : {}),
      isPreApply: markPreApply
    });
  }

  return fields;
}

function setNativeValue(el, value) {
  const proto = el.tagName === 'TEXTAREA'
    ? window.HTMLTextAreaElement.prototype
    : el.tagName === 'SELECT'
      ? window.HTMLSelectElement.prototype
      : window.HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  if (descriptor && descriptor.set) {
    descriptor.set.call(el, value);
  } else {
    el.value = value;
  }
  el.dispatchEvent(new Event('focus', { bubbles: true, composed: true }));
  el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
  el.dispatchEvent(new Event('blur', { bubbles: true, composed: true }));
}

function fillAriaCombobox(combo, targetVal) {
  const normTarget = cleanText(targetVal).toLowerCase();
  combo.click();
  const controlledId = combo.getAttribute('aria-controls');
  const scope = (controlledId && document.getElementById(controlledId)) || document;
  const options = queryAllDeep('[role="option"], [role="listbox"] li, [role="listbox"] button', scope)
    .filter((o) => isElementVisible(o) && !isDisabledByAncestor(o));
  const match = options.find((o) => {
    const val = (o.getAttribute('data-value') || '').toLowerCase();
    const txt = cleanText(o.textContent).toLowerCase();
    return val === normTarget || txt === normTarget || txt.includes(normTarget);
  });
  if (!match) return false;
  match.click();
  combo.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
  return true;
}

export function fillSemanticFormFields(answers) {
  const filled = [];
  for (const ans of answers || []) {
    if (ans.value === null || ans.value === undefined || ans.value === '') continue;

    const radioGroup = queryAllDeep(`[data-submitt-group="${CSS.escape(ans.fieldId)}"]`);
    if (radioGroup.length) {
      const targetStr = cleanText(ans.value).toLowerCase();
      for (const radio of radioGroup) {
        const radioVal = radio.value || radio.getAttribute('data-value') || '';
        if (radioVal === String(ans.value) || getOptionLabel(radio).toLowerCase() === targetStr) {
          const parentLbl = radio.closest('label');
          if (parentLbl) parentLbl.click();
          if ('checked' in radio) radio.checked = true;
          radio.click();
          radio.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
          radio.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
          radio.dispatchEvent(new Event('blur', { bubbles: true, composed: true }));
          filled.push(ans.fieldId);
          break;
        }
      }
      continue;
    }

    const el = queryAllDeep(`[data-submitt-id="${CSS.escape(ans.fieldId)}"]`)[0];
    if (!el) continue;

    if (el.getAttribute('role') === 'combobox' || el.getAttribute('aria-haspopup') === 'listbox') {
      if (fillAriaCombobox(el, String(ans.value))) {
        filled.push(ans.fieldId);
      }
    } else if (el.type === 'checkbox') {
      const shouldCheck = ans.value === true || String(ans.value).toLowerCase() === 'true' || String(ans.value).toLowerCase() === 'si';
      if (el.checked !== shouldCheck) el.click();
      filled.push(ans.fieldId);
    } else if (el.tagName === 'SELECT') {
      const targetVal = String(ans.value);
      const opt = [...el.options].find((o) => o.value === targetVal || cleanText(o.textContent).toLowerCase() === targetVal.toLowerCase());
      if (opt) {
        setNativeValue(el, opt.value);
        filled.push(ans.fieldId);
      }
    } else {
      setNativeValue(el, String(ans.value));
      filled.push(ans.fieldId);
    }
  }
  return filled;
}
