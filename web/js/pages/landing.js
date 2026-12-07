import { ENDPOINTS, MSG_TYPES, ROUTES } from '../config.js';
import { WEB_COPY } from '../copy.es.js';
import { apiFetch, getToken } from '../api.js';
import { escapeHtml } from '../dom.js';

function renderPreviewStage(modeKey) {
  const data = WEB_COPY.landing.previewModes[modeKey] || WEB_COPY.landing.previewModes.single;
  const setText = (id, value) => {
    const el = document.getElementById(id);
    if (el && typeof value === 'string') el.textContent = value;
  };
  setText('showcaseHeading', data.heading);
  setText('showcaseSummary', data.summary);
  setText('mockBrowserUrl', data.browserUrl);
  setText('mockPortalTag', data.portalTag);
  setText('mockPortalTitle', data.portalTitle);
  setText('mockPortalMeta', data.portalMeta);
  setText('mockMatchBadge', data.matchBadge);
  setText('mockStepState', data.stepState);
  setText('mockQ1Label', data.row1Label);
  setText('mockQ1Value', data.row1Value);
  setText('mockQ2Label', data.row2Label);
  setText('mockQ2Value', data.row2Value);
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
      const isOnce = plan.billingType === 'once';
      const isFeatured = plan.id === 'plus_90';
      const cycleText = isOnce ? copy.billingOnceCycle : copy.billingMonthlyCycle;
      const extraFeatures = Array.isArray(copy.planFeatures?.[plan.id]) ? copy.planFeatures[plan.id] : [];
      const specs = [
        isOnce ? copy.creditsOnceLabel(plan.credits) : copy.creditsLabel(plan.credits),
        copy.dailyLimitLabel(plan.dailyLimit),
        ...extraFeatures
      ];
      const ctaHref = isLoggedIn ? (isFree ? ROUTES.account : `${ROUTES.account}?tab=billing`) : `${ROUTES.login}?mode=register`;
      const ctaLabel = isLoggedIn ? (isFree ? copy.accountFreeCta : copy.accountCta) : (isFree ? copy.freeCta : copy.paidCta);

      return `
        <article class="l-plan-card ${isFeatured ? 'featured' : ''}">
          <div class="l-plan-head">
            <h3 class="l-plan-name">${escapeHtml(plan.name)}</h3>
            ${isFeatured ? `<span class="pill pill-accent">${escapeHtml(copy.recommendedTag)}</span>` : ''}
          </div>
          <div class="l-plan-price-row">
            <span class="l-plan-price">${escapeHtml(isFree ? copy.priceFree : copy.pricePen(plan.pricePen))}</span>
            ${cycleText ? `<span class="l-plan-cycle">${escapeHtml(cycleText)}</span>` : ''}
          </div>
          <p class="l-plan-desc">${escapeHtml(plan.description)}</p>
          <ul class="l-plan-specs">
            ${specs.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
          </ul>
          <a href="${escapeHtml(ctaHref)}" class="btn ${isFeatured ? 'btn-primary' : 'btn-secondary'} btn-full">${escapeHtml(ctaLabel)}</a>
        </article>
      `;
    })
    .join('');
}

function syncNavAuthLinks(isLoggedIn) {
  if (!isLoggedIn) return;
  const navAuth = document.getElementById('navAuthLink');
  if (navAuth) navAuth.classList.add('hidden');
  const mobileAuth = document.getElementById('navMobileAuthLink');
  if (mobileAuth) {
    mobileAuth.textContent = WEB_COPY.landing.navAccount;
    mobileAuth.href = ROUTES.account;
  }
  document.querySelectorAll('a[data-logged-cta]').forEach((el) => {
    el.textContent = WEB_COPY.landing.ctaAccount;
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
        const isCurrent = item === btn;
        item.classList.toggle('active', isCurrent);
        item.setAttribute('aria-selected', isCurrent ? 'true' : 'false');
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
