import { MSG_TYPES } from '../shared/constants.js';
import { SP_COPY } from '../shared/copy.es.js';
import { clipOutlineHeadTail } from '../shared/dom-utils.js';

const MAX_REFS = 85;
const MAX_OUTLINE_CHARS = 7800;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function runInAllMainFrames(tabId, func, args = []) {
  try {
    return await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      world: 'MAIN',
      func,
      args
    });
  } catch {
    return [];
  }
}

async function runInTopMainFrame(tabId, func, args = []) {
  try {
    const res = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func,
      args
    });
    return res?.[0]?.result || null;
  } catch {
    return null;
  }
}

function scanChildIframeControlsInMain(startRef, assignRefs = true) {
  if (window === window.top) return null;
  try {
    if (window.frameElement) return null;
  } catch {
    // Cross-origin frame: top window cannot inspect it, so handle here.
  }
  if (assignRefs) {
    document.querySelectorAll('[data-submitt-ref]').forEach((el) => el.removeAttribute('data-submitt-ref'));
  }
  const clean = (t) => String(t || '').replace(/\s+/g, ' ').trim();
  const controls = [];
  const lines = [];
  let next = startRef;
  const nodes = document.querySelectorAll(
    'input:not([type="hidden"]), textarea, select, [contenteditable]:not([contenteditable="false"]), button, a[href], [role="button"], [role="textbox"], [role="combobox"], [role="radio"], [role="checkbox"]'
  );
  for (const el of nodes) {
    if (controls.length >= 20) break;
    const st = window.getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden' || el.disabled) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width < 12 || rect.height < 12 || rect.bottom < 0 || rect.top > window.innerHeight) continue;
    const tag = el.tagName.toLowerCase();
    const roleAttr = (el.getAttribute('role') || '').toLowerCase();
    const inputType = tag === 'input' ? (el.getAttribute('type') || 'text').toLowerCase() : '';
    const role = roleAttr || (
      tag === 'select' ? 'combobox'
        : tag === 'input' && inputType === 'radio' ? 'radio'
          : tag === 'input' && inputType === 'checkbox' ? 'checkbox'
            : tag === 'input' || tag === 'textarea' || el.isContentEditable ? 'textbox'
              : tag === 'a' ? 'link'
                : 'button'
    );
    const name = clean(
      el.getAttribute('aria-label')
      || el.getAttribute('placeholder')
      || el.innerText
      || el.value
    ).slice(0, 80);
    const ref = next++;
    if (assignRefs) {
      el.setAttribute('data-submitt-ref', String(ref));
    }
    const x = Math.round(rect.left + rect.width / 2);
    const y = Math.round(rect.top + rect.height / 2);
    controls.push({ ref, x, y, w: Math.round(rect.width), h: Math.round(rect.height), role, name, value: clean(el.value || '').slice(0, 60) });
    lines.push(`[${ref}] ${role}${name ? ` "${name}"` : ''} @(${x},${y})`);
  }
  if (!controls.length) return null;
  const snippet = clean(document.body?.innerText || '').slice(0, 400);
  return { controls, text: snippet ? `${snippet}\n${lines.join('\n')}` : lines.join('\n') };
}

