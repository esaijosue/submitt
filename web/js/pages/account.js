import {
  APP_STATUS_OPTIONS,
  ENDPOINTS,
  EXTENSION_STORE_URL,
  MSG_TYPES,
  PORTAL_ENTRY_URLS,
  PORTAL_LOGOS,
  ROUTES
} from '../config.js';
import { WEB_COPY } from '../copy.es.js';
import { ApiError, apiFetch, clearAuthLoopState, getToken, handleInvalidSession } from '../api.js';
import { trackEvent } from '../analytics.js';
import {
  escapeHtml,
  formatDatePe,
  readFileAsDataUrl,
  sanitizeUrl,
  setNotice,
  validatePdfFile,
  withButtonBusy
} from '../dom.js';
import { createPdfViewer } from '../pdf-viewer.js';
import { createDirectCheckoutController } from '../checkout.js';

function renderPlansHtml(plans) {
  return plans
    .filter((pl) => pl.pricePen > 0)
    .map((pl) => {
      const meta = WEB_COPY.landing.pricing.accountPlanMeta(
        pl.credits,
        pl.dailyLimit,
        pl.billingType,
        pl.durationDays || 30
      );
      const priceLabel = WEB_COPY.landing.pricing.accountPlanPrice(pl.pricePen, pl.billingType);
      return `
      <div class="panel mb-0 plan-card" data-plan-card="${escapeHtml(pl.id)}">
        <div class="row between mb-xs">
          <strong>${escapeHtml(pl.name)}</strong>
          <span class="pill pill-accent">${escapeHtml(priceLabel)}</span>
        </div>
        <p class="muted small plan-desc">${escapeHtml(meta)}</p>
        <button type="button" class="btn btn-secondary btn-sm buy-plan-btn" data-plan="${escapeHtml(pl.id)}">
          ${WEB_COPY.billing.payButton}
        </button>
      </div>
    `;
    })
    .join('');
}

function renderApplicationsRowsHtml(applications) {
  if (!applications.length) {
    return `<tr><td colspan="6" class="muted">${WEB_COPY.apps.emptyTable}</td></tr>`;
  }

  return applications
    .map((a) => {
      const portalLogo = PORTAL_LOGOS[a.portal] || PORTAL_LOGOS.computrabajo;
      const optionsHtml = APP_STATUS_OPTIONS
        .map((st) => `<option value="${st}" ${a.status === st ? 'selected' : ''}>${WEB_COPY.apps.statuses[st]}</option>`)
        .join('');
      const answersHtml = (a.answers || [])
        .map((q) => `<div><strong>${escapeHtml(q.label)}:</strong> ${escapeHtml(q.value)}</div>`)
        .join('') || WEB_COPY.common.emptyValue;

      return `
        <tr>
          <td class="small muted">${formatDatePe(a.appliedAt)}</td>
          <td><span class="logo-pill"><img src="${portalLogo}" alt="${escapeHtml(a.portal)}" class="portal-logo-img" /></span></td>
          <td>
            <a href="${escapeHtml(sanitizeUrl(a.jobUrl))}" target="_blank" rel="noreferrer" class="job-title-link">
              ${escapeHtml(a.jobTitle)}
            </a>
            <div class="small muted">${escapeHtml(a.companyName)}</div>
          </td>
          <td><span class="pill pill-ok">${a.matchScore || 0}%</span></td>
          <td>
            <select class="app-status-select" data-id="${escapeHtml(a.id)}" data-prev-status="${escapeHtml(a.status)}">
              ${optionsHtml}
            </select>
          </td>
          <td class="small">
            <details>
              <summary class="details-summary">${(a.answers || []).length}</summary>
              ${answersHtml}
            </details>
          </td>
        </tr>
      `;
    })
    .join('');
}

