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

function renderChecksGrid(container, checks) {
  if (!container || !Array.isArray(checks)) return;
  container.innerHTML = checks
    .map((chk) => {
      const tone = chk.status === 'ok' ? 'ok' : chk.status === 'err' ? 'err' : 'warn';
      return `
        <div class="l-eval-check-item tone-${tone}">
          <div class="l-eval-check-top">
            <span class="l-eval-check-dot" aria-hidden="true"></span>
            <span class="l-eval-check-label">${escapeHtml(chk.label)}</span>
          </div>
          <div class="l-eval-check-detail">${escapeHtml(chk.detail)}</div>
        </div>
      `;
    })
    .join('');
}

export function initEvaluateCvPage() {
  const copy = WEB_COPY.landing.evaluateCv;
  const form = document.getElementById('evalCvForm');
  const dropZone = document.getElementById('evalDropZone');
  const fileInput = document.getElementById('evalCvFile');
  const fileNameLabel = document.getElementById('evalFileName');
  const submitBtn = document.getElementById('evalSubmitBtn');
  const noticeEl = document.getElementById('evalNotice');
  const resultWrap = document.getElementById('evalResultCard');

  const scoreEl = document.getElementById('evalScoreValue');
  const verdictEl = document.getElementById('evalVerdictPill');
  const summaryEl = document.getElementById('evalSummaryText');
  const wordCountEl = document.getElementById('evalWordCount');
  const checksGridEl = document.getElementById('evalChecksGrid');
  const rawNoticeEl = document.getElementById('evalRawNotice');
  const rawPreviewEl = document.getElementById('evalRawPreview');
  const strengthsEl = document.getElementById('evalStrengthsList');
  const issuesEl = document.getElementById('evalIssuesList');
  const keywordsEl = document.getElementById('evalKeywordsWrap');
  const jobMatchEl = document.getElementById('evalJobMatchWrap');
  const quickWinsEl = document.getElementById('evalQuickWinsList');
  const targetRoleInput = document.getElementById('evalTargetRole');
  const targetCountrySelect = document.getElementById('evalTargetCountry');
  const jobOfferDetails = document.getElementById('evalJobOfferDetails');
  const jobDescInput = document.getElementById('evalJobDescription');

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

  const queryParams = new URLSearchParams(window.location.search);
  const hashRaw = window.location.hash ? window.location.hash.replace(/^#/, '') : '';
  const hashParams = hashRaw.includes('=') ? new URLSearchParams(hashRaw) : new URLSearchParams();
  const readPreset = (key) => (hashParams.get(key) || queryParams.get(key) || '').trim();

  const presetRole = readPreset('puesto').slice(0, 100);
  if (presetRole && targetRoleInput && !targetRoleInput.value) {
    targetRoleInput.value = presetRole;
  }
  const presetCountry = (readPreset('pais') || readPreset('mercado')).toUpperCase();
  if (['PE', 'MX', 'CO'].includes(presetCountry) && targetCountrySelect) {
    targetCountrySelect.value = presetCountry;
  }
  const presetOffer = readPreset('aviso').slice(0, 6000);
  if (presetOffer && jobDescInput && !jobDescInput.value) {
    jobDescInput.value = presetOffer;
    if (jobOfferDetails) jobOfferDetails.open = true;
  }

  const acceptPdfFile = (file) => {
    if (!file) {
      selectedFile = null;
      if (fileNameLabel) fileNameLabel.textContent = copy.noFileSelected;
      dropZone?.classList.remove('has-file');
      return;
    }
    const check = validatePdfFile(file);
    if (!check.ok) {
      selectedFile = null;
      if (fileNameLabel) fileNameLabel.textContent = copy.noFileSelected;
      dropZone?.classList.remove('has-file');
      setNotice(noticeEl, check.error, 'err');
      return;
    }
    selectedFile = file;
    setNotice(noticeEl, '');
    const kb = Math.max(1, Math.round(file.size / 1024));
    if (fileNameLabel) fileNameLabel.textContent = copy.fileSelectedMeta(file.name, kb);
    dropZone?.classList.add('has-file');
  };

  fileInput.addEventListener('change', () => {
    acceptPdfFile(fileInput.files?.[0] || null);
  });

  if (dropZone) {
    ['dragenter', 'dragover'].forEach((ev) => {
      dropZone.addEventListener(ev, (e) => {
        e.preventDefault();
        dropZone.classList.add('dragover');
      });
    });
    ['dragleave', 'drop'].forEach((ev) => {
      dropZone.addEventListener(ev, (e) => {
        e.preventDefault();
        dropZone.classList.remove('dragover');
      });
    });
    dropZone.addEventListener('drop', (e) => {
      const file = e.dataTransfer?.files?.[0] || null;
      if (file) acceptPdfFile(file);
    });
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!selectedFile) {
      setNotice(noticeEl, copy.missingPdf, 'err');
      return;
    }
    const targetRole = targetRoleInput?.value.trim() || '';
    const targetCountry = targetCountrySelect?.value || 'PE';
    const jobDescription = jobDescInput?.value.trim() || '';

    setNotice(noticeEl, copy.analyzing, 'ok');
    trackEvent('cv_eval_started', {
      country: targetCountry,
      has_role: Boolean(targetRole),
      has_job_offer: Boolean(jobDescription)
    });

    withButtonBusy(submitBtn, async () => {
      try {
        const pdfBase64 = await readFileAsDataUrl(selectedFile);
        const res = await apiFetch(ENDPOINTS.publicEvaluateCv, {
          method: 'POST',
          body: JSON.stringify({
            fileName: selectedFile.name,
            pdfBase64,
            targetRole,
            targetCountry,
            jobDescription
          })
        });
        const ev = res?.evaluation;
        if (!ev) throw new Error(WEB_COPY.common.unexpectedError);
        lastEval = ev;

        const score = Number(ev.score || 0);
        if (scoreEl) scoreEl.textContent = `${score}/100`;
        if (verdictEl) {
          verdictEl.textContent = ev.verdict || copy.scoreLabels.mid;
          verdictEl.className = `pill ${score >= 78 ? 'pill-ok' : score >= 56 ? 'pill-warn' : 'pill-err'}`;
        }
        if (summaryEl) summaryEl.textContent = ev.summary || '';
        if (wordCountEl) wordCountEl.textContent = copy.wordsAndPages(Number(ev.wordCount || 0), Number(ev.pageCount || 1));

        renderChecksGrid(checksGridEl, ev.checks || []);

        if (rawNoticeEl && rawPreviewEl) {
          if (!ev.extractedPreview) {
            rawNoticeEl.textContent = copy.rawScannedWarning;
            rawNoticeEl.className = 'notice err m-0';
            rawPreviewEl.textContent = '--- (0 caracteres de texto seleccionable detectados) ---';
          } else if (ev.columnRisk === 'high') {
            rawNoticeEl.textContent = copy.rawColumnsWarning;
            rawNoticeEl.className = 'notice warn m-0';
            rawPreviewEl.textContent = ev.extractedPreview;
          } else {
            rawNoticeEl.textContent = copy.rawCleanOk;
            rawNoticeEl.className = 'notice ok m-0';
            rawPreviewEl.textContent = ev.extractedPreview;
          }
        }

        if (strengthsEl) strengthsEl.innerHTML = renderBulletItems(ev.strengths, copy.emptyStrengths);
        if (issuesEl) issuesEl.innerHTML = renderBulletItems(ev.issues, copy.emptyIssues);
        if (quickWinsEl) quickWinsEl.innerHTML = renderBulletItems(ev.quickWins, copy.emptyQuickWins);

        if (keywordsEl) {
          const found = Array.isArray(ev.foundKeywords) ? ev.foundKeywords : [];
          const missing = Array.isArray(ev.missingKeywords) ? ev.missingKeywords : [];
          if (!found.length && !missing.length) {
            keywordsEl.innerHTML = `<span class="small muted">${escapeHtml(copy.emptyMissingKeywords)}</span>`;
          } else {
            const parts = [];
            if (found.length) {
              parts.push(`<div class="l-eval-kw-group"><span class="small muted">${escapeHtml(copy.keywordFoundPrefix)}</span> ${found.map((k) => `<span class="pill pill-ok">${escapeHtml(k)}</span>`).join('')}</div>`);
            }
            if (missing.length) {
              parts.push(`<div class="l-eval-kw-group"><span class="small muted">${escapeHtml(copy.keywordMissingPrefix)}</span> ${missing.map((k) => `<span class="pill pill-warn">${escapeHtml(k)}</span>`).join('')}</div>`);
            }
            keywordsEl.innerHTML = parts.join('');
          }
        }

        if (jobMatchEl) {
          const jm = ev.jobMatch;
          if (jm && Number(jm.totalTerms || 0) > 0) {
            const matched = Array.isArray(jm.matchedTerms) ? jm.matchedTerms : [];
            const missingJm = Array.isArray(jm.missingTerms) ? jm.missingTerms : [];
            const jmParts = [
              `<p class="l-eval-jobmatch-title">${escapeHtml(copy.jobMatchHeader(jm.matchPct, matched.length, jm.totalTerms))}</p>`
            ];
            if (jm.experienceHint) {
              jmParts.push(`<p class="small muted m-0">${escapeHtml(jm.experienceHint)}</p>`);
            }
            if (matched.length) {
              jmParts.push(`<div class="l-eval-kw-group"><span class="small muted">${escapeHtml(copy.jobMatchFoundPrefix)}</span> ${matched.map((k) => `<span class="pill pill-ok">${escapeHtml(k)}</span>`).join('')}</div>`);
            }
            if (missingJm.length) {
              jmParts.push(`<div class="l-eval-kw-group"><span class="small muted">${escapeHtml(copy.jobMatchMissingPrefix)}</span> ${missingJm.map((k) => `<span class="pill pill-warn">${escapeHtml(k)}</span>`).join('')}</div>`);
            } else if (!missingJm.length && matched.length) {
              jmParts.push(`<p class="small muted m-0">${escapeHtml(copy.jobMatchAllCovered)}</p>`);
            }
            jobMatchEl.innerHTML = jmParts.join('');
            jobMatchEl.classList.remove('hidden');
          } else {
            jobMatchEl.innerHTML = '';
            jobMatchEl.classList.add('hidden');
          }
        }

        const desktopUrl = `${window.location.origin}/?utm_source=evaluar_cv`;
        if (emailReminderLink) {
          emailReminderLink.href = `mailto:?subject=${encodeURIComponent(copy.pcEmailSubject)}&body=${encodeURIComponent(copy.pcEmailBody(desktopUrl, score, targetRole))}`;
        }

        resultWrap?.classList.remove('hidden');
        setNotice(noticeEl, copy.doneNotice, 'ok');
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
    setNotice(pcNoticeEl, copy.pcLinkCopied, 'ok');
    trackEvent('cv_eval_cta_clicked', { target: 'copy_pc_link' });
  });

  leadForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const email = leadEmailInput?.value.trim() || '';
    if (!email) {
      setNotice(leadNoticeEl, copy.leadMissingEmail, 'err');
      return;
    }
    setNotice(leadNoticeEl, copy.leadSending, 'ok');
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
        setNotice(leadNoticeEl, copy.leadSavedOk, 'ok');
        trackEvent('generate_lead', { source: 'evaluar_cv', score: lastEval?.score ?? 0 });
      } catch (err) {
        setNotice(leadNoticeEl, err.message || WEB_COPY.common.unexpectedError, 'err');
      }
    });
  });
}