export async function observeTab(tabId, sendToTabSafe) {
  const tab = await chrome.tabs.get(tabId);
  if (!tab.active) {
    await chrome.tabs.update(tab.id, { active: true });
    await sleep(120);
  }

  const [pageSnap, scanRes] = await Promise.all([
    sendToTabSafe(tabId, { type: MSG_TYPES.getPageSnapshot }),
    sendToTabSafe(tabId, { type: MSG_TYPES.paintSom, paint: false, boxes: [], scanExtras: true, nextRef: 1 })
  ]);

  const refsMap = {};
  for (const item of scanRes?.extras || []) {
    if (Object.keys(refsMap).length >= MAX_REFS) break;
    refsMap[item.ref] = item;
  }

  let extraFrameText = '';
  if (Object.keys(refsMap).length < MAX_REFS) {
    const childProbes = await runInAllMainFrames(tabId, scanChildIframeControlsInMain, [Object.keys(refsMap).length + 1, false]);
    const extraParts = [];
    for (const frameRes of childProbes) {
      if (!frameRes?.frameId || !frameRes?.result?.controls?.length) continue;
      if (Object.keys(refsMap).length >= MAX_REFS) break;
      const frameBaseRef = Object.keys(refsMap).length + 1;
      const assigned = await chrome.scripting.executeScript({
        target: { tabId, frameIds: [frameRes.frameId] },
        world: 'MAIN',
        func: scanChildIframeControlsInMain,
        args: [frameBaseRef, true]
      }).catch(() => []);
      const finalRes = assigned?.[0]?.result;
      if (!finalRes?.controls?.length) continue;
      for (const ctrl of finalRes.controls) {
        if (Object.keys(refsMap).length >= MAX_REFS) break;
        refsMap[ctrl.ref] = ctrl;
      }
      if (finalRes.text) extraParts.push(finalRes.text);
    }
    if (extraParts.length) {
      extraFrameText = `\n${SP_COPY.agent.embeddedFrameHeader}\n${extraParts.join('\n')}`;
    }
  }

  const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 55 }).catch(() => '');
  const imageBase64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';

  const hasModalOutline = Boolean(scanRes?.modalScoped && (scanRes?.outlineText || '').trim().length > 0);
  const outlineBase = (hasModalOutline || (scanRes?.outlineText || '').length >= 120)
    ? (scanRes?.outlineText || '')
    : `${scanRes?.outlineText || ''}\n${pageSnap?.digest?.textDigest || ''}`.trim();

  return {
    ok: Boolean(imageBase64 || Object.keys(refsMap).length),
    imageBase64,
    outlineText: clipOutlineHeadTail(`${outlineBase}${extraFrameText}`, MAX_OUTLINE_CHARS),
    refs: refsMap,
    digest: pageSnap?.digest || null
  };
}

function performScrollInMain(direction, vw, vh) {
  const deltaY = direction === 'up' ? -560 : 560;
  const cx = Math.round(vw / 2);
  const cy = Math.round(vh / 2);
  const tryScrollNode = (node) => {
    if (!node || node === document.body || node === document.documentElement) return false;
    const st = window.getComputedStyle(node);
    const canScroll = /(auto|scroll)/.test(st.overflowY) && node.scrollHeight > node.clientHeight + 24;
    if (!canScroll) return false;
    const prevTop = node.scrollTop;
    node.scrollTop = prevTop + deltaY;
    return Math.abs(node.scrollTop - prevTop) >= 4;
  };

  let node = document.elementFromPoint(cx, cy);
  while (node && node !== document.body && node !== document.documentElement) {
    if (tryScrollNode(node)) return { scrolled: true };
    node = node.parentElement;
  }

  for (const modal of document.querySelectorAll('dialog[open], [aria-modal="true"], [role="dialog"]')) {
    const candidates = [modal, ...modal.querySelectorAll('div, section, form')];
    for (const c of candidates) {
      if (tryScrollNode(c)) return { scrolled: true };
    }
  }

  const prevWinY = window.scrollY;
  window.scrollBy({ top: deltaY, behavior: 'instant' });
  return { scrolled: Math.abs(window.scrollY - prevWinY) >= 4 };
}

function dispatchKeyInMain(keyName) {
  const target = document.activeElement || document.body || document.documentElement;
  if (!target) return false;
  const codeMap = { Enter: 'Enter', Escape: 'Escape', Tab: 'Tab' };
  const vkMap = { Enter: 13, Escape: 27, Tab: 9 };
  const opts = {
    key: keyName,
    code: codeMap[keyName] || keyName,
    keyCode: vkMap[keyName] || 13,
    which: vkMap[keyName] || 13,
    bubbles: true,
    cancelable: true,
    composed: true
  };
  target.dispatchEvent(new KeyboardEvent('keydown', opts));
  target.dispatchEvent(new KeyboardEvent('keypress', opts));
  target.dispatchEvent(new KeyboardEvent('keyup', opts));
  if (keyName === 'Enter' && target.form && typeof target.form.requestSubmit === 'function') {
    const submitBtn = target.form.querySelector('button[type="submit"], input[type="submit"]');
    if (submitBtn) target.form.requestSubmit(submitBtn);
  }
  return true;
}

