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
const MAX_AX_REFS = 65;
const MAX_REFS = 85;
const MAX_OUTLINE_CHARS = 7800;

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
    await Promise.all([
      cdp('DOM.enable'),
      cdp('Accessibility.enable'),
      cdp('Page.enable')
    ]);
    await cdp('DOM.getDocument', { depth: 0 }).catch(() => {});
    return await fn(cdp);
  } finally {
    await chrome.debugger.detach(debuggee).catch(() => {});
  }
}

async function resolveVisibleRectForBackendNode(cdp, backendNodeId, vw, vh) {
  if (!backendNodeId) return null;
  try {
    const { quads } = await cdp('DOM.getContentQuads', { backendNodeId });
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

  return withCdpSession(tabId, async (cdp) => {
    const axTrees = [await cdp('Accessibility.getFullAXTree', {})];
    try {
      const { frameTree } = await cdp('Page.getFrameTree', {});
      const childFrameIds = [];
      const collectFrames = (tree) => {
        for (const child of tree?.childFrames || []) {
          if (child?.frame?.id) childFrameIds.push(child.frame.id);
          collectFrames(child);
        }
      };
      collectFrames(frameTree);
      for (const fId of childFrameIds.slice(0, 6)) {
        try {
          axTrees.push(await cdp('Accessibility.getFullAXTree', { frameId: fId }));
        } catch {
          // Cross-origin frame handled by DOM/iframe scanner where accessible
        }
      }
    } catch {
      // Page.getFrameTree optional
    }

    const lines = [];
    const interactiveCandidates = [];
    let lastTextLine = '';

    for (const axRes of axTrees) {
      const nodes = axRes?.nodes || [];
      if (!nodes.length) continue;
      const nodeById = new Map(nodes.map((n) => [n.nodeId, n]));

      const visit = (nodeId, inNavChrome = false) => {
        const node = nodeById.get(nodeId);
        if (!node || node.ignored) {
          for (const childId of node?.childIds || []) visit(childId, inNavChrome);
          return;
        }

        const role = axText(node.role);
        const name = axText(node.name);
        const value = axText(node.value);
        const placeholder = String(axProp(node, 'placeholder') || '').trim();
        const disabled = Boolean(axProp(node, 'disabled'));
        const isFormControl = ['textbox', 'searchbox', 'combobox', 'listbox', 'radio', 'checkbox', 'switch', 'spinbutton'].includes(role);
        const isNav = role === 'navigation';
        const skipCurrent = inNavChrome && !isFormControl;

        if (INTERACTIVE_ROLES.has(role) && !disabled && !skipCurrent && node.backendDOMNodeId) {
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
          if (['button', 'link', 'option', 'tab', 'menuitem'].includes(role)) return;
        } else if (TEXT_ROLES.has(role) && name && !inNavChrome) {
          const clean = name.slice(0, 200);
          if (clean !== lastTextLine) {
            lastTextLine = clean;
            lines.push({ kind: 'text', text: role === 'heading' ? `## ${clean}` : clean });
          }
        }

        for (const childId of node.childIds || []) {
          visit(childId, inNavChrome || isNav);
        }
      };

      visit(nodes[0].nodeId, false);
    }

    const tier1 = [];
    const tier2 = [];
    interactiveCandidates.forEach((cand, idx) => {
      if (cand.role === 'link' || cand.role === 'menuitem' || cand.role === 'tab') {
        tier2.push(idx);
      } else {
        tier1.push(idx);
      }
    });
    const probeIndices = [...tier1, ...tier2].slice(0, 180);
    const resolvedByIdx = new Map();
    const resolvedQuads = await Promise.all(
      probeIndices.map((idx) =>
        resolveVisibleRectForBackendNode(cdp, interactiveCandidates[idx].backendDOMNodeId, viewportW, viewportH)
      )
    );
    probeIndices.forEach((origIdx, pos) => {
      if (resolvedQuads[pos]) resolvedByIdx.set(origIdx, resolvedQuads[pos]);
    });

    const refsMap = {};
    const boxes = [];
    const candidateRefByIndex = new Map();
    let refCounter = 1;

    for (const i of probeIndices) {
      if (refCounter > MAX_AX_REFS) break;
      const rect = resolvedByIdx.get(i);
      if (!rect) continue;

      const cand = interactiveCandidates[i];
      if (cand.role === 'button' && rect.h > 140 && rect.w > 420) continue;

      const ref = refCounter++;
      candidateRefByIndex.set(i, ref);
      refsMap[ref] = {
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
      boxes.push({ ref, role: cand.role, x: rect.x, y: rect.y, w: rect.w, h: rect.h });
    }

    const renderedLines = [];
    for (const item of lines) {
      if (item.kind === 'text') {
        renderedLines.push(item.text);
      } else {
        const ref = candidateRefByIndex.get(item.candidateIndex);
        if (!ref) continue;
        const r = refsMap[ref];
        const parts = [`[${ref}] ${r.role}`];
        if (r.name) parts.push(`"${r.name}"`);
        if (r.placeholder && r.placeholder !== r.name) parts.push(`placeholder="${r.placeholder}"`);
        if (r.value) parts.push(`val="${r.value}"`);
        renderedLines.push(parts.join(' '));
      }
    }

    const scanRes = await sendToTabSafe(tabId, {
      type: MSG_TYPES.paintSom,
      boxes,
      scanExtras: true,
      nextRef: Object.keys(refsMap).length + 1
    });

    if (Array.isArray(scanRes?.selectOptionsByCenter) && scanRes.selectOptionsByCenter.length > 0) {
      for (const r of Object.values(refsMap)) {
        const matchSel = scanRes.selectOptionsByCenter.find((s) => Math.abs(s.x - r.x) <= 24 && Math.abs(s.y - r.y) <= 24);
        if (matchSel) {
          r.options = matchSel.options;
        }
      }
    }

    let extraLines = '';
    if (Array.isArray(scanRes?.extras) && scanRes.extras.length > 0) {
      const extraParts = [];
      for (const ex of scanRes.extras) {
        if (Object.keys(refsMap).length >= MAX_REFS) break;
        let backendNodeId = null;
        try {
          const hit = await cdp('DOM.getNodeForLocation', { x: Math.round(ex.x), y: Math.round(ex.y) });
          backendNodeId = hit?.backendNodeId || null;
        } catch {
          // Keep viewport coordinate fallback
        }
        refsMap[ex.ref] = { ...ex, backendDOMNodeId: backendNodeId };
        const extraLabel = ex.name ? `"${ex.name}"` : '';
        const extraPh = ex.placeholder && ex.placeholder !== ex.name ? ` placeholder="${ex.placeholder}"` : '';
        const extraVal = ex.value ? ` val="${ex.value}"` : '';
        const extraOpts = Array.isArray(ex.options) && ex.options.length ? ` options=${JSON.stringify(ex.options)}` : '';
        extraParts.push(`[${ex.ref}] ${ex.role} ${extraLabel}${extraPh}${extraVal}${extraOpts}`.trim());
      }
      if (extraParts.length) {
        extraLines = `\n--- Controles adicionales en pantalla ---\n${extraParts.join('\n')}`;
      }
    }

    let imageBase64 = '';
    try {
      await sleep(50);
      const shot = await cdp('Page.captureScreenshot', { format: 'jpeg', quality: 70 });
      imageBase64 = shot?.data || '';
    } catch {
      const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 70 }).catch(() => '');
      imageBase64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
    } finally {
      await sendToTabSafe(tabId, { type: MSG_TYPES.clearSom }).catch(() => {});
    }

    const axTextJoined = renderedLines.join('\n');
    const baseText = axTextJoined.length >= 250
      ? axTextJoined
      : `${axTextJoined}\n${pageSnap?.digest?.textDigest || ''}`.trim();
    const combinedOutline = `${baseText}${extraLines}`.slice(0, MAX_OUTLINE_CHARS);

    return {
      ok: Boolean(imageBase64),
      imageBase64,
      outlineText: combinedOutline,
      refs: refsMap,
      digest: pageSnap?.digest || null
    };
  });
}

