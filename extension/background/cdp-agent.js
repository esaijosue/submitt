import { MSG_TYPES } from '../shared/constants.js';

const INTERACTIVE_ROLES = new Set([
  'button',
  'link',
  'textbox',
  'searchbox',
  'combobox',
  'listbox',
  'option',
  'radio',
  'checkbox',
  'switch',
  'spinbutton',
  'tab',
  'menuitem'
]);

const TEXT_ROLES = new Set(['heading', 'StaticText', 'alert', 'status', 'dialog']);
const MAX_REFS = 55;
const MAX_OUTLINE_CHARS = 6800;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function quadArea(q) {
  if (!Array.isArray(q) || q.length < 8) return 0;
  let area = 0;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    area += q[i * 2] * q[j * 2 + 1] - q[j * 2] * q[i * 2 + 1];
  }
  return Math.abs(area) / 2;
}

function quadRect(q) {
  const xs = [q[0], q[2], q[4], q[6]];
  const ys = [q[1], q[3], q[5], q[7]];
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const w = maxX - minX;
  const h = maxY - minY;
  return {
    x: Math.round(minX + w / 2),
    y: Math.round(minY + h / 2),
    w: Math.round(w),
    h: Math.round(h)
  };
}

function axProp(node, propName) {
  const hit = (node.properties || []).find((p) => p.name === propName);
  return hit?.value?.value;
}

function axText(val) {
  if (!val) return '';
  if (typeof val === 'string') return val.replace(/\s+/g, ' ').trim();
  if (typeof val === 'object' && 'value' in val) return String(val.value || '').replace(/\s+/g, ' ').trim();
  return '';
}

export async function withCdpSession(tabId, fn) {
  const debuggee = { tabId };
  await chrome.debugger.detach(debuggee).catch(() => {});
  await chrome.debugger.attach(debuggee, '1.3');
  try {
    const cdp = (method, params = {}) => chrome.debugger.sendCommand(debuggee, method, params);
    await Promise.all([cdp('DOM.enable'), cdp('Accessibility.enable')]);
    return await fn(cdp);
  } finally {
    await chrome.debugger.detach(debuggee).catch(() => {});
  }
}

async function resolveVisibleRectForBackendNode(cdp, backendDOMNodeId, vw, vh) {
  if (!backendDOMNodeId) return null;
  try {
    const { quads } = await cdp('DOM.getContentQuads', { backendDOMNodeId });
    const q = (quads || []).find((cand) => quadArea(cand) > 36);
    if (!q) return null;
    const rect = quadRect(q);
    if (rect.w < 10 || rect.h < 10) return null;
    if (rect.y + rect.h / 2 < 0 || rect.y - rect.h / 2 > vh) return null;
    if (rect.x + rect.w / 2 < 0 || rect.x - rect.w / 2 > vw) return null;
    return rect;
  } catch {
    return null;
  }
}

