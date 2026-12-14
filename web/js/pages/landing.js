import { ENDPOINTS, MSG_TYPES, ROUTES } from '../config.js';
import { WEB_COPY } from '../copy.es.js';
import { apiFetch, getToken } from '../api.js';
import { escapeHtml } from '../dom.js';

const CORE_LANDING_PLAN_IDS = new Set(['free', 'pack_30', 'plus_90', 'pro_150']);

function renderHeroBench(modeKey, resolvedMissing = false) {
  const scenarios = WEB_COPY.landing.benchScenarios || {};
  const data = scenarios[modeKey] || scenarios.cv_fill;
  if (!data) return;

  const isResolved = modeKey === 'missing_pause' && resolvedMissing;
  const setText = (id, value) => {
    const el = document.getElementById(id);
    if (el && typeof value === 'string') el.textContent = value;
  };

  setText('benchPortalLabel', data.portalLabel);
  setText('benchJobTitle', data.jobTitle);
  setText('benchJobMeta', data.jobMeta);
  setText('benchPanelBadge', data.panelBadge);
  setText('benchMatchBadge', isResolved ? data.resolvedMatchText : data.matchText);
  setText('benchPanelState', isResolved ? data.resolvedPanelState : data.panelState);
  setText('benchPanelNote', isResolved ? data.resolvedPanelNote : data.panelNote);
  setText('benchActionBtn', isResolved ? data.resolvedActionLabel : data.actionLabel);

  const matchEl = document.getElementById('benchMatchBadge');
  if (matchEl) {
    const tone = isResolved ? 'ok' : (data.matchTone || 'ok');
    matchEl.className = `l-bench-pill tone-${tone}`;
  }

  const fieldsEl = document.getElementById('benchFieldsList');
  if (fieldsEl && Array.isArray(data.fields)) {
    fieldsEl.innerHTML = data.fields
      .map((field, idx) => {
        const useResolved = isResolved && idx === data.fields.length - 1;
        const val = useResolved ? data.resolvedValue : field.value;
        const tag = useResolved ? data.resolvedTag : field.tag;
        const st = useResolved ? 'ok' : field.state;
        return `
          <div class="l-bench-field tone-${escapeHtml(st)}">
            <div class="l-bench-field-top">
              <span class="l-bench-field-q">${escapeHtml(field.label)}</span>
              <span class="l-bench-field-tag">${escapeHtml(tag)}</span>
            </div>
            <div class="l-bench-field-val">${escapeHtml(val)}</div>
          </div>
        `;
      })
      .join('');
  }

  const actionBtn = document.getElementById('benchActionBtn');
  if (actionBtn) {
    actionBtn.className = `btn btn-full btn-sm ${data.actionTone === 'secondary' && !isResolved ? 'btn-secondary' : 'btn-primary'}`;
    actionBtn.dataset.interactiveResolve = modeKey === 'missing_pause' && !isResolved ? '1' : '0';
  }
}

function renderPricingCards(plans, isLoggedIn) {
  const container = document.getElementById('landingPlansGrid');
  if (!container || !Array.isArray(plans) || !plans.length) return;
  const corePlans = plans.filter((p) => CORE_LANDING_PLAN_IDS.has(p.id));
  const listToRender = corePlans.length ? corePlans : plans.slice(0, 4);
  const copy = WEB_COPY.landing.pricing;

  container.innerHTML = listToRender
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
  const packCta = document.getElementById('pricingPackCta');
  if (packCta) packCta.href = `${ROUTES.account}?tab=billing&plan=accelerator_250`;
}

export function initLandingPage() {
  let cachedPlans = null;
  let currentBenchMode = 'cv_fill';
  let resolvedMissingDemo = false;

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

  const tabsWrap = document.getElementById('heroBenchTabs');
  if (tabsWrap) {
    renderHeroBench(currentBenchMode, resolvedMissingDemo);
    tabsWrap.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-bench-mode]');
      if (!btn) return;
      currentBenchMode = btn.dataset.benchMode || 'cv_fill';
      resolvedMissingDemo = false;
      tabsWrap.querySelectorAll('[data-bench-mode]').forEach((item) => {
        const isCurrent = item === btn;
        item.classList.toggle('active', isCurrent);
        item.setAttribute('aria-selected', isCurrent ? 'true' : 'false');
      });
      renderHeroBench(currentBenchMode, resolvedMissingDemo);
    });
  }

  const benchActionBtn = document.getElementById('benchActionBtn');
  if (benchActionBtn) {
    benchActionBtn.addEventListener('click', () => {
      if (benchActionBtn.dataset.interactiveResolve === '1') {
        resolvedMissingDemo = true;
        renderHeroBench('missing_pause', true);
      } else {
        const targetHref = getToken() ? ROUTES.account : `${ROUTES.login}?mode=register`;
        window.location.href = targetHref;
      }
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