function actOnElementInMain(op, ref, payload, useCoordFallback) {
  const findByRef = (root, refStr) => {
    const direct = root.querySelector?.(`[data-submitt-ref="${refStr}"]`);
    if (direct) return direct;
    for (const host of root.querySelectorAll?.('*') || []) {
      if (host.shadowRoot) {
        const hit = findByRef(host.shadowRoot, refStr);
        if (hit) return hit;
      }
    }
    return null;
  };

  let el = ref ? findByRef(document, String(ref)) : null;
  if (!el && useCoordFallback && window === window.top && payload?.x && payload?.y) {
    el = document.elementFromPoint(payload.x, payload.y);
  }
  if (!el) return null;

  const rect = el.getBoundingClientRect();
  const cx = Math.round(rect.left + rect.width / 2) || payload?.x || 0;
  const cy = Math.round(rect.top + rect.height / 2) || payload?.y || 0;
  const inView = rect.top >= 8 && rect.bottom <= window.innerHeight - 8;
  if (!inView) {
    el.scrollIntoView?.({ block: 'center', behavior: 'instant' });
  }

  const fireMouse = (target) => {
    const base = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, composed: true };
    target.dispatchEvent(new PointerEvent('pointerover', base));
    target.dispatchEvent(new MouseEvent('mousemove', base));
    target.dispatchEvent(new PointerEvent('pointerdown', base));
    target.dispatchEvent(new MouseEvent('mousedown', base));
    target.dispatchEvent(new PointerEvent('pointerup', base));
    target.dispatchEvent(new MouseEvent('mouseup', base));
  };

  const readBack = () => {
    if ('value' in el && el.value !== undefined) return String(el.value).slice(0, 120);
    return String(el.textContent || '').trim().slice(0, 120);
  };

  if (op === 'click') {
    if (el.tagName === 'A' && el.getAttribute('target') === '_blank') {
      el.removeAttribute('target');
    }
    const resolveCheckTarget = (node) => {
      if (node.tagName === 'INPUT' && (node.type === 'radio' || node.type === 'checkbox')) return node;
      if (node.control && ['radio', 'checkbox'].includes(node.control.type)) return node.control;
      const inner = node.querySelectorAll?.('input[type="radio"], input[type="checkbox"]') || [];
      return inner.length === 1 ? inner[0] : null;
    };
    const checkTarget = resolveCheckTarget(el);
    const wasChecked = checkTarget
      ? Boolean(checkTarget.checked)
      : (el.hasAttribute?.('aria-checked') ? el.getAttribute('aria-checked') === 'true' : null);

    fireMouse(el);
    el.focus?.({ preventScroll: true });
    if (typeof el.click === 'function') {
      el.click();
    } else {
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, composed: true }));
    }

    if (checkTarget && !checkTarget.disabled && checkTarget.checked === wasChecked) {
      fireMouse(checkTarget);
      checkTarget.click?.();
      if (checkTarget.checked === wasChecked) {
        const nextChecked = checkTarget.type === 'radio' ? true : !wasChecked;
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked')?.set;
        if (setter) setter.call(checkTarget, nextChecked);
        else checkTarget.checked = nextChecked;
        checkTarget.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
        checkTarget.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
      }
    }

    const nowChecked = checkTarget
      ? Boolean(checkTarget.checked)
      : (el.hasAttribute?.('aria-checked') ? el.getAttribute('aria-checked') === 'true' : null);
    const stateChanged = wasChecked !== null && nowChecked !== wasChecked;
    return {
      acted: true,
      ok: true,
      stateChanged,
      readBack: wasChecked !== null ? `checked=${nowChecked}` : readBack()
    };
  }

  if (op === 'type') {
    const strVal = String(payload?.text ?? '');
    fireMouse(el);
    el.focus?.({ preventScroll: true });
    if (el.isContentEditable) {
      document.execCommand?.('selectAll', false);
      const inserted = document.execCommand?.('insertText', false, strVal);
      if (!inserted) el.textContent = strVal;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: strVal }));
      el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
    } else {
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (el._valueTracker) el._valueTracker.setValue('');
      el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: strVal, composed: true }));
      if (setter) setter.call(el, strVal);
      else el.value = strVal;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: strVal }));
      el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
      el.dispatchEvent(new KeyboardEvent('keyup', { key: 'Unidentified', bubbles: true }));
    }
    return { acted: true, ok: true, readBack: readBack() };
  }

  if (op === 'select') {
    const want = String(payload?.option ?? '').trim().toLowerCase();
    if (el.tagName === 'SELECT') {
      const opts = [...el.options];
      const match = opts.find((o) => o.value.toLowerCase() === want || o.textContent.trim().toLowerCase() === want)
        || opts.find((o) => o.textContent.trim().toLowerCase().includes(want));
      if (!match) return { acted: true, ok: false, readBack: readBack() };
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
      if (setter) setter.call(el, match.value);
      else el.value = match.value;
      match.selected = true;
      el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
      return { acted: true, ok: true, needOptionPopup: false, readBack: readBack() };
    }

    fireMouse(el);
    el.focus?.({ preventScroll: true });
    el.click?.();
    return { acted: true, ok: true, needOptionPopup: true, readBack: readBack() };
  }

  return null;
}

