import { LIMITS } from '../shared/constants.js';
import { SP_COPY } from '../shared/copy.es.js';
import { escapeHtml } from '../shared/dom-utils.js';
import { els } from './state.js';

export function clearFeedCards() {
  els.feedContainer.innerHTML = '';
}

export function clearTransientCards() {
  els.feedContainer
    .querySelectorAll('.step-card[data-transient="1"]')
    .forEach((el) => el.remove());
}

export function clearPendingApprovalCards() {
  els.feedContainer
    .querySelectorAll('.step-card[data-active-approval="1"], .step-card[data-transient="1"]')
    .forEach((el) => el.remove());
}

function attachDismissButton(headEl, card) {
  if (!headEl || headEl.querySelector('.feed-dismiss-btn')) return;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'feed-dismiss-btn';
  btn.textContent = '×';
  btn.title = SP_COPY.common.dismissBtn;
  btn.setAttribute('aria-label', SP_COPY.common.dismissBtn);
  btn.addEventListener('click', () => card.remove());
  headEl.appendChild(btn);
}

function attachRetryButton(card, onRetry) {
  if (!card || typeof onRetry !== 'function' || card.querySelector('.feed-retry-btn')) return;
  const row = document.createElement('div');
  row.className = 'row top-gap';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn btn-ghost w-full feed-retry-btn';
  btn.textContent = SP_COPY.apply.retryBtn;
  btn.addEventListener('click', () => {
    if (btn.disabled) return;
    btn.disabled = true;
    card.remove();
    onRetry();
  });
  row.appendChild(btn);
  card.appendChild(row);
}

export function appendFeedCard({ title, bodyHtml, tone = 'neutral', transient = false, onRetry = null }) {
  const card = document.createElement('div');
  card.className = `step-card ${tone}`;
  if (transient) card.dataset.transient = '1';
  card.innerHTML = `<div class="step-head"><span>${escapeHtml(title)}</span></div><div>${bodyHtml}</div>`;
  if (!transient) {
    attachDismissButton(card.querySelector('.step-head'), card);
  }
  attachRetryButton(card, onRetry);
  els.feedContainer.prepend(card);

  while (els.feedContainer.children.length > LIMITS.maxFeedCards) {
    els.feedContainer.lastElementChild?.remove();
  }
  return card;
}

export function createAgentProgressCard({ onRetry = null } = {}) {
  clearPendingApprovalCards();
  const card = document.createElement('div');
  card.className = 'step-card';
  card.dataset.activeApproval = '1';
  card.innerHTML = `
    <div class="step-head">
      <span class="agent-step-title">${escapeHtml(SP_COPY.apply.agentRunningTitle)}</span>
    </div>
    <p class="small agent-step-body">${escapeHtml(SP_COPY.apply.agentStartingBody)}</p>
  `;
  const titleEl = card.querySelector('.agent-step-title');
  const bodyEl = card.querySelector('.agent-step-body');
  let paused = false;
  let lastRunningTitle = SP_COPY.apply.agentRunningTitle;
  let lastRunningBody = SP_COPY.apply.agentStartingBody;

  const setPausedUi = (nextPaused) => {
    paused = Boolean(nextPaused);
    card.className = paused ? 'step-card warn' : 'step-card';
    if (paused) {
      titleEl.textContent = SP_COPY.apply.agentPausedTitle;
      bodyEl.textContent = SP_COPY.apply.agentPausedBody;
    } else {
      titleEl.textContent = lastRunningTitle;
      bodyEl.textContent = lastRunningBody;
    }
  };

  els.feedContainer.prepend(card);
  while (els.feedContainer.children.length > LIMITS.maxFeedCards) {
    els.feedContainer.lastElementChild?.remove();
  }

  return {
    card,
    setHidden(hidden) {
      card.classList.toggle('hidden', Boolean(hidden));
    },
    setPausedUi(nextPaused) {
      setPausedUi(nextPaused);
    },
    setProgress(title, text) {
      lastRunningTitle = title;
      lastRunningBody = text;
      if (paused) return;
      titleEl.textContent = title;
      bodyEl.textContent = text;
    },
    finish(title, text, tone = 'ok', opts = {}) {
      delete card.dataset.activeApproval;
      card.className = `step-card ${tone}`;
      titleEl.textContent = title;
      bodyEl.textContent = text;
      attachDismissButton(card.querySelector('.step-head'), card);
      if (opts?.canRetry) {
        attachRetryButton(card, onRetry);
      }
    }
  };
}

function bindAbortSettlement(card, signal, onAbortResolve) {
  if (!signal) return () => {};
  const handler = () => {
    card.remove();
    onAbortResolve();
  };
  if (signal.aborted) {
    queueMicrotask(handler);
    return () => {};
  }
  signal.addEventListener('abort', handler, { once: true });
  return () => signal.removeEventListener('abort', handler);
}

