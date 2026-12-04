import { ENDPOINTS, ROUTES } from '../config.js';
import { WEB_COPY } from '../copy.es.js';
import { apiFetch, getToken } from '../api.js';
import { escapeHtml } from '../dom.js';

function renderPreviewStage(modeKey) {
  const data = WEB_COPY.landing.previewModes[modeKey] || WEB_COPY.landing.previewModes.single;
  const setText = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  };
  setText('mockPortalTitle', data.portalTitle);
  setText('mockPortalMeta', data.portalMeta);
  setText('mockMatchBadge', data.matchBadge);
  setText('mockStepState', data.stepState);
  setText('mockQ1Label', data.q1Label);
  setText('mockQ1Value', data.q1Value);
  setText('mockQ2Label', data.q2Label);
  setText('mockQ2Value', data.q2Value);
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
      const badgeText = isFeatured ? copy.recommendedTag : (isFree ? copy.freeBadge : '');
      const billingText = isFree
        ? copy.dailyLimitLabel(plan.dailyLimit)
        : `${plan.billingType === 'monthly' ? copy.billingMonthly : copy.billingOnce} · ${copy.dailyLimitLabel(plan.dailyLimit)}`;
      const ctaHref = isLoggedIn ? `${ROUTES.account}#billing` : (isFree ? `${ROUTES.login}?mode=register` : `${ROUTES.login}?mode=register`);
      const ctaLabel = isLoggedIn ? copy.accountCta : (isFree ? copy.freeCta : copy.paidCta);

      return `
        <article class="l-plan-card ${isFeatured ? 'featured' : ''}">
          <div class="l-plan-head">
            <h3 class="l-plan-name">${escapeHtml(plan.name)}</h3>
            ${badgeText ? `<span class="pill ${isFeatured ? 'pill-accent' : ''}">${escapeHtml(badgeText)}</span>` : ''}
          </div>
          <div class="l-plan-price">${escapeHtml(isFree ? copy.priceFree : copy.pricePen(plan.pricePen))}</div>
          <p class="l-plan-sub">${escapeHtml(billingText)}</p>
          <p class="l-plan-desc">${escapeHtml(plan.description)}</p>
          <ul class="l-plan-list">
            <li>${escapeHtml(copy.creditsLabel(plan.credits))}</li>
            <li>${escapeHtml(copy.dailyLimitLabel(plan.dailyLimit))}</li>
          </ul>
          <a href="${escapeHtml(ctaHref)}" class="btn ${isFeatured ? 'btn-primary' : 'btn-secondary'} btn-full">${escapeHtml(ctaLabel)}</a>
        </article>
      `;
    })
    .join('');
}

export function initLandingPage() {
  const token = getToken();
  const navAuthBtn = document.getElementById('navAuthLink');
  if (token && navAuthBtn) {
    navAuthBtn.textContent = WEB_COPY.landing.navAccount;
    navAuthBtn.href = ROUTES.account;
  }

  const mobileToggle = document.getElementById('mobileNavBtn');
  const navDrawer = document.getElementById('landingNavLinks');
  mobileToggle?.addEventListener('click', () => {
    const isOpen = navDrawer?.classList.toggle('open');
    mobileToggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  });
  navDrawer?.addEventListener('click', (e) => {
    if (e.target.closest('a')) {
      navDrawer.classList.remove('open');
      mobileToggle?.setAttribute('aria-expanded', 'false');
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
    .then((res) => renderPricingCards(res?.plans || [], Boolean(token)))
    .catch(() => {
      // Mantiene las tarjetas estáticas de respaldo si el API no responde
    });
}