function clickOpenDropdownOptionInMain(optionStr) {
  const want = String(optionStr || '').trim().toLowerCase();
  if (!want) return false;
  const collectVisible = (selector) => {
    const nodes = [];
    const walk = (root) => {
      for (const el of root.querySelectorAll?.(selector) || []) {
        const rect = el.getBoundingClientRect();
        if (rect.width >= 8 && rect.height >= 8) nodes.push(el);
      }
      for (const host of root.querySelectorAll?.('*') || []) {
        if (host.shadowRoot) walk(host.shadowRoot);
      }
    };
    walk(document);
    return nodes;
  };
  const scopedSelectors = [
    '[role="option"]',
    '[role="listbox"] li',
    '[role="listbox"] button',
    '[role="menu"] [role="menuitem"]',
    '[role="menu"] li',
    '.select2-results__option',
    '[class*="dropdown"] li',
    '[class*="popover"] li',
    '[class*="Select"] [class*="option"]'
  ].join(', ');
  const candidates = collectVisible(scopedSelectors);
  const matchPass = (list, exactOnly) => {
    for (const el of list) {
      const txt = (el.innerText || el.textContent || '').trim().toLowerCase();
      if (exactOnly ? txt === want : txt.includes(want)) {
        el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        el.click?.();
        return true;
      }
    }
    return false;
  };
  return matchPass(candidates, true) || matchPass(candidates, false);
}

async function dispatchElementAction(tabId, op, target, payload) {
  const frameResults = await runInAllMainFrames(
    tabId,
    actOnElementInMain,
    [op, target.ref, { ...payload, x: target.x, y: target.y }, false]
  );
  let matched = frameResults.find((r) => r?.result?.acted)?.result || null;
  if (!matched) {
    matched = await runInTopMainFrame(
      tabId,
      actOnElementInMain,
      [op, target.ref, { ...payload, x: target.x, y: target.y }, true]
    );
  }
  if (!matched) return { ok: false, readBack: '' };

  if (op === 'select' && matched.needOptionPopup) {
    await sleep(220);
    const popupResults = await runInAllMainFrames(tabId, clickOpenDropdownOptionInMain, [payload.option || '']);
    const picked = popupResults.some((r) => r?.result === true);
    return { ok: picked, readBack: matched.readBack };
  }
  return { ok: Boolean(matched.ok), stateChanged: Boolean(matched.stateChanged), readBack: matched.readBack || '' };
}

