import { LIMITS, MSG_TYPES, PAGE_STATES } from '../shared/constants.js';
import { SP_COPY } from '../shared/copy.es.js';
import { escapeHtml } from '../shared/dom-utils.js';
import { els, sendTabCommand } from './state.js';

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

export function appendNextPageCard({ onContinue }) {
  const card = document.createElement('div');
  card.className = 'step-card';
  card.dataset.activeApproval = '1';
  clearPendingApprovalCards();
  card.innerHTML = `
    <div class="step-head"><span>${SP_COPY.batch.nextPageTitle}</span></div>
    <p class="small">${SP_COPY.batch.nextPageBody}</p>
    <div class="row top-gap">
      <button class="btn btn-primary w-full next-page-btn">${SP_COPY.batch.nextPageBtn}</button>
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

export async function syncOrSubmitAnswers({ tabId, portal, answers, somClickIdx = null, submit = false }) {
  const isSomMode = somClickIdx !== null || answers.some((a) => a.somIdx !== undefined && a.somIdx !== null);
  if (isSomMode) {
    const fillActions = answers
      .filter((a) => a.somIdx !== undefined && a.somIdx !== null && a.value !== undefined && a.value !== null && a.value !== '')
      .map((a) => ({ idx: Number(a.somIdx), value: a.value }));
    return sendTabCommand(tabId, portal, {
      type: MSG_TYPES.executeSom,
      fillActions,
      clickIdx: submit ? somClickIdx : null
    });
  }
  await sendTabCommand(tabId, portal, { type: MSG_TYPES.fillForm, answers });
  if (!submit) return { ok: true };
  return sendTabCommand(tabId, portal, { type: MSG_TYPES.submitForm });
}

export function renderApprovalCard({
  tabId,
  portal,
  detail,
  matchScore,
  matchedKeywords = [],
  missingRequirements = [],
  lowSalaryWarning = null,
  salaryTip = null,
  answers,
  somClickIdx = null,
  usage,
  reservationId = null,
  onLogApplication,
  onReportOrRefund,
  onNextStepForm,
  onRetryWithVision,
  onResolved
}) {
  const card = document.createElement('div');
  card.className = 'step-card';
  card.dataset.activeApproval = '1';
  card.dataset.jobUrl = String(detail?.url || '');
  clearPendingApprovalCards();

  const keywordsHtml = matchedKeywords.length
    ? `<div class="kw-row">${matchedKeywords.map((kw) => `<span class="kw-chip">${escapeHtml(kw)}</span>`).join('')}</div>`
    : '';

  const missingHtml = missingRequirements.length
    ? `<p class="small warn-text">${escapeHtml(SP_COPY.apply.missingLabel(missingRequirements))}</p>`
    : '';

  const lowSalaryHtml = lowSalaryWarning
    ? `<p class="small warn-text">${escapeHtml(lowSalaryWarning)}</p>`
    : '';

  const salaryTipHtml = salaryTip
    ? `<p class="salary-tip">${escapeHtml(salaryTip)}</p>`
    : '';

  const fieldsHtml = answers.length
    ? answers.map((a, idx) => {
      const valStr = String(a.value ?? '');
      const controlHtml = valStr.length > 52
        ? `<textarea rows="3" class="qa-input ${a.needsUserInput ? 'qa-missing' : ''}" data-field-id="${escapeHtml(a.fieldId)}" data-som-idx="${a.somIdx ?? ''}" placeholder="${escapeHtml(SP_COPY.apply.confirmPlaceholder)}">${escapeHtml(valStr)}</textarea>`
        : `<input type="text" class="qa-input ${a.needsUserInput ? 'qa-missing' : ''}" data-field-id="${escapeHtml(a.fieldId)}" data-som-idx="${a.somIdx ?? ''}" value="${escapeHtml(valStr)}" placeholder="${escapeHtml(SP_COPY.apply.confirmPlaceholder)}" />`;
      return `
      <div class="qa-item">
        <div class="qa-label">${escapeHtml(a.label || SP_COPY.apply.defaultQuestionLabel(idx + 1))}</div>
        ${controlHtml}
        <div class="qa-reason">${escapeHtml(a.reason || '')}</div>
      </div>
    `;
    }).join('')
    : `<p class="muted small">${SP_COPY.apply.noExtraQuestions}</p>`;

  card.innerHTML = `
    <div class="step-head">
      <span>${escapeHtml(SP_COPY.apply.confirmTitle(matchScore))}</span>
    </div>
    <p class="small"><strong>${escapeHtml(detail.title)}</strong></p>
    ${keywordsHtml}
    ${lowSalaryHtml}
    ${missingHtml}
    ${salaryTipHtml}
    <div>${fieldsHtml}</div>
    <div class="row top-gap">
      <button class="btn btn-primary flex-1 confirm-send-btn">${SP_COPY.apply.confirmSendBtn}</button>
      <button class="btn btn-ghost skip-btn">${SP_COPY.apply.skipBtn}</button>
    </div>
  `;

  const confirmBtn = card.querySelector('.confirm-send-btn');
  const skipBtn = card.querySelector('.skip-btn');

  const collectCardAnswers = () => [...card.querySelectorAll('.qa-input')].map((el) => ({
    fieldId: el.dataset.fieldId,
    somIdx: el.dataset.somIdx !== '' && el.dataset.somIdx !== undefined ? Number(el.dataset.somIdx) : null,
    label: el.previousElementSibling?.textContent || '',
    value: el.value
  }));

  card.querySelectorAll('.qa-input').forEach((inp) => {
    inp.addEventListener('change', async () => {
      try {
        await syncOrSubmitAnswers({ tabId, portal, answers: collectCardAnswers(), submit: false });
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
      const finalAnswers = collectCardAnswers();
      const subRes = await syncOrSubmitAnswers({
        tabId,
        portal,
        answers: finalAnswers,
        somClickIdx,
        submit: true
      });
      if (subRes.pageState === PAGE_STATES.LOGIN_REQUIRED) {
        appendFeedCard({
          title: SP_COPY.apply.loginRequiredTitle,
          bodyHtml: `<p class="small">${SP_COPY.apply.loginRequiredBody}</p>`,
          tone: 'warn'
        });
        onResolved?.('login_required');
        card.remove();
        return;
      }
      const movedForward = subRes.ok && (
        subRes.pageState === PAGE_STATES.APPLIED_CONFIRMATION ||
        subRes.evidence?.urlChanged ||
        subRes.evidence?.contentChanged ||
        subRes.submitted
      );
      if (subRes.ok && subRes.pageState === PAGE_STATES.APPLY_FORM && onNextStepForm) {
        delete card.dataset.activeApproval;
        card.dataset.transient = '1';
        card.className = 'step-card';
        card.innerHTML = `<div class="step-head"><span>${SP_COPY.apply.nextStepQuestionsTitle}</span></div><p class="small">${SP_COPY.apply.nextStepQuestionsBody}</p>`;
        await onNextStepForm();
        return;
      }
      if (movedForward) {
        delete card.dataset.activeApproval;
        await onLogApplication(portal, detail, matchScore, finalAnswers, 'applied', usage, reservationId);
        card.className = 'step-card ok';
        card.innerHTML = `<div class="step-head"><span>${SP_COPY.apply.sentTitle}</span></div><p class="small">${escapeHtml(detail.title)}</p>`;
        onResolved?.('applied');
      } else {
        const recoverCard = appendFeedCard({
          title: SP_COPY.apply.manualSubmitTitle,
          bodyHtml: `
            <p class="small">${SP_COPY.apply.manualSubmitBody}</p>
            <div class="row top-gap">
              ${onRetryWithVision ? `<button class="btn btn-primary btn-sm vision-retry-btn">${SP_COPY.apply.visionActionBtn}</button>` : ''}
              <button class="btn btn-secondary btn-sm recover-btn">${reservationId ? SP_COPY.apply.reportAndRefundBtn : SP_COPY.apply.reportFailBtn}</button>
            </div>
          `,
          tone: 'warn',
          transient: true
        });
        const visBtn = recoverCard.querySelector('.vision-retry-btn');
        visBtn?.addEventListener('click', async () => {
          visBtn.disabled = true;
          card.remove();
          recoverCard.remove();
          await onRetryWithVision?.();
        });
        const recBtn = recoverCard.querySelector('.recover-btn');
        recBtn?.addEventListener('click', async () => {
          recBtn.disabled = true;
          await onReportOrRefund?.({ reservationId, portal, jobUrl: detail.url, issue: subRes.reason || 'submit_failed', card: recoverCard });
          card.remove();
          onResolved?.('skipped');
        });
        confirmBtn.disabled = false;
        skipBtn.disabled = false;
      }
    } catch (err) {
      const errCard = appendFeedCard({
        title: SP_COPY.apply.actionFailedTitle,
        bodyHtml: `
          <p class="small">${escapeHtml(err.message)}</p>
          <div class="row top-gap">
            <button class="btn btn-secondary btn-sm recover-btn">${reservationId ? SP_COPY.apply.reportAndRefundBtn : SP_COPY.apply.reportFailBtn}</button>
          </div>
        `,
        tone: 'error',
        transient: true
      });
      const recBtn = errCard.querySelector('.recover-btn');
      recBtn?.addEventListener('click', async () => {
        recBtn.disabled = true;
        await onReportOrRefund?.({ reservationId, portal, jobUrl: detail.url, issue: err.message, card: errCard });
        card.remove();
        onResolved?.('skipped');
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
      await onLogApplication(portal, detail, matchScore, answers, 'skipped', usage, reservationId);
    } finally {
      card.remove();
      onResolved?.('skipped');
    }
  });

  els.feedContainer.prepend(card);
  return card;
}
