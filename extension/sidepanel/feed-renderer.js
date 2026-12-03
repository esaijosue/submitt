import { LIMITS, MSG_TYPES } from '../shared/constants.js';
import { SP_COPY } from '../shared/copy.es.js';
import { escapeHtml } from '../shared/dom-utils.js';
import { els, sendTabCommand } from './state.js';

export function appendFeedCard({ title, bodyHtml, tone = 'neutral' }) {
  const card = document.createElement('div');
  card.className = `step-card ${tone}`;
  card.innerHTML = `<div class="step-head"><span>${escapeHtml(title)}</span></div><div>${bodyHtml}</div>`;
  els.feedContainer.prepend(card);

  while (els.feedContainer.children.length > LIMITS.maxFeedCards) {
    els.feedContainer.lastElementChild?.remove();
  }
  return card;
}

export function renderApprovalCard({
  tabId,
  portal,
  detail,
  matchScore,
  missingRequirements,
  answers,
  usage,
  onLogApplication,
  onResolved
}) {
  const card = document.createElement('div');
  card.className = 'step-card';

  const missingHtml = missingRequirements.length
    ? `<p class="small warn-text">${escapeHtml(SP_COPY.apply.missingLabel(missingRequirements))}</p>`
    : '';

  const fieldsHtml = answers.length
    ? answers.map((a, idx) => `
      <div class="qa-item">
        <div class="qa-label">${escapeHtml(a.label || SP_COPY.apply.defaultQuestionLabel(idx + 1))}</div>
        <input
          type="text"
          class="qa-input ${a.needsUserInput ? 'qa-missing' : ''}"
          data-field-id="${escapeHtml(a.fieldId)}"
          value="${escapeHtml(a.value ?? '')}"
          placeholder="${escapeHtml(SP_COPY.apply.confirmPlaceholder)}"
        />
        <div class="qa-reason">${escapeHtml(a.reason || '')}</div>
      </div>
    `).join('')
    : `<p class="muted small">${SP_COPY.apply.noExtraQuestions}</p>`;

  card.innerHTML = `
    <div class="step-head">
      <span>${escapeHtml(SP_COPY.apply.confirmTitle(matchScore))}</span>
    </div>
    <p class="small"><strong>${escapeHtml(detail.title)}</strong></p>
    ${missingHtml}
    <div>${fieldsHtml}</div>
    <div class="row top-gap">
      <button class="btn btn-primary flex-1 confirm-send-btn">${SP_COPY.apply.confirmSendBtn}</button>
      <button class="btn btn-ghost skip-btn">${SP_COPY.apply.skipBtn}</button>
    </div>
  `;

  const confirmBtn = card.querySelector('.confirm-send-btn');
  const skipBtn = card.querySelector('.skip-btn');

  card.querySelectorAll('.qa-input').forEach((inp) => {
    inp.addEventListener('change', async () => {
      try {
        const updated = [...card.querySelectorAll('.qa-input')].map((el) => ({
          fieldId: el.dataset.fieldId,
          value: el.value
        }));
        await sendTabCommand(tabId, portal, { type: MSG_TYPES.fillForm, answers: updated });
      } catch {
        // Pestaña cerrada o navegando
      }
    });
  });

  confirmBtn.addEventListener('click', async () => {
    if (confirmBtn.disabled) return;
    confirmBtn.disabled = true;
    skipBtn.disabled = true;

    try {
      const finalAnswers = [...card.querySelectorAll('.qa-input')].map((el) => ({
        fieldId: el.dataset.fieldId,
        label: el.previousElementSibling?.textContent || '',
        value: el.value
      }));
      await sendTabCommand(tabId, portal, { type: MSG_TYPES.fillForm, answers: finalAnswers });
      const subRes = await sendTabCommand(tabId, portal, { type: MSG_TYPES.submitForm });
      if (subRes.ok) {
        await onLogApplication(portal, detail, matchScore, finalAnswers, 'applied', usage);
        card.className = 'step-card ok';
        card.innerHTML = `<div class="step-head"><span>${SP_COPY.apply.sentTitle}</span></div><p class="small">${escapeHtml(detail.title)}</p>`;
        onResolved?.('applied');
      } else {
        appendFeedCard({
          title: SP_COPY.apply.manualSubmitTitle,
          bodyHtml: `<p class="small">${SP_COPY.apply.manualSubmitBody}</p>`,
          tone: 'warn'
        });
        confirmBtn.disabled = false;
        skipBtn.disabled = false;
      }
    } catch (err) {
      appendFeedCard({
        title: SP_COPY.apply.actionFailedTitle,
        bodyHtml: `<p class="small">${escapeHtml(err.message)}</p>`,
        tone: 'error'
      });
      confirmBtn.disabled = false;
      skipBtn.disabled = false;
    }
  });

  skipBtn.addEventListener('click', async () => {
    if (skipBtn.disabled) return;
    confirmBtn.disabled = true;
    skipBtn.disabled = true;
    try {
      await onLogApplication(portal, detail, matchScore, answers, 'skipped', usage);
    } finally {
      card.remove();
      onResolved?.('skipped');
    }
  });

  els.feedContainer.prepend(card);
  return card;
}