function collectValidationFactsInMain() {
  const clean = (t) => String(t || '').replace(/\s+/g, ' ').trim();
  const isShown = (el) => {
    if (!el) return false;
    const st = window.getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const alerts = [];
  for (const el of document.querySelectorAll('[role="alert"], [aria-live="assertive"]')) {
    if (!isShown(el)) continue;
    const txt = clean(el.innerText || el.textContent).slice(0, 120);
    if (txt && !alerts.includes(txt)) alerts.push(txt);
    if (alerts.length >= 3) break;
  }
  const invalid = [];
  for (const el of document.querySelectorAll('input:invalid, textarea:invalid, select:invalid')) {
    if (!isShown(el)) continue;
    const label = clean(el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.labels?.[0]?.textContent || el.name || '').slice(0, 45);
    if (/^(cargo|lugar|buscar)/i.test(label)) continue;
    const msg = clean(el.validationMessage || '').slice(0, 70);
    const entry = label && msg ? `${label}: ${msg}` : (msg || label);
    if (entry && !invalid.includes(entry)) invalid.push(entry);
    if (invalid.length >= 3) break;
  }
  const activeModalEl = [...document.querySelectorAll('dialog[open], [aria-modal="true"], [role="dialog"]')]
    .find((el) => isShown(el) && el.getBoundingClientRect().height >= 160) || null;
  const modalOpen = Boolean(activeModalEl);
  const checkedSig = [...document.querySelectorAll('input[type="radio"], input[type="checkbox"], [role="radio"], [role="checkbox"]')]
    .slice(0, 60)
    .map((c) => {
      if (c.tagName === 'INPUT') return c.checked ? '1' : '0';
      return c.getAttribute('aria-checked') === 'true' ? '1' : '0';
    })
    .join('');
  const missingInModal = [];
  if (activeModalEl) {
    const seenGroups = new Set();
    for (const r of activeModalEl.querySelectorAll('input[type="radio"][name]')) {
      const gName = r.getAttribute('name');
      if (!gName || seenGroups.has(gName)) continue;
      seenGroups.add(gName);
      const group = [...activeModalEl.querySelectorAll(`input[type="radio"][name="${CSS.escape(gName)}"]`)];
      if (!group.some((item) => item.checked)) {
        const container = r.closest('fieldset, [role="radiogroup"], div');
        const label = clean(container?.querySelector('legend, label, p, h4, strong')?.textContent || gName).slice(0, 55);
        if (label && !missingInModal.includes(label)) missingInModal.push(label);
      }
      if (missingInModal.length >= 2) break;
    }
  }
  return { href: window.location.href, modalOpen, alerts, invalid, checkedSig, missingInModal };
}

function isRefAliveInMain(ref) {
  const findByRef = (root, refStr) => {
    const direct = root.querySelector?.(`[data-submitt-ref="${refStr}"]`);
    if (direct) return direct;
    for (const host of root.querySelectorAll?.('*') || []) {
      if (host.shadowRoot) {
        const hit = findByRef(host.shadowRoot, refStr);
        if (hit) return hit;
      }
    }
    return null;
  };
  const el = findByRef(document, String(ref));
  if (!el || !el.isConnected || el.disabled) return false;
  const st = window.getComputedStyle(el);
  if (st.display === 'none' || st.visibility === 'hidden') return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

function pushSkippedRemaining(actionList, startIdx, receipts) {
  for (let j = startIdx; j < actionList.length; j++) {
    receipts.push({ op: actionList[j]?.op, ref: actionList[j]?.ref, ok: false, skipped: true, note: 'dom_changed_after_action' });
  }
}

export async function executeAgentActions(tabId, actions = [], refs = {}, sendToTabSafe) {
  const [beforeSnap, beforeFacts] = await Promise.all([
    sendToTabSafe(tabId, { type: MSG_TYPES.getPageSnapshot }),
    runInTopMainFrame(tabId, collectValidationFactsInMain, [])
  ]);
  const beforeDigest = beforeSnap?.digest || {};
  const vw = beforeSnap?.innerWidth || 1280;
  const vh = beforeSnap?.innerHeight || 720;

  const receipts = [];
  let scrollMoved = false;
  let spawnedTab = null;
  const onCreatedTab = (newTab) => {
    if (newTab?.openerTabId === tabId && !spawnedTab) {
      spawnedTab = newTab;
    }
  };
  chrome.tabs.onCreated.addListener(onCreatedTab);

  try {
    const actionList = actions || [];
    for (let idx = 0; idx < actionList.length; idx++) {
      const act = actionList[idx];
      const op = String(act?.op || '').toLowerCase();

      if (op === 'scroll') {
        const scrollRes = await runInTopMainFrame(tabId, performScrollInMain, [act.direction || 'down', vw, vh]);
        if (scrollRes?.scrolled) scrollMoved = true;
        await sleep(220);
        receipts.push({ op, ok: true, note: act.direction || 'down' });
        continue;
      }

      if (op === 'wait') {
        const ms = Math.min(2500, Math.max(200, Number(act.ms || 700)));
        await sleep(ms);
        receipts.push({ op, ok: true, note: `${ms}ms` });
        continue;
      }

      if (op === 'key') {
        const keyName = String(act.key || 'Enter');
        await runInTopMainFrame(tabId, dispatchKeyInMain, [keyName]);
        await sleep(200);
        receipts.push({ op, ok: true, key: keyName });
        continue;
      }

      const target = refs?.[act.ref] || refs?.[String(act.ref)];
      if (!target) {
        receipts.push({ op, ref: act.ref, ok: false, note: 'ref_not_found' });
        continue;
      }

      if (op === 'select') {
        await sleep(240 + Math.floor(Math.random() * 340));
        const res = await dispatchElementAction(tabId, 'select', target, { option: act.option ?? act.text ?? '' });
        await sleep(220 + Math.floor(Math.random() * 240));
        receipts.push({ op, ref: act.ref, ok: res.ok, readBack: res.readBack });
      } else if (op === 'type') {
        await sleep(260 + Math.floor(Math.random() * 420));
        const res = await dispatchElementAction(tabId, 'type', target, { text: act.text ?? '' });
        await sleep(180 + Math.floor(Math.random() * 260));
        receipts.push({ op, ref: act.ref, ok: res.ok, readBack: res.readBack });
        continue;
      } else if (op === 'click') {
        await sleep(280 + Math.floor(Math.random() * 420));
        const res = await dispatchElementAction(tabId, 'click', target, {});
        await sleep(260 + Math.floor(Math.random() * 220));
        receipts.push({ op, ref: act.ref, ok: res.ok, stateChanged: Boolean(res.stateChanged), readBack: res.readBack });
      }

      if (idx < actionList.length - 1 && (op === 'click' || op === 'select')) {
        if (spawnedTab?.id) {
          pushSkippedRemaining(actionList, idx + 1, receipts);
          break;
        }
        const nextAct = actionList[idx + 1];
        const midFacts = await runInTopMainFrame(tabId, collectValidationFactsInMain, []);
        const urlMoved = Boolean(midFacts?.href && beforeFacts?.href && midFacts.href !== beforeFacts.href);
        const modalNewlyOpened = Boolean(midFacts?.modalOpen && beforeFacts && !beforeFacts.modalOpen);
        let nextRefDead = false;
        if (!urlMoved && !modalNewlyOpened && nextAct?.ref !== undefined && nextAct?.ref !== null) {
          const aliveRes = await runInAllMainFrames(tabId, isRefAliveInMain, [nextAct.ref]);
          nextRefDead = Array.isArray(aliveRes) && aliveRes.length > 0 && !aliveRes.some((r) => r?.result === true);
        }
        if (urlMoved || modalNewlyOpened || nextRefDead) {
          pushSkippedRemaining(actionList, idx + 1, receipts);
          break;
        }
      }
    }

    if (spawnedTab?.id) {
      await sleep(300);
      const latestChild = await chrome.tabs.get(spawnedTab.id).catch(() => spawnedTab);
      const nextUrl = latestChild?.pendingUrl || latestChild?.url || spawnedTab.pendingUrl || spawnedTab.url;
      await chrome.tabs.remove(spawnedTab.id).catch(() => {});
      if (nextUrl && /^https?:\/\//i.test(nextUrl)) {
        await chrome.tabs.update(tabId, { url: nextUrl, active: true }).catch(() => {});
        await sleep(1600);
      }
    }
  } finally {
    chrome.tabs.onCreated.removeListener(onCreatedTab);
  }

  const settleTimeoutMs = (actions || []).some((a) => a.op === 'click') ? 1800 : 900;
  let afterSnap = beforeSnap;
  const start = Date.now();
  while (Date.now() - start < settleTimeoutMs) {
    await sleep(140);
    afterSnap = await sendToTabSafe(tabId, { type: MSG_TYPES.getPageSnapshot }).catch(() => afterSnap);
    const ad = afterSnap?.digest;
    if (ad && (ad.fullUrl !== beforeDigest.fullUrl || ad.textHash !== beforeDigest.textHash)) {
      await sleep(160);
      afterSnap = await sendToTabSafe(tabId, { type: MSG_TYPES.getPageSnapshot }).catch(() => afterSnap);
      break;
    }
  }

  const afterFacts = await runInTopMainFrame(tabId, collectValidationFactsInMain, []);
  const urlChanged = afterDigest.fullUrl !== beforeDigest.fullUrl;
  const contentChanged = afterDigest.textHash !== beforeDigest.textHash;
  const stateChanged = Boolean(
    receipts.some((r) => r.stateChanged)
    || (beforeFacts?.checkedSig && afterFacts?.checkedSig && beforeFacts.checkedSig !== afterFacts.checkedSig)
  );
  const newAlerts = (afterFacts?.alerts || [])
    .filter((a) => !(beforeFacts?.alerts || []).includes(a))
    .map((a) => `alert: ${a}`);
  const newInvalid = (afterFacts?.invalid || [])
    .filter((v) => !(beforeFacts?.invalid || []).includes(v))
    .map((v) => `validation: ${v}`);
  const noVisibleProgressOnClick = !urlChanged && !contentChanged && !stateChanged && (actions || []).some((a) => a.op === 'click');
  const missingHints = noVisibleProgressOnClick
    ? (afterFacts?.missingInModal || []).map((m) => `sin responder: ${m}`)
    : [];
  const validationHints = [...newAlerts, ...newInvalid, ...missingHints].slice(0, 3);

  return {
    ok: receipts.some((r) => r.ok),
    receipts,
    evidence: {
      urlChanged,
      contentChanged,
      stateChanged,
      scrollChanged: Boolean(scrollMoved),
      beforeUrl: beforeDigest.url || '',
      afterUrl: afterDigest.url || '',
      ...(validationHints.length ? { validationHints } : {})
    }
  };
}