function updateHeaderAndAvatar(me) {
  document.getElementById('userEmailPill').textContent = me.user.email;
  const popEmail = document.getElementById('popoverUserEmail');
  if (popEmail) popEmail.textContent = me.user.email;

  const avatarEl = document.getElementById('userAvatar');
  if (avatarEl) {
    const srcName = (me.profile?.fullName || me.user.fullName || me.user.email || WEB_COPY.common.defaultAvatar).trim();
    avatarEl.textContent = srcName.slice(0, 2).toUpperCase();
  }

  document.getElementById('creditsPill').textContent = `${me.user.creditsBalance}`;
  document.getElementById('dailyCounterPill').textContent = `${me.todayCount} / ${me.user.dailyLimit}`;
  const cycleNoteEl = document.getElementById('billingCycleNote');
  if (cycleNoteEl) {
    cycleNoteEl.textContent = me.user.creditsExpiresAt
      ? WEB_COPY.landing.pricing.creditsExpiresOn(formatDatePe(me.user.creditsExpiresAt))
      : '';
  }
  if (me.user.role === 'admin') {
    document.getElementById('adminLink')?.classList.remove('hidden');
  }
  const verifyBanner = document.getElementById('emailVerifyBanner');
  if (verifyBanner) {
    verifyBanner.classList.toggle('hidden', me.user.emailVerified !== false);
  }
}

function hydrateProfileForm(me) {
  const p = me.profile || {};
  const prefs = me.preferences || {};
  document.getElementById('profName').value = p.fullName || me.user.fullName || '';
  const phoneEl = document.getElementById('profPhone');
  if (phoneEl) phoneEl.value = p.phone || '';
  document.getElementById('profYears').value = p.yearsExperience ?? '';
  document.getElementById('profSalary').value = prefs.expectedSalaryPen ?? '';
  document.getElementById('profDistrict').value = prefs.district || '';
  document.getElementById('profAvailability').value = prefs.availability || WEB_COPY.common.defaultAvailability;
  document.getElementById('profLicense').value = prefs.driverLicense || '';
  document.getElementById('profSkills').value = (p.skills || []).join(', ');
  const exclEl = document.getElementById('profExcluded');
  if (exclEl) exclEl.value = (prefs.excludedKeywords || []).join(', ');
  const reqEl = document.getElementById('profRequired');
  if (reqEl) reqEl.value = (prefs.requiredKeywords || []).join(', ');
  const matchEl = document.getElementById('profMinMatch');
  if (matchEl) matchEl.value = prefs.minMatchScore ?? 55;
  const reqSalEl = document.getElementById('profRequireSalary');
  if (reqSalEl) reqSalEl.checked = Boolean(prefs.requirePublishedSalary);
  const mktOptInEl = document.getElementById('profMarketingOptIn');
  if (mktOptInEl) mktOptInEl.checked = me.user.marketingOptIn !== false;

  if (me.profile) {
    document.getElementById('cvFileNameLabel').textContent = me.cvFileName || WEB_COPY.cv.loadedTitle;
    const updatedLabel = me.cvUpdatedAt ? formatDatePe(me.cvUpdatedAt) : '';
    document.getElementById('cvUpdatedLabel').textContent = WEB_COPY.cv.skillsCount((p.skills || []).length, updatedLabel);
  }
}

function syncOnboardingCard(me, applications) {
  const card = document.getElementById('accountOnboardingCard');
  if (!card) return;
  const hasExt = document.documentElement.dataset.submittExtInstalled === '1';
  const hasCv = Boolean(me.profile);
  const hasApps = Array.isArray(applications) && applications.length > 0;
  card.classList.toggle('hidden', hasExt && hasCv && hasApps);

  const extStep = document.getElementById('onboardStepExt');
  const cvStep = document.getElementById('onboardStepCv');
  const appStep = document.getElementById('onboardStepApp');
  const extBadge = document.getElementById('onboardExtBadge');
  const cvBadge = document.getElementById('onboardCvBadge');
  const appBadge = document.getElementById('onboardAppBadge');

  extStep?.classList.toggle('done', hasExt);
  cvStep?.classList.toggle('done', hasCv);
  appStep?.classList.toggle('done', hasApps);

  if (extBadge) {
    extBadge.textContent = hasExt ? WEB_COPY.onboarding.extConnected : WEB_COPY.onboarding.extMissing;
    extBadge.className = `pill ${hasExt ? 'pill-ok' : 'pill-warn'}`;
  }
  if (cvBadge) {
    cvBadge.textContent = hasCv ? WEB_COPY.onboarding.cvReady : WEB_COPY.onboarding.cvMissing;
    cvBadge.className = `pill ${hasCv ? 'pill-ok' : 'pill-warn'}`;
  }
  if (appBadge) {
    appBadge.textContent = hasApps ? WEB_COPY.onboarding.firstAppDone : WEB_COPY.onboarding.firstAppPending;
    appBadge.className = `pill ${hasApps ? 'pill-ok' : 'pill-neutral'}`;
  }
}