async function clickCoords(cdp, x, y, clickCount = 1) {
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount });
}

async function resolvePointForRef(cdp, target, vw = 1280, vh = 720) {
  if (target?.backendDOMNodeId) {
    try {
      const alreadyInView =
        target?.x && target?.y &&
        target.x >= 12 && target.x <= vw - 12 &&
        target.y >= 12 && target.y <= vh - 12;
      if (!alreadyInView) {
        await cdp('DOM.scrollIntoViewIfNeeded', { backendNodeId: target.backendDOMNodeId });
        await sleep(80);
      }
      const { quads } = await cdp('DOM.getContentQuads', { backendNodeId: target.backendDOMNodeId });
      const q = (quads || []).find((cand) => quadArea(cand) > 9);
      if (q) return quadRect(q);
    } catch {
      // Fallback to observation coords
    }
  }
  return target?.x && target?.y ? { x: target.x, y: target.y } : null;
}

async function readBackNodeValue(cdp, backendNodeId) {
  if (!backendNodeId) return '';
  try {
    const { object } = await cdp('DOM.resolveNode', { backendNodeId });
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
      const { object } = await cdp('DOM.resolveNode', { backendNodeId: target.backendDOMNodeId });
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
  let spawnedTab = null;
  const onCreatedTab = (newTab) => {
    if (newTab?.openerTabId === tabId && !spawnedTab) {
      spawnedTab = newTab;
    }
  };
  chrome.tabs.onCreated.addListener(onCreatedTab);

  try {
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

        const pt = await resolvePointForRef(cdp, target, vw, vh);
        if (!pt) {
          receipts.push({ op, ref: act.ref, ok: false, note: 'not_visible' });
          continue;
        }

        if (op === 'type') {
          const strVal = String(act.text ?? '');
          await clickCoords(cdp, pt.x, pt.y, 1);
          if (target.backendDOMNodeId) {
            await cdp('DOM.focus', { backendNodeId: target.backendDOMNodeId }).catch(() => {});
          }
          await sleep(35);
          await clickCoords(cdp, pt.x, pt.y, 3);
          if (target.backendDOMNodeId) {
            await cdp('DOM.focus', { backendNodeId: target.backendDOMNodeId }).catch(() => {});
          }
          await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 });
          await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 });
          await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
          await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
          await sleep(25);
          await cdp('Input.insertText', { text: strVal });
          await sleep(60);
          let readBack = await readBackNodeValue(cdp, target.backendDOMNodeId);

          // React / masked controlled inputs fallback in MAIN world if readBack didn't update
          if (target.backendDOMNodeId && strVal && !readBack.includes(strVal.slice(0, 6))) {
            try {
              const { object } = await cdp('DOM.resolveNode', { backendNodeId: target.backendDOMNodeId });
              if (object?.objectId) {
                await cdp('Runtime.callFunctionOn', {
                  objectId: object.objectId,
                  returnByValue: true,
                  arguments: [{ value: strVal }],
                  functionDeclaration: `function(val) {
                    this.focus?.();
                    if (this.isContentEditable) {
                      this.textContent = val;
                    } else {
                      const proto = this.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
                      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
                      if (this._valueTracker) this._valueTracker.setValue('');
                      if (setter) setter.call(this, val);
                      else this.value = val;
                    }
                    this.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
                    this.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
                  }`
                });
                readBack = await readBackNodeValue(cdp, target.backendDOMNodeId);
              }
            } catch {
              // Keep best-effort readBack
            }
          }
          receipts.push({ op, ref: act.ref, ok: true, readBack });
          continue;
        }

        if (op === 'click') {
          if (target.backendDOMNodeId) {
            try {
              const { object } = await cdp('DOM.resolveNode', { backendNodeId: target.backendDOMNodeId });
              if (object?.objectId) {
                await cdp('Runtime.callFunctionOn', {
                  objectId: object.objectId,
                  returnByValue: true,
                  functionDeclaration: `function() {
                    if (this.tagName === 'A' && this.getAttribute('target') === '_blank') {
                      this.removeAttribute('target');
                    }
                  }`
                });
              }
            } catch {
              // Ignore target="_blank" rewrite failure; child-tab interceptor handles fallback
            }
          }
          await clickCoords(cdp, pt.x, pt.y, 1);
          if (act.forceJsClick && target.backendDOMNodeId) {
            try {
              const { object } = await cdp('DOM.resolveNode', { backendNodeId: target.backendDOMNodeId });
              if (object?.objectId) {
                await cdp('Runtime.callFunctionOn', {
                  objectId: object.objectId,
                  returnByValue: true,
                  functionDeclaration: `function() {
                    this.focus?.();
                    this.click?.();
                    return true;
                  }`
                });
              }
            } catch {
              // Hardware click already dispatched
            }
          }
          await sleep(220);
          receipts.push({ op, ref: act.ref, ok: true });
        }
      }
    });

    // If click spawned a child tab (e.g. target="_blank" / window.open), redirect original tab cleanly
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

  // Settling window allowing AJAX submits (e.g. Postularme / Enviar mi CV) to transition before hashing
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

  const afterDigest = afterSnap?.digest || {};
  return {
    ok: receipts.some((r) => r.ok),
    receipts,
    evidence: {
      urlChanged: afterDigest.fullUrl !== beforeDigest.fullUrl,
      contentChanged: afterDigest.textHash !== beforeDigest.textHash,
      beforeUrl: beforeDigest.url || '',
      afterUrl: afterDigest.url || ''
    }
  };
}