export async function observeTab(tabId, sendToTabSafe) {
  const tab = await chrome.tabs.get(tabId);
  if (!tab.active) {
    await chrome.tabs.update(tab.id, { active: true });
  }

  const pageSnap = await sendToTabSafe(tabId, { type: MSG_TYPES.getPageSnapshot });
  const viewportW = pageSnap?.innerWidth || 1280;
  const viewportH = pageSnap?.innerHeight || 720;

  const { outlineText, refsMap, boxes } = await withCdpSession(tabId, async (cdp) => {
    const { nodes = [] } = await cdp('Accessibility.getFullAXTree', {});
    const nodeById = new Map(nodes.map((n) => [n.nodeId, n]));

    const lines = [];
    const interactiveCandidates = [];
    let lastTextLine = '';

    const visit = (nodeId, inHeaderOrNav = false) => {
      const node = nodeById.get(nodeId);
      if (!node || node.ignored) {
        for (const childId of node?.childIds || []) visit(childId, inHeaderOrNav);
        return;
      }

      const role = axText(node.role);
      const name = axText(node.name);
      const value = axText(node.value);
      const placeholder = String(axProp(node, 'placeholder') || '').trim();
      const disabled = Boolean(axProp(node, 'disabled'));
      const isNavLandmark = role === 'banner' || role === 'navigation' || role === 'contentinfo';
      const skipNoise = inHeaderOrNav || isNavLandmark;

      if (INTERACTIVE_ROLES.has(role) && !disabled && !skipNoise && node.backendDOMNodeId) {
        interactiveCandidates.push({
          nodeId,
          backendDOMNodeId: node.backendDOMNodeId,
          role,
          name: name.slice(0, 90),
          value: value.slice(0, 90),
          placeholder: placeholder.slice(0, 70),
          checked: axProp(node, 'checked'),
          lineIndex: lines.length
        });
        lines.push({ kind: 'ref_slot', candidateIndex: interactiveCandidates.length - 1 });
        // Avoid duplicating inner StaticText inside simple buttons/links/options
        if (['button', 'link', 'option', 'tab', 'menuitem'].includes(role)) return;
      } else if (TEXT_ROLES.has(role) && name && !skipNoise) {
        const clean = name.slice(0, 200);
        if (clean !== lastTextLine) {
          lastTextLine = clean;
          lines.push({ kind: 'text', text: role === 'heading' ? `## ${clean}` : clean });
        }
      }

      for (const childId of node.childIds || []) {
        visit(childId, skipNoise);
      }
    };

    if (nodes.length) visit(nodes[0].nodeId, false);

    // Resolve visible geometry in batches via CDP DOM.getContentQuads
    const resolvedQuads = await Promise.all(
      interactiveCandidates.slice(0, 120).map((cand) =>
        resolveVisibleRectForBackendNode(cdp, cand.backendDOMNodeId, viewportW, viewportH)
      )
    );

    const refsMapLocal = {};
    const boxesLocal = [];
    const candidateRefByIndex = new Map();
    let refCounter = 1;

    for (let i = 0; i < Math.min(interactiveCandidates.length, 120); i++) {
      if (refCounter > MAX_REFS) break;
      const rect = resolvedQuads[i];
      if (!rect) continue;

      const cand = interactiveCandidates[i];
      // Skip oversized container buttons wrapping huge chunks
      if (cand.role === 'button' && rect.h > 140 && rect.w > 420) continue;

      const ref = refCounter++;
      candidateRefByIndex.set(i, ref);
      refsMapLocal[ref] = {
        ref,
        backendDOMNodeId: cand.backendDOMNodeId,
        role: cand.role,
        name: cand.name,
        placeholder: cand.placeholder,
        value: cand.value,
        x: rect.x,
        y: rect.y,
        w: rect.w,
        h: rect.h
      };
      boxesLocal.push({ ref, x: rect.x, y: rect.y, w: rect.w, h: rect.h });
    }

    const renderedLines = [];
    for (const item of lines) {
      if (item.kind === 'text') {
        renderedLines.push(item.text);
      } else {
        const ref = candidateRefByIndex.get(item.candidateIndex);
        if (!ref) continue;
        const r = refsMapLocal[ref];
        const parts = [`[${ref}] ${r.role}`];
        if (r.name) parts.push(`"${r.name}"`);
        if (r.placeholder && r.placeholder !== r.name) parts.push(`placeholder="${r.placeholder}"`);
        if (r.value) parts.push(`val="${r.value}"`);
        renderedLines.push(parts.join(' '));
      }
    }

    return {
      outlineText: renderedLines.join('\n'),
      refsMap: refsMapLocal,
      boxes: boxesLocal
    };
  });

  // Merge icon-only clickable SVG controls in viewport that lack AX interactive nodes
  const scanRes = await sendToTabSafe(tabId, {
    type: MSG_TYPES.paintSom,
    boxes,
    scanExtras: true,
    nextRef: Object.keys(refsMap).length + 1
  });

  const mergedRefs = { ...refsMap };
  let extraLines = '';
  if (Array.isArray(scanRes?.extras) && scanRes.extras.length > 0) {
    const extraParts = [];
    for (const ex of scanRes.extras) {
      if (Object.keys(mergedRefs).length >= MAX_REFS) break;
      mergedRefs[ex.ref] = ex;
      extraParts.push(`[${ex.ref}] ${ex.role} "${ex.name}"`);
    }
    if (extraParts.length) {
      extraLines = `\n--- Controles visuales adicionales ---\n${extraParts.join('\n')}`;
    }
  }

  await sleep(75);
  let dataUrl = '';
  try {
    dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 72 });
  } finally {
    await sendToTabSafe(tabId, { type: MSG_TYPES.clearSom }).catch(() => {});
  }

  const imageBase64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
  const combinedOutline = `${outlineText}${extraLines}`.slice(0, MAX_OUTLINE_CHARS);

  return {
    ok: Boolean(imageBase64),
    imageBase64,
    outlineText: combinedOutline,
    refs: mergedRefs,
    digest: pageSnap?.digest || null
  };
}

