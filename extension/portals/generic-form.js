import { SP_COPY } from '../shared/copy.es.js';
import { cleanText, isElementVisible } from './dom-helpers.js';

function getOptionLabel(el) {
  const lbl = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : el.closest('label');
  return cleanText(lbl ? lbl.textContent : el.value);
}

function findFieldLabel(el) {
  if (el.id) {
    const explicit = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
    if (explicit) return cleanText(explicit.textContent);
  }
  const parentLabel = el.closest('label');
  if (parentLabel) {
    const clone = parentLabel.cloneNode(true);
    clone.querySelectorAll('input, select, textarea').forEach((n) => n.remove());
    const txt = cleanText(clone.textContent);
    if (txt) return txt;
  }
  const aria = el.getAttribute('aria-label');
  if (aria) return cleanText(aria);

  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    const ref = document.getElementById(labelledBy);
    if (ref) return cleanText(ref.textContent);
  }

  const container = el.closest('.question, .form-group, .field, [class*="question"], [class*="pregunta"], [class*="field"], fieldset, li, div');
  if (container) {
    const heading = container.querySelector('legend, label, p, h3, h4, span[class*="title"], span[class*="label"]');
    if (heading && !heading.contains(el)) {
      const txt = cleanText(heading.textContent);
      if (txt && txt.length < 220) return txt;
    }
  }
  return cleanText(el.getAttribute('placeholder') || el.name || SP_COPY.portals.defaultFieldLabel);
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

  const elements = [...root.querySelectorAll('input, textarea, select')];
  for (const el of elements) {
    if (!isElementVisible(el) || el.disabled) continue;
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
      const groupLabel = legend ? cleanText(legend.textContent) : findFieldLabel(el);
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
      label: findFieldLabel(el),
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
  el.dispatchEvent(new Event('focus', { bubbles: true }));
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  el.dispatchEvent(new Event('blur', { bubbles: true }));
}

export function fillSemanticFormFields(answers) {
  const filled = [];
  for (const ans of answers || []) {
    if (ans.value === null || ans.value === undefined || ans.value === '') continue;

    const radioGroup = document.querySelectorAll(`[data-submitt-group="${CSS.escape(ans.fieldId)}"]`);
    if (radioGroup.length) {
      const targetStr = cleanText(ans.value).toLowerCase();
      for (const radio of radioGroup) {
        if (radio.value === String(ans.value) || getOptionLabel(radio).toLowerCase() === targetStr) {
          const parentLbl = radio.closest('label');
          if (parentLbl) parentLbl.click();
          radio.checked = true;
          radio.click();
          radio.dispatchEvent(new Event('input', { bubbles: true }));
          radio.dispatchEvent(new Event('change', { bubbles: true }));
          radio.dispatchEvent(new Event('blur', { bubbles: true }));
          filled.push(ans.fieldId);
          break;
        }
      }
      continue;
    }

    const el = document.querySelector(`[data-submitt-id="${CSS.escape(ans.fieldId)}"]`);
    if (!el) continue;

    if (el.type === 'checkbox') {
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