export function promptAgentUserInput({ question, reason, suggestedValue = '', signal = null }) {
  return new Promise((resolve) => {
    clearTransientCards();
    const card = document.createElement('div');
    card.className = 'step-card warn';
    card.dataset.transient = '1';
    card.innerHTML = `
      <div class="step-head"><span>${escapeHtml(SP_COPY.apply.agentAskTitle)}</span></div>
      <div class="qa-item">
        <div class="qa-label">${escapeHtml(question)}</div>
        <textarea rows="2" class="qa-input agent-user-input" placeholder="${escapeHtml(SP_COPY.apply.confirmPlaceholder)}">${escapeHtml(suggestedValue)}</textarea>
        <div class="qa-reason">${escapeHtml(reason || '')}</div>
      </div>
      <div class="row top-gap">
        <button type="button" class="btn btn-primary flex-1 agent-continue-btn">${SP_COPY.apply.agentAskContinueBtn}</button>
        <button type="button" class="btn btn-ghost agent-skip-btn">${SP_COPY.apply.skipBtn}</button>
      </div>
    `;

    const inputEl = card.querySelector('.agent-user-input');
    const contBtn = card.querySelector('.agent-continue-btn');
    const skipBtn = card.querySelector('.agent-skip-btn');
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      detachAbort();
      card.remove();
      resolve(result);
    };
    const detachAbort = bindAbortSettlement(card, signal, () => finish({ action: 'skip', value: '' }));

    contBtn.addEventListener('click', () => {
      const val = String(inputEl.value || '').trim();
      if (!val) {
        inputEl.focus();
        return;
      }
      finish({ action: 'answer', value: val });
    });

    skipBtn.addEventListener('click', () => finish({ action: 'skip', value: '' }));

    els.feedContainer.prepend(card);
    inputEl.focus();
  });
}

export function promptAgentBlocked({ reason, signal = null }) {
  return new Promise((resolve) => {
    clearTransientCards();
    const card = document.createElement('div');
    card.className = 'step-card warn';
    card.dataset.transient = '1';
    card.innerHTML = `
      <div class="step-head"><span>${escapeHtml(SP_COPY.apply.agentBlockedTitle)}</span></div>
      <p class="small">${escapeHtml(reason)}</p>
      <div class="row top-gap">
        <button type="button" class="btn btn-primary flex-1 agent-resume-btn">${SP_COPY.apply.agentResumeBtn}</button>
        <button type="button" class="btn btn-ghost agent-cancel-btn">${SP_COPY.apply.skipBtn}</button>
      </div>
    `;

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      detachAbort();
      card.remove();
      resolve(result);
    };
    const detachAbort = bindAbortSettlement(card, signal, () => finish('cancel'));

    card.querySelector('.agent-resume-btn').addEventListener('click', () => finish('resume'));
    card.querySelector('.agent-cancel-btn').addEventListener('click', () => finish('cancel'));

    els.feedContainer.prepend(card);
  });
}

export function promptConfirmSubmit({ summary = '', title = '', signal = null }) {
  return new Promise((resolve) => {
    clearTransientCards();
    const card = document.createElement('div');
    card.className = 'step-card warn';
    card.dataset.transient = '1';
    card.innerHTML = `
      <div class="step-head"><span>${escapeHtml(SP_COPY.apply.confirmSubmitTitle)}</span></div>
      <p class="small">${escapeHtml(summary || title || SP_COPY.apply.confirmSubmitBody)}</p>
      <div class="row top-gap">
        <button type="button" class="btn btn-primary flex-1 agent-confirm-send-btn">${SP_COPY.apply.confirmSubmitBtn}</button>
        <button type="button" class="btn btn-ghost agent-confirm-cancel-btn">${SP_COPY.apply.agentCancelBtn}</button>
      </div>
    `;

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      detachAbort();
      card.remove();
      resolve(result);
    };
    const detachAbort = bindAbortSettlement(card, signal, () => finish('cancel'));

    card.querySelector('.agent-confirm-send-btn').addEventListener('click', () => finish('confirm'));
    card.querySelector('.agent-confirm-cancel-btn').addEventListener('click', () => finish('cancel'));

    els.feedContainer.prepend(card);
  });
}

export function appendNextPageCard({ onContinue }) {
  const card = document.createElement('div');
  card.className = 'step-card';
  card.dataset.activeApproval = '1';
  clearPendingApprovalCards();
  card.innerHTML = `
    <div class="step-head"><span>${SP_COPY.batch.nextPageTitle}</span></div>
    <p class="small">${SP_COPY.batch.nextPageBody}</p>
    <div class="row top-gap">
      <button type="button" class="btn btn-primary w-full next-page-btn">${SP_COPY.batch.nextPageBtn}</button>
    </div>
  `;
  const btn = card.querySelector('.next-page-btn');
  btn.addEventListener('click', () => {
    btn.disabled = true;
    card.remove();
    onContinue?.();
  });
  els.feedContainer.prepend(card);
  return card;
}

export function appendCwsReviewCard({ onRate, onDismiss }) {
  if (!els.feedContainer || els.feedContainer.querySelector('[data-cws-review="1"]')) return null;
  const card = document.createElement('div');
  card.className = 'step-card';
  card.dataset.cwsReview = '1';
  card.innerHTML = `
    <div class="step-head"><span>${escapeHtml(SP_COPY.apply.reviewPromptTitle)}</span></div>
    <p class="small">${escapeHtml(SP_COPY.apply.reviewPromptBody)}</p>
    <div class="row top-gap">
      <button type="button" class="btn btn-primary flex-1 cws-rate-btn">${escapeHtml(SP_COPY.apply.reviewPromptRateBtn)}</button>
      <button type="button" class="btn btn-ghost cws-later-btn">${escapeHtml(SP_COPY.apply.reviewPromptLaterBtn)}</button>
    </div>
  `;
  card.querySelector('.cws-rate-btn')?.addEventListener('click', () => {
    card.remove();
    onRate?.();
  });
  card.querySelector('.cws-later-btn')?.addEventListener('click', () => {
    card.remove();
    onDismiss?.();
  });
  els.feedContainer.append(card);
  return card;
}