async function clickCoords(cdp, x, y, clickCount = 1) {
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount });
}

async function resolvePointForRef(cdp, target) {
  if (target?.backendDOMNodeId) {
    try {
      await cdp('DOM.scrollIntoViewIfNeeded', { backendDOMNodeId: target.backendDOMNodeId });
      await sleep(40);
      const { quads } = await cdp('DOM.getContentQuads', { backendDOMNodeId: target.backendDOMNodeId });
      const q = (quads || []).find((cand) => quadArea(cand) > 9);
      if (q) return quadRect(q);
    } catch {
      // Fallback to observation coords
    }
  }
  return target?.x && target?.y ? { x: target.x, y: target.y } : null;
}

async function readBackNodeValue(cdp, backendDOMNodeId) {
  if (!backendDOMNodeId) return '';
  try {
    const { object } = await cdp('DOM.resolveNode', { backendDOMNodeId });
    if (!object?.objectId) return '';
    const { result } = await cdp('Runtime.callFunctionOn', {
      objectId: object.objectId,
      returnByValue: true,
      functionDeclaration: `function() {
        if ('value' in this && this.value !== undefined) return String(this.value);
        return String(this.textContent || '').trim();
      }`
    });
    return String(result?.value || '').slice(0, 120);
  } catch {
    return '';
  }
}

async function setSelectOrCombobox(cdp, target, optionValue) {
  if (target?.backendDOMNodeId) {
    try {
      const { object } = await cdp('DOM.resolveNode', { backendDOMNodeId: target.backendDOMNodeId });
      if (object?.objectId) {
        const { result } = await cdp('Runtime.callFunctionOn', {
          objectId: object.objectId,
          returnByValue: true,
          arguments: [{ value: String(optionValue || '') }],
          functionDeclaration: `function(targetStr) {
            if (this.tagName !== 'SELECT') return { isSelect: false };
            const norm = targetStr.trim().toLowerCase();
            const opts = [...this.options];
            const match = opts.find(o => o.value.toLowerCase() === norm || o.textContent.trim().toLowerCase() === norm) ||
              opts.find(o => o.textContent.trim().toLowerCase().includes(norm));
            if (!match) return { isSelect: true, ok: false };
            const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
            if (setter) setter.call(this, match.value);
            else this.value = match.value;
            this.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
            this.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
            return { isSelect: true, ok: true, selected: match.textContent.trim() };
          }`
        });
        if (result?.value?.isSelect) {
          return Boolean(result.value.ok);
        }
      }
    } catch {
      // Fall through to click-based combobox selection
    }
  }

  const pt = await resolvePointForRef(cdp, target);
  if (!pt) return false;
  await clickCoords(cdp, pt.x, pt.y, 1);
  await sleep(220);

  const { result } = await cdp('Runtime.evaluate', {
    returnByValue: true,
    expression: `(() => {
      const want = ${JSON.stringify(String(optionValue || '').trim().toLowerCase())};
      const candidates = [...document.querySelectorAll('[role="option"], [role="listbox"] li, [role="listbox"] button, ul li')];
      for (const el of candidates) {
        const rect = el.getBoundingClientRect();
        if (rect.width < 8 || rect.height < 8) continue;
        const txt = (el.innerText || el.textContent || '').trim().toLowerCase();
        if (txt === want || txt.includes(want)) {
          return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
        }
      }
      return null;
    })()`
  });
  if (result?.value?.x && result?.value?.y) {
    await clickCoords(cdp, result.value.x, result.value.y, 1);
    return true;
  }
  return false;
}