function setWebCvUploadUI(loading, text = '', tone = 'ok') {
  const icon = document.getElementById('cvBannerIcon');
  const spinner = document.getElementById('cvBannerSpinner');
  const btnText = document.getElementById('webCvBtnText');
  const input = document.getElementById('webCvInput');
  const status = document.getElementById('cvUploadStatus');

  icon?.classList.toggle('hidden', loading);
  spinner?.classList.toggle('hidden', !loading);
  if (input) input.disabled = loading;
  if (btnText) btnText.textContent = loading ? WEB_COPY.cv.uploadingBtn : WEB_COPY.cv.uploadBtn;
  setNotice(status, text, tone);
}

export function initAccountPage() {
  const initialUrlParams = new URLSearchParams(window.location.search);
  const initialVerifyToken = String(initialUrlParams.get('verify_token') || '').trim();
  if (!getToken()) {
    const loginDest = initialVerifyToken
      ? `${ROUTES.login}?verify_token=${encodeURIComponent(initialVerifyToken)}`
      : ROUTES.login;
    window.location.href = loginDest;
    return;
  }

  let lastAccountData = null;
  let lastApplications = [];
  let availablePlans = [];
  let cvNoticeTimer = null;
  let pendingInitialPdfView = initialUrlParams.get('view') === 'pdf';
  let pendingInitialPlanId = String(initialUrlParams.get('plan') || '').trim();
  const pdfViewer = createPdfViewer({ getAccountData: () => lastAccountData });
  pdfViewer.bindEvents();

  const resendVerifyBtn = document.getElementById('resendVerifyBtn');
  const emailVerifyMsg = document.getElementById('emailVerifyMsg');
  resendVerifyBtn?.addEventListener('click', () => {
    withButtonBusy(resendVerifyBtn, async () => {
      setNotice(emailVerifyMsg, '');
      try {
        await apiFetch(ENDPOINTS.resendVerification, { method: 'POST' });
        setNotice(emailVerifyMsg, WEB_COPY.auth.verifyResentNotice, 'ok');
      } catch (err) {
        setNotice(emailVerifyMsg, err.message || WEB_COPY.common.unexpectedError, 'err');
      }
    });
  });

  if (initialVerifyToken) {
    apiFetch(ENDPOINTS.verifyEmail, {
      method: 'POST',
      body: JSON.stringify({ token: initialVerifyToken })
    })
      .then(() => {
        initialUrlParams.delete('verify_token');
        const cleanQs = initialUrlParams.toString();
        history.replaceState(null, '', `${window.location.pathname}${cleanQs ? `?${cleanQs}` : ''}`);
        setNotice(document.getElementById('appsMsg'), WEB_COPY.auth.verifySuccessNotice, 'ok');
        refreshAccountData();
      })
      .catch((err) => {
        setNotice(emailVerifyMsg || document.getElementById('appsMsg'), err.message || WEB_COPY.common.unexpectedError, 'err');
      });
  }

  const directCheckout = createDirectCheckoutController({
    getAccountData: () => lastAccountData,
    onPaymentSuccess: () => refreshAccountData()
  });

  const plansEl = document.getElementById('plansContainer');
  const tbody = document.getElementById('appsTableBody');
  const appsMsg = document.getElementById('appsMsg');
  const referralUrlInput = document.getElementById('referralShareUrlInput');
  const copyReferralBtn = document.getElementById('copyReferralLinkBtn');
  const referralStatsEl = document.getElementById('referralStatsLine');
  const referralNoticeEl = document.getElementById('referralNotice');
  const voucherForm = document.getElementById('voucherRedeemForm');
  const voucherInput = document.getElementById('voucherCodeInput');
  const voucherBtn = document.getElementById('voucherRedeemBtn');
  const voucherMsgEl = document.getElementById('voucherMsg');
  const atsDownloadBtn = document.getElementById('downloadAtsCvBtn');
  const atsCardDownloadBtn = document.getElementById('downloadAtsPdfCardBtn');
  const atsTargetRoleInput = document.getElementById('atsTargetRoleInput');
  const atsToolkitCard = document.getElementById('acceleratorToolkitCard');
  const atsToolkitBadge = document.getElementById('atsToolkitBadge');
  const atsFilterGuideList = document.getElementById('atsFilterGuideList');
  const cvUploadStatusEl = document.getElementById('cvUploadStatus');

  function triggerAtsPdfDownload(triggerBtn, targetRole = '') {
    const planId = lastAccountData?.user?.planId || 'free';
    const isAdmin = lastAccountData?.user?.role === 'admin';
    if (planId !== 'accelerator_250' && !isAdmin) {
      document.querySelector('.nav-item[data-tab="billing"]')?.click();
      const accelPlan = availablePlans.find((p) => p.id === 'accelerator_250');
      if (accelPlan) directCheckout.openForPlan(accelPlan, triggerBtn);
      return;
    }
    withButtonBusy(triggerBtn, async () => {
      try {
        const res = await fetch(ENDPOINTS.profileAtsCv, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${getToken()}`
          },
          body: JSON.stringify({ targetRole: String(targetRole || '').trim() })
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || WEB_COPY.cv.atsDownloadError);
        }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'cv-ats-submitt.pdf';
        a.click();
        URL.revokeObjectURL(url);
        setNotice(cvUploadStatusEl, WEB_COPY.cv.atsDownloadOk, 'ok');
      } catch (err) {
        setNotice(cvUploadStatusEl, err.message || WEB_COPY.cv.atsDownloadError, 'err');
      }
    });
  }

  atsDownloadBtn?.addEventListener('click', () => triggerAtsPdfDownload(atsDownloadBtn, atsTargetRoleInput?.value || ''));
  atsCardDownloadBtn?.addEventListener('click', () => triggerAtsPdfDownload(atsCardDownloadBtn, atsTargetRoleInput?.value || ''));

  const extLink = document.getElementById('onboardExtLink');
  if (extLink) extLink.href = EXTENSION_STORE_URL;
  const ctLink = document.getElementById('onboardCtLink');
  if (ctLink) ctLink.href = PORTAL_ENTRY_URLS.computrabajo;
  const bumLink = document.getElementById('onboardBumLink');
  if (bumLink) bumLink.href = PORTAL_ENTRY_URLS.bumeran;
  document.getElementById('onboardGoProfileBtn')?.addEventListener('click', () => {
    document.querySelector('.nav-item[data-tab="profile"]')?.click();
  });

  // Delegación única en contenedores
  plansEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.buy-plan-btn');
    if (!btn) return;
    const plan = availablePlans.find((p) => p.id === btn.dataset.plan);
    directCheckout.openForPlan(plan, btn);
  });

  copyReferralBtn?.addEventListener('click', async () => {
    const url = referralUrlInput?.value?.trim() || '';
    if (!url) return;
    trackEvent('referral_shared', { referral_code: lastAccountData?.user?.referralCode || '' });
    try {
      await navigator.clipboard.writeText(url);
      setNotice(referralNoticeEl, WEB_COPY.landing.growth.referralCopied, 'ok');
    } catch {
      referralUrlInput?.select();
      setNotice(referralNoticeEl, WEB_COPY.landing.growth.referralCopyFallback, 'ok');
    }
  });

  voucherForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const code = voucherInput?.value?.trim().toUpperCase() || '';
    if (!code) {
      setNotice(voucherMsgEl, WEB_COPY.landing.growth.voucherMissing, 'err');
      return;
    }
    setNotice(voucherMsgEl, '');
    withButtonBusy(voucherBtn, async () => {
      try {
        const out = await apiFetch(ENDPOINTS.billingRedeemVoucher, {
          method: 'POST',
          body: JSON.stringify({ code })
        });
        if (voucherInput) voucherInput.value = '';
        trackEvent('voucher_redeemed', { code });
        const bonusCredits = Number(out?.voucher?.creditsAmount || out?.voucher?.credits || 0);
        const org = out?.voucher?.partnerOrg || 'Submitt';
        setNotice(voucherMsgEl, WEB_COPY.landing.growth.voucherRedeemed(bonusCredits, org), 'ok');
        window.postMessage({ type: MSG_TYPES.profileUpdated }, window.location.origin);
        await refreshAccountData();
      } catch (err) {
        setNotice(voucherMsgEl, err.message || WEB_COPY.common.unexpectedError, 'err');
      }
    });
  });

  tbody.addEventListener('change', async (e) => {
    const sel = e.target.closest('.app-status-select');
    if (!sel) return;
    const prevStatus = sel.dataset.prevStatus || 'applied';
    setNotice(appsMsg, '');
    sel.disabled = true;
    try {
      await apiFetch(ENDPOINTS.applicationStatus(sel.dataset.id), {
        method: 'PATCH',
        body: JSON.stringify({ status: sel.value })
      });
      sel.dataset.prevStatus = sel.value;
    } catch {
      sel.value = prevStatus;
      setNotice(appsMsg, WEB_COPY.apps.statusUpdateError, 'err');
    } finally {
      sel.disabled = false;
    }
  });

  async function refreshAccountData() {
    const activeToken = getToken();
    try {
      const [me, appsRes, plansRes, refRes] = await Promise.all([
        apiFetch(ENDPOINTS.me),
        apiFetch(ENDPOINTS.applications),
        apiFetch(ENDPOINTS.billingPlans),
        apiFetch(ENDPOINTS.growthReferralSummary).catch(() => null)
      ]);
      clearAuthLoopState();
      lastAccountData = me;

      if (refRes) {
        const fallbackShare = refRes.referralCode
          ? `${window.location.origin}/?ref=${encodeURIComponent(refRes.referralCode)}`
          : '';
        if (referralUrlInput) {
          referralUrlInput.value = refRes.shareUrl || fallbackShare;
        }
        if (referralStatsEl) {
          referralStatsEl.textContent = WEB_COPY.landing.growth.referralStats(
            Number(refRes.invitedCount || 0),
            Number(refRes.rewardedCount || 0),
            Number(refRes.creditsEarnedTotal || 0)
          );
        }
      }

      updateHeaderAndAvatar(me);
      hydrateProfileForm(me);

      const previewBtn = document.getElementById('togglePdfPreviewBtn');
      const previewWrap = document.getElementById('pdfPreviewWrap');
      const hasAnyCv = Boolean(me.hasPdf || me.cvRawText || me.profile);
      if (previewBtn) {
        previewBtn.classList.toggle('hidden', !hasAnyCv);
        previewBtn.textContent = me.hasPdf ? WEB_COPY.cv.viewPdf : WEB_COPY.cv.viewCv;
        if (!hasAnyCv && previewWrap) previewWrap.classList.add('hidden');
        if (hasAnyCv && pendingInitialPdfView) {
          pendingInitialPdfView = false;
          const url = new URL(window.location.href);
          url.searchParams.delete('view');
          history.replaceState(null, '', url.pathname + url.search);
          pdfViewer.openPreview(true);
        }
      }

      if (atsDownloadBtn) {
        const canDownloadAts = me?.user?.planId === 'accelerator_250' || me?.user?.role === 'admin';
        atsDownloadBtn.classList.toggle('hidden', !hasAnyCv);
        atsDownloadBtn.textContent = canDownloadAts ? WEB_COPY.cv.atsDownloadBtn : WEB_COPY.cv.atsLockedBtn;
      }
      if (atsToolkitCard) {
        const canDownloadAts = me?.user?.planId === 'accelerator_250' || me?.user?.role === 'admin';
        atsToolkitCard.classList.toggle('hidden', !hasAnyCv);
        if (atsToolkitBadge) {
          atsToolkitBadge.textContent = canDownloadAts ? WEB_COPY.cv.atsActiveBadge : WEB_COPY.cv.atsLockedBadge;
          atsToolkitBadge.className = `pill ${canDownloadAts ? 'pill-ok' : 'pill-accent'}`;
        }
        if (atsCardDownloadBtn) {
          atsCardDownloadBtn.textContent = canDownloadAts ? WEB_COPY.cv.atsDownloadBtn : WEB_COPY.cv.atsLockedBtn;
        }
        if (atsFilterGuideList) {
          const prefs = me?.preferences || {};
          const prof = me?.profile || {};
          const salaryTxt = prefs.expectedSalaryPen
            ? WEB_COPY.cv.filterGuideSalaryOk(prefs.expectedSalaryPen)
            : WEB_COPY.cv.filterGuideSalaryMissing;
          const expTxt = prof.yearsExperience !== null && prof.yearsExperience !== undefined
            ? WEB_COPY.cv.filterGuideExpOk(prof.yearsExperience)
            : WEB_COPY.cv.filterGuideExpMissing;
          const locTxt = WEB_COPY.cv.filterGuideLoc(prefs.district || prof.district || '', prefs.availability || '');
          atsFilterGuideList.innerHTML = [salaryTxt, expTxt, locTxt]
            .map((line) => `<li>${escapeHtml(line)}</li>`)
            .join('');
        }
      }

      availablePlans = plansRes.plans || [];
      directCheckout.configure({
        mpPublicKey: plansRes.mpPublicKey,
        directCheckoutEnabled: plansRes.directCheckoutEnabled
      });
      plansEl.innerHTML = renderPlansHtml(availablePlans);
      if (pendingInitialPlanId) {
        const targetPlan = availablePlans.find((p) => p.id === pendingInitialPlanId && p.pricePen > 0);
        pendingInitialPlanId = '';
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete('plan');
        history.replaceState(null, '', cleanUrl.pathname + cleanUrl.search);
        if (targetPlan) {
          document.querySelector('.nav-item[data-tab="billing"]')?.click();
          directCheckout.openForPlan(targetPlan);
        }
      }
      lastApplications = appsRes.applications || [];
      tbody.innerHTML = renderApplicationsRowsHtml(lastApplications);
      syncOnboardingCard(me, lastApplications);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        const out = await handleInvalidSession(activeToken, ROUTES.login);
        if (out?.loopDetected) {
          document.querySelector('.nav-item[data-tab="apps"]')?.click();
          if (appsMsg) {
            appsMsg.innerHTML = `${escapeHtml(WEB_COPY.auth.sessionExpiredNotice)} <a href="${ROUTES.login}?session_expired=1" class="btn btn-primary btn-sm ml-sm">${escapeHtml(WEB_COPY.auth.sessionExpiredAction)}</a>`;
            appsMsg.className = 'notice err';
            appsMsg.classList.remove('hidden');
          }
          tbody.innerHTML = `<tr><td colspan="6" class="small muted">${escapeHtml(WEB_COPY.auth.sessionExpiredNotice)}</td></tr>`;
        }
        return;
      }
      tbody.innerHTML = `<tr><td colspan="6" class="small muted">${escapeHtml(err.message || WEB_COPY.common.unexpectedError)}</td></tr>`;
    }
  }

  document.getElementById('webCvInput').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const check = validatePdfFile(file);
    if (!check.ok) {
      setWebCvUploadUI(false, check.error, 'err');
      e.target.value = '';
      return;
    }

    clearTimeout(cvNoticeTimer);
    setWebCvUploadUI(true, WEB_COPY.cv.uploadingNotice(file.name), '');
    try {
      const pdfBase64 = await readFileAsDataUrl(file);
      await apiFetch(ENDPOINTS.profileCv, {
        method: 'POST',
        body: JSON.stringify({ fileName: file.name, pdfBase64 })
      });
      trackEvent('cv_upload');
      setWebCvUploadUI(false, WEB_COPY.cv.uploadedNotice(file.name), 'ok');
      window.postMessage({ type: MSG_TYPES.profileUpdated }, window.location.origin);
      await refreshAccountData();
      cvNoticeTimer = setTimeout(() => document.getElementById('cvUploadStatus')?.classList.add('hidden'), 4000);
    } catch (err) {
      setWebCvUploadUI(false, err.message || WEB_COPY.common.unexpectedError, 'err');
    } finally {
      e.target.value = '';
    }
  });

  const saveProfileBtn = document.getElementById('saveProfileBtn');
  const mktOptInToggle = document.getElementById('profMarketingOptIn');
  if (mktOptInToggle) {
    mktOptInToggle.addEventListener('change', async () => {
      const msg = document.getElementById('profileMsg');
      const nextVal = Boolean(mktOptInToggle.checked);
      mktOptInToggle.disabled = true;
      try {
        await apiFetch(ENDPOINTS.profileMarketing, {
          method: 'PATCH',
          body: JSON.stringify({ marketingOptIn: nextVal })
        });
        if (lastAccountData?.user) lastAccountData.user.marketingOptIn = nextVal;
        setNotice(msg, WEB_COPY.account.marketingSaved, 'ok');
      } catch (err) {
        mktOptInToggle.checked = !nextVal;
        setNotice(msg, err.message || WEB_COPY.common.unexpectedError, 'err');
      } finally {
        mktOptInToggle.disabled = false;
      }
    });
  }

  saveProfileBtn.addEventListener('click', () => {
    const msg = document.getElementById('profileMsg');
    withButtonBusy(saveProfileBtn, async () => {
      try {
        const res = await apiFetch(ENDPOINTS.profile, {
          method: 'PUT',
          body: JSON.stringify({
            profile: {
              fullName: document.getElementById('profName').value.trim(),
              phone: document.getElementById('profPhone')?.value.trim() || '',
              yearsExperience: document.getElementById('profYears').value ? Number(document.getElementById('profYears').value) : null,
              skills: document.getElementById('profSkills').value.split(',').map((s) => s.trim()).filter(Boolean)
            },
            preferences: {
              expectedSalaryPen: document.getElementById('profSalary').value ? Number(document.getElementById('profSalary').value) : null,
              requirePublishedSalary: Boolean(document.getElementById('profRequireSalary')?.checked),
              district: document.getElementById('profDistrict').value.trim(),
              availability: document.getElementById('profAvailability').value.trim(),
              driverLicense: document.getElementById('profLicense').value.trim() || null,
              excludedKeywords: (document.getElementById('profExcluded')?.value || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
              requiredKeywords: (document.getElementById('profRequired')?.value || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
              minMatchScore: document.getElementById('profMinMatch')?.value ? Number(document.getElementById('profMinMatch').value) : 55
            }
          })
        });
        if (lastAccountData) {
          lastAccountData.profile = res.profile;
          lastAccountData.preferences = res.preferences;
          updateHeaderAndAvatar(lastAccountData);
        }
        setNotice(msg, WEB_COPY.common.saved, 'ok');
        window.postMessage({ type: MSG_TYPES.profileUpdated }, window.location.origin);
      } catch (err) {
        setNotice(msg, err.message || WEB_COPY.common.unexpectedError, 'err');
      }
    });
  });

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    if (event.data?.type === MSG_TYPES.webRefresh) {
      refreshAccountData();
    }
    if (event.data?.type === 'SUBMITT_EXT_READY' && lastAccountData) {
      syncOnboardingCard(lastAccountData, lastApplications);
    }
  });

  let sseTimer = null;
  let sse = null;
  let pageUnloaded = false;
  if (getToken() && typeof EventSource === 'function') {
    apiFetch(ENDPOINTS.eventsTicket, { method: 'POST' })
      .then(({ ticket }) => {
        if (pageUnloaded || !ticket) return;
        sse = new EventSource(`${ENDPOINTS.events}?ticket=${encodeURIComponent(ticket)}`);
        sse.addEventListener('sync', () => {
          clearTimeout(sseTimer);
          sseTimer = setTimeout(() => {
            if (!document.activeElement || !document.getElementById('tab-profile')?.contains(document.activeElement)) {
              refreshAccountData();
            } else {
              apiFetch(ENDPOINTS.me).then((me) => updateHeaderAndAvatar(me)).catch(() => {});
            }
          }, 120);
        });
      })
      .catch(() => {});
  }
  window.addEventListener('beforeunload', () => {
    pageUnloaded = true;
    clearTimeout(sseTimer);
    sse?.close();
  }, { once: true });

  refreshAccountData();
}
