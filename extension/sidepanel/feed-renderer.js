import { LIMITS } from '../shared/constants.js';
import { SP_COPY } from '../shared/copy.es.js';
import { escapeHtml } from '../shared/dom-utils.js';
import { els } from './state.js';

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

export function appendFeedCard({ title, bodyHtml, tone = 'neutral', transient = false }) {
  const card = document.createElement('div');
  card.className = `step-card ${tone}`;
  if (transient) card.dataset.transient = '1';
  card.innerHTML = `<div class="step-head"><span>${escapeHtml(title)}</span></div><div>${bodyHtml}</div>`;
  els.feedContainer.prepend(card);

  while (els.feedContainer.children.length > LIMITS.maxFeedCards) {
    els.feedContainer.lastElementChild?.remove();
  }
  return card;
}

export function createAgentProgressCard({ onStop, onTogglePause, maxSteps = 7 }) {
  clearPendingApprovalCards();
  const card = document.createElement('div');
  card.className = 'step-card';
  card.dataset.activeApproval = '1';
  card.innerHTML = `
    <div class="step-head">
      <span class="agent-step-title">${escapeHtml(SP_COPY.apply.agentRunningTitle(1, maxSteps))}</span>
      <div class="row">
        <button type="button" class="btn btn-ghost btn-sm agent-pause-btn">${SP_COPY.apply.agentPauseBtn}</button>
        <button type="button" class="btn btn-ghost btn-sm agent-stop-btn">${SP_COPY.apply.agentCancelBtn}</button>
      </div>
    </div>
    <p class="small agent-step-body">${escapeHtml(SP_COPY.apply.agentStartingBody)}</p>
  `;
  const titleEl = card.querySelector('.agent-step-title');
  const bodyEl = card.querySelector('.agent-step-body');
  const pauseBtn = card.querySelector('.agent-pause-btn');
  const stopBtn = card.querySelector('.agent-stop-btn');
  let paused = false;
  let lastRunningTitle = SP_COPY.apply.agentRunningTitle(1, maxSteps);
  let lastRunningBody = SP_COPY.apply.agentStartingBody;

  const setPausedUi = (nextPaused, notify = true) => {
    paused = Boolean(nextPaused);
    pauseBtn.textContent = paused ? SP_COPY.apply.agentResumeShortBtn : SP_COPY.apply.agentPauseBtn;
    card.className = paused ? 'step-card warn' : 'step-card';
    if (paused) {
      titleEl.textContent = SP_COPY.apply.agentPausedTitle;
      bodyEl.textContent = SP_COPY.apply.agentPausedBody;
    } else {
      titleEl.textContent = lastRunningTitle;
      bodyEl.textContent = lastRunningBody;
    }
    if (notify) onTogglePause?.(paused);
  };

  pauseBtn.addEventListener('click', () => {
    setPausedUi(!paused, true);
  });

  stopBtn.addEventListener('click', () => {
    stopBtn.disabled = true;
    pauseBtn.disabled = true;
    onStop?.();
  });

  els.feedContainer.prepend(card);
  while (els.feedContainer.children.length > LIMITS.maxFeedCards) {
    els.feedContainer.lastElementChild?.remove();
  }

  return {
    card,
    setPausedUi(nextPaused) {
      setPausedUi(nextPaused, false);
    },
    setProgress(title, text) {
      lastRunningTitle = title;
      lastRunningBody = text;
      if (paused) return;
      titleEl.textContent = title;
      bodyEl.textContent = text;
    },
    finish(title, text, tone = 'ok') {
      delete card.dataset.activeApproval;
      pauseBtn.remove();
      stopBtn.remove();
      card.className = `step-card ${tone}`;
      titleEl.textContent = title;
      bodyEl.textContent = text;
    }
  };
}

export function promptAgentUserInput({ question, reason, suggestedValue = '' }) {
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

    contBtn.addEventListener('click', () => {
      const val = String(inputEl.value || '').trim();
      if (!val) {
        inputEl.focus();
        return;
      }
      card.remove();
      resolve({ action: 'answer', value: val });
    });

    skipBtn.addEventListener('click', () => {
      card.remove();
      resolve({ action: 'skip', value: '' });
    });

    els.feedContainer.prepend(card);
    inputEl.focus();
  });
}

export function promptAgentBlocked({ reason }) {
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

    card.querySelector('.agent-resume-btn').addEventListener('click', () => {
      card.remove();
      resolve('resume');
    });
    card.querySelector('.agent-cancel-btn').addEventListener('click', () => {
      card.remove();
      resolve('cancel');
    });

    els.feedContainer.prepend(card);
  });
}

export function promptConfirmSubmit({ summary = '', title = '' }) {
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

    card.querySelector('.agent-confirm-send-btn').addEventListener('click', () => {
      card.remove();
      resolve('confirm');
    });
    card.querySelector('.agent-confirm-cancel-btn').addEventListener('click', () => {
      card.remove();
      resolve('cancel');
    });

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