export async function executeAgentActions(tabId, actions = [], refs = {}, sendToTabSafe) {
  const beforeSnap = await sendToTabSafe(tabId, { type: MSG_TYPES.getPageSnapshot });
  const beforeDigest = beforeSnap?.digest || {};
  const vw = beforeSnap?.innerWidth || 1280;
  const vh = beforeSnap?.innerHeight || 720;

  const receipts = [];

  await withCdpSession(tabId, async (cdp) => {
    for (const act of actions || []) {
      const op = String(act?.op || '').toLowerCase();

      if (op === 'scroll') {
        const deltaY = act.direction === 'up' ? -560 : 560;
        await cdp('Input.dispatchMouseEvent', {
          type: 'mouseWheel',
          x: Math.round(vw / 2),
          y: Math.round(vh / 2),
          deltaX: 0,
          deltaY
        });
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
        const vkMap = { Enter: 13, Escape: 27, Tab: 9 };
        const vk = vkMap[keyName] || 13;
        await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: keyName, code: keyName, windowsVirtualKeyCode: vk });
        await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: keyName, code: keyName, windowsVirtualKeyCode: vk });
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
        const ok = await setSelectOrCombobox(cdp, target, act.option ?? act.text ?? '');
        await sleep(140);
        receipts.push({ op, ref: act.ref, ok, readBack: await readBackNodeValue(cdp, target.backendDOMNodeId) });
        continue;
      }

      const pt = await resolvePointForRef(cdp, target);
      if (!pt) {
        receipts.push({ op, ref: act.ref, ok: false, note: 'not_visible' });
        continue;
      }

      if (op === 'type') {
        await clickCoords(cdp, pt.x, pt.y, 1);
        await sleep(35);
        await clickCoords(cdp, pt.x, pt.y, 3);
        await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 });
        await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 });
        await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
        await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
        await sleep(25);
        await cdp('Input.insertText', { text: String(act.text ?? '') });
        await sleep(60);
        receipts.push({ op, ref: act.ref, ok: true, readBack: await readBackNodeValue(cdp, target.backendDOMNodeId) });
        continue;
      }

      if (op === 'click') {
        await clickCoords(cdp, pt.x, pt.y, 1);
        await sleep(200);
        receipts.push({ op, ref: act.ref, ok: true });
      }
    }
  });

  // Settle window for SPA navigation / async submission
  let afterSnap = beforeSnap;
  const start = Date.now();
  while (Date.now() - start < 1600) {
    await sleep(220);
    afterSnap = await sendToTabSafe(tabId, { type: MSG_TYPES.getPageSnapshot }).catch(() => afterSnap);
    const ad = afterSnap?.digest;
    if (ad && (ad.fullUrl !== beforeDigest.fullUrl || ad.textDigest !== beforeDigest.textDigest)) {
      await sleep(250);
      afterSnap = await sendToTabSafe(tabId, { type: MSG_TYPES.getPageSnapshot }).catch(() => afterSnap);
      break;
    }
  }

  const afterDigest = afterSnap?.digest || {};
  return {
    ok: receipts.some((r) => r.ok),
    receipts,
    evidence: {
      urlChanged: afterDigest.fullUrl !== beforeDigest.fullUrl,
      contentChanged: afterDigest.textDigest !== beforeDigest.textDigest,
      beforeUrl: beforeDigest.url || '',
      afterUrl: afterDigest.url || ''
    }
  };
}
