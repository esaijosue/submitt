import { ENDPOINTS, ROUTES } from '../config.js';
import { WEB_COPY } from '../copy.es.js';
import { apiFetch, getToken } from '../api.js';
import { trackEvent } from '../analytics.js';
import { escapeHtml, readFileAsDataUrl, setNotice, validatePdfFile, withButtonBusy } from '../dom.js';

function renderBulletItems(list, emptyLabel) {
  if (!Array.isArray(list) || !list.length) {
    return `<li class="muted">${escapeHtml(emptyLabel)}</li>`;
  }
  return list.map((item) => `<li>${escapeHtml(item)}</li>`).join('');
}

export function initEvaluateCvPage() {
  const form = document.getElementById('evalCvForm');
  const fileInput = document.getElementById('evalCvFile');
  const fileNameLabel = document.getElementById('evalFileName');
  const submitBtn = document.getElementById('evalSubmitBtn');
  const noticeEl = document.getElementById('evalNotice');
  const resultWrap = document.getElementById('evalResultCard');

  const scoreEl = document.getElementById('evalScoreValue');
  const verdictEl = document.getElementById('evalVerdictPill');
  const summaryEl = document.getElementById('evalSummaryText');
  const wordCountEl = document.getElementById('evalWordCount');
  const strengthsEl = document.getElementById('evalStrengthsList');
  const issuesEl = document.getElementById('evalIssuesList');
  const keywordsEl = document.getElementById('evalKeywordsWrap');
  const quickWinsEl = document.getElementById('evalQuickWinsList');

  const packCta = document.getElementById('evalPackCta');
  const leadForm = document.getElementById('evalLeadForm');
  const leadEmailInput = document.getElementById('evalLeadEmailInput');
  const leadSubmitBtn = document.getElementById('evalLeadSubmitBtn');
  const leadNoticeEl = document.getElementById('evalLeadNotice');
  const copyPcLinkBtn = document.getElementById('evalCopyPcLinkBtn');
  const emailReminderLink = document.getElementById('evalEmailReminderLink');
  const pcNoticeEl = document.getElementById('evalPcNotice');

  if (!form || !fileInput) return;

  let selectedFile = null;
  let lastEval = null;

  if (packCta) {
    packCta.href = getToken()
      ? `${ROUTES.account}?tab=billing&plan=accelerator_250`
      : `${ROUTES.login}?mode=register&plan=accelerator_250`;
  }

  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0] || null;
    if (!file) {
      selectedFile = null;
      if (fileNameLabel) fileNameLabel.textContent = 'Ningún archivo seleccionado';
      return;
    }
    const check = validatePdfFile(file);
    if (!check.ok) {
      selectedFile = null;
      if (fileNameLabel) fileNameLabel.textContent = 'Ningún archivo seleccionado';
      setNotice(noticeEl, check.error, 'err');
      return;
    }
    selectedFile = file;
    setNotice(noticeEl, '');
    if (fileNameLabel) fileNameLabel.textContent = file.name;
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!selectedFile) {
      setNotice(noticeEl, WEB_COPY.landing.evaluateCv.missingPdf, 'err');
      return;
    }
    const targetRole = document.getElementById('evalTargetRole')?.value.trim() || '';
    const targetCountry = document.getElementById('evalTargetCountry')?.value || 'PE';

    setNotice(noticeEl, WEB_COPY.landing.evaluateCv.analyzing, 'ok');
    trackEvent('cv_eval_started', { country: targetCountry, has_role: Boolean(targetRole) });

    withButtonBusy(submitBtn, async () => {
      try {
        const pdfBase64 = await readFileAsDataUrl(selectedFile);
        const res = await apiFetch(ENDPOINTS.publicEvaluateCv, {
          method: 'POST',
          body: JSON.stringify({
            fileName: selectedFile.name,
            pdfBase64,
            targetRole,
            targetCountry
          })
        });
        const ev = res?.evaluation;
        if (!ev) throw new Error(WEB_COPY.common.unexpectedError);
        lastEval = ev;

        const score = Number(ev.score || 0);
        if (scoreEl) scoreEl.textContent = `${score}/100`;
        if (verdictEl) {
          verdictEl.textContent = ev.verdict || WEB_COPY.landing.evaluateCv.scoreLabels.mid;
          verdictEl.className = `pill ${score >= 78 ? 'pill-ok' : score >= 56 ? 'pill-warn' : 'pill-err'}`;
        }
        if (summaryEl) summaryEl.textContent = ev.summary || '';
        if (wordCountEl) wordCountEl.textContent = `${Number(ev.wordCount || 0)} palabras detectadas`;
        if (strengthsEl) strengthsEl.innerHTML = renderBulletItems(ev.strengths, 'Sin puntos fuertes destacados todavía.');
        if (issuesEl) issuesEl.innerHTML = renderBulletItems(ev.issues, 'Sin alertas críticas detectadas.');
        if (quickWinsEl) quickWinsEl.innerHTML = renderBulletItems(ev.quickWins, 'Listo para postular.');
        if (keywordsEl) {
          const kws = Array.isArray(ev.missingKeywords) ? ev.missingKeywords : [];
          keywordsEl.innerHTML = kws.length
            ? kws.map((kw) => `<span class="pill pill-warn">${escapeHtml(kw)}</span>`).join('')
            : '<span class="small muted">Sin palabras clave faltantes detectadas para tu búsqueda.</span>';
        }

        const desktopUrl = `${window.location.origin}/?utm_source=evaluar_cv`;
        if (emailReminderLink) {
          emailReminderLink.href = `mailto:?subject=${encodeURIComponent(WEB_COPY.landing.evaluateCv.pcEmailSubject)}&body=${encodeURIComponent(WEB_COPY.landing.evaluateCv.pcEmailBody(desktopUrl, score, targetRole))}`;
        }

        resultWrap?.classList.remove('hidden');
        setNotice(noticeEl, WEB_COPY.landing.evaluateCv.doneNotice, 'ok');
        trackEvent('cv_eval_completed', { score, country: targetCountry, provider: ev.provider || 'deterministic' });
        trackEvent('ats_check_completed', { score, country: targetCountry });
        resultWrap?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch (err) {
        setNotice(noticeEl, err.message || WEB_COPY.common.unexpectedError, 'err');
      }
    });
  });

  packCta?.addEventListener('click', () => {
    trackEvent('cv_eval_cta_clicked', { target: 'accelerator_250', score: lastEval?.score ?? null });
  });

  copyPcLinkBtn?.addEventListener('click', async () => {
    const desktopUrl = `${window.location.origin}/?utm_source=evaluar_cv_pc`;
    await navigator.clipboard.writeText(desktopUrl).catch(() => {});
    setNotice(pcNoticeEl, WEB_COPY.landing.evaluateCv.pcLinkCopied, 'ok');
    trackEvent('cv_eval_cta_clicked', { target: 'copy_pc_link' });
  });

  leadForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const email = leadEmailInput?.value.trim() || '';
    if (!email) {
      setNotice(leadNoticeEl, WEB_COPY.landing.evaluateCv.leadMissingEmail, 'err');
      return;
    }
    setNotice(leadNoticeEl, WEB_COPY.landing.evaluateCv.leadSending, 'ok');
    withButtonBusy(leadSubmitBtn, async () => {
      try {
        await apiFetch(ENDPOINTS.publicEvaluateCvLead, {
          method: 'POST',
          body: JSON.stringify({
            email,
            targetRole: document.getElementById('evalTargetRole')?.value.trim() || lastEval?.detectedRole || '',
            targetCountry: document.getElementById('evalTargetCountry')?.value || lastEval?.targetCountry || 'PE',
            score: lastEval?.score || 0,
            summary: lastEval?.summary || '',
            issues: lastEval?.issues || [],
            missingKeywords: lastEval?.missingKeywords || []
          })
        });
        if (leadEmailInput) leadEmailInput.value = '';
        setNotice(leadNoticeEl, WEB_COPY.landing.evaluateCv.leadSavedOk, 'ok');
        trackEvent('generate_lead', { source: 'evaluar_cv', score: lastEval?.score ?? 0 });
      } catch (err) {
        setNotice(leadNoticeEl, err.message || WEB_COPY.common.unexpectedError, 'err');
      }
    });
  });
}
