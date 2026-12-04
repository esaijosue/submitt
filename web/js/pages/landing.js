import { ENDPOINTS, MSG_TYPES, ROUTES } from '../config.js';
import { WEB_COPY } from '../copy.es.js?v=4';
import { apiFetch, getToken } from '../api.js';
import { escapeHtml } from '../dom.js';

function renderPreviewStage(modeKey) {
  const data = WEB_COPY.landing.previewModes[modeKey] || WEB_COPY.landing.previewModes.single;
  const setText = (id, value) => {
    const el = document.getElementById(id);
    if (el && typeof value === 'string') el.textContent = value;
  };
  setText('mockBrowserUrl', data.browserUrl);
  setText('mockPortalTag', data.portalTag);
  setText('mockPortalTitle', data.portalTitle);
  setText('mockPortalMeta', data.portalMeta);
  setText('mockMatchBadge', data.matchBadge);
  setText('mockStepState', data.stepState);
  setText('mockQ1Label', data.q1Label);
  setText('mockQ1Value', data.q1Value);
  setText('mockQ1Source', data.q1Source);
  setText('mockQ2Label', data.q2Label);
  setText('mockQ2Value', data.q2Value);
  setText('mockQ2Source', data.q2Source);
  setText('mockQ3Label', data.q3Label);
  setText('mockQ3Value', data.q3Value);
  setText('mockQ3Source', data.q3Source);
  setText('mockFooterNote', data.footerNote);
  setText('mockCtaLabel', data.ctaLabel);
}

function renderPricingCards(plans, isLoggedIn) {
  const container = document.getElementById('landingPlansGrid');
  if (!container || !Array.isArray(plans) || !plans.length) return;
  const copy = WEB_COPY.landing.pricing;

  container.innerHTML = plans
    .map((plan) => {
      const isFree = Number(plan.pricePen || 0) <= 0;
      const isFeatured = plan.id === 'pro_150';
      const billingText = isFree
        ? `${copy.creditsLabel(plan.credits)} · ${copy.dailyLimitLabel(plan.dailyLimit)}`
        : `${copy.creditsLabel(plan.credits)} · ${plan.billingType === 'monthly' ? copy.billingMonthly : copy.billingOnce} · ${copy.dailyLimitLabel(plan.dailyLimit)}`;
      const ctaHref = isLoggedIn ? `${ROUTES.account}?tab=billing` : `${ROUTES.login}?mode=register`;
      const ctaLabel = isLoggedIn ? copy.accountCta : (isFree ? copy.freeCta : copy.paidCta);

      return `
        <article class="l-plan-card ${isFeatured ? 'featured' : ''}">
          <div class="l-plan-head">
            <h3 class="l-plan-name">${escapeHtml(plan.name)}</h3>
            ${isFeatured ? `<span class="pill pill-accent">${escapeHtml(copy.recommendedTag)}</span>` : ''}
          </div>
          <div class="l-plan-price">${escapeHtml(isFree ? copy.priceFree : copy.pricePen(plan.pricePen))}</div>
          <p class="l-plan-sub">${escapeHtml(billingText)}</p>
          <p class="l-plan-desc">${escapeHtml(plan.description)}</p>
          <a href="${escapeHtml(ctaHref)}" class="btn ${isFeatured ? 'btn-primary' : 'btn-secondary'} btn-full">${escapeHtml(ctaLabel)}</a>
        </article>
      `;
    })
    .join('');
}

function syncNavAuthLinks(isLoggedIn) {
  if (!isLoggedIn) return;
  [document.getElementById('navAuthLink'), document.getElementById('navMobileAuthLink')].forEach((el) => {
    if (!el) return;
    el.textContent = WEB_COPY.landing.navAccount;
    el.href = ROUTES.account;
  });
}

export function initLandingPage() {
  let cachedPlans = null;
  const syncAuthUi = () => {
    const isLoggedIn = Boolean(getToken());
    syncNavAuthLinks(isLoggedIn);
    if (cachedPlans) renderPricingCards(cachedPlans, isLoggedIn);
  };

  syncAuthUi();

  window.addEventListener('message', (event) => {
    if (event.source === window && event.data?.type === MSG_TYPES.webRefresh) {
      syncAuthUi();
    }
  });

  const tabsWrap = document.getElementById('heroModeTabs');
  if (tabsWrap) {
    renderPreviewStage('single');
    tabsWrap.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-preview-mode]');
      if (!btn) return;
      tabsWrap.querySelectorAll('[data-preview-mode]').forEach((item) => {
        item.classList.toggle('active', item === btn);
      });
      renderPreviewStage(btn.dataset.previewMode);
    });
  }

  apiFetch(ENDPOINTS.billingPlans)
    .then((res) => {
      cachedPlans = res?.plans || [];
      renderPricingCards(cachedPlans, Boolean(getToken()));
    })
    .catch(() => {
      // Mantiene las tarjetas estáticas de respaldo si el API no responde
    });
}
