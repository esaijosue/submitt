import { ENDPOINTS } from '../config.js';
import { WEB_COPY } from '../copy.es.js';
import { apiFetch } from '../api.js';
import { trackEvent } from '../analytics.js';
import { setNotice, withButtonBusy } from '../dom.js';

function initPartnerCalculator(jumpToInquiry) {
  const copy = WEB_COPY.landing.growth.alliances;
  const calcCard = document.getElementById('partnerCalcCard');
  if (!calcCard) return;

  let sales = 30;
  let ticket = 25;
  let batch = 50;

  const creatorPane = document.getElementById('calcCreatorPane');
  const b2bPane = document.getElementById('calcB2bPane');
  const creatorTotalEl = document.getElementById('calcCreatorTotal');
  const creatorMetaEl = document.getElementById('calcCreatorMeta');
  const creatorLinkEl = document.getElementById('calcCreatorLink');
  const b2bTotalEl = document.getElementById('calcB2bTotal');
  const b2bUnitEl = document.getElementById('calcB2bUnit');
  const b2bSavingsEl = document.getElementById('calcB2bSavings');
  const b2bCreditsEl = document.getElementById('calcB2bCredits');

  const renderCalc = () => {
    const commission = Math.round(sales * ticket * 0.3);
    if (creatorTotalEl) creatorTotalEl.textContent = copy.creatorMetricMonthly(commission);
    if (creatorMetaEl) creatorMetaEl.textContent = copy.creatorBreakdown(sales, sales * 10);
    if (creatorLinkEl) creatorLinkEl.textContent = copy.creatorSampleLink(sales);

    const b2bInfo = copy.b2bPackDetails?.[batch] || copy.b2bPackDetails[50];
    if (b2bInfo) {
      if (b2bTotalEl) b2bTotalEl.textContent = b2bInfo.total;
      if (b2bUnitEl) b2bUnitEl.textContent = `${b2bInfo.unit} c/u`;
      if (b2bSavingsEl) b2bSavingsEl.textContent = b2bInfo.savings;
      if (b2bCreditsEl) b2bCreditsEl.textContent = b2bInfo.creditsTotal;
    }
  };

  calcCard.querySelectorAll('[data-calc-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      const mode = tab.dataset.calcTab || 'creator';
      calcCard.querySelectorAll('[data-calc-tab]').forEach((item) => {
        const active = item === tab;
        item.classList.toggle('active', active);
        item.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      creatorPane?.classList.toggle('hidden', mode !== 'creator');
      b2bPane?.classList.toggle('hidden', mode !== 'b2b');
    });
  });

  document.getElementById('calcSalesPicks')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-sales]');
    if (!btn) return;
    sales = Number(btn.dataset.sales || 30);
    document.querySelectorAll('#calcSalesPicks .l-calc-pick').forEach((b) => b.classList.toggle('active', b === btn));
    renderCalc();
  });

  document.getElementById('calcTicketPicks')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ticket]');
    if (!btn) return;
    ticket = Number(btn.dataset.ticket || 25);
    document.querySelectorAll('#calcTicketPicks .l-calc-pick').forEach((b) => b.classList.toggle('active', b === btn));
    renderCalc();
  });

  document.getElementById('calcBatchPicks')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-batch]');
    if (!btn) return;
    batch = Number(btn.dataset.batch || 50);
    document.querySelectorAll('#calcBatchPicks .l-calc-pick').forEach((b) => b.classList.toggle('active', b === btn));
    renderCalc();
  });

  document.getElementById('calcCreatorCta')?.addEventListener('click', () => {
    jumpToInquiry('creator', `${sales} ventas/mes estimadas`);
  });

  document.getElementById('calcB2bCta')?.addEventListener('click', () => {
    const info = copy.b2bPackDetails?.[batch];
    jumpToInquiry(batch === 100 ? 'school' : 'b2b', info?.presetVal || `${batch} códigos Plus`);
  });

  renderCalc();
}

export function initAlliancesPage() {
  const form = document.getElementById('allianceInquiryForm');
  const statusEl = document.getElementById('allianceStatus');
  const submitBtn = document.getElementById('allianceSubmitBtn');
  if (!form || !statusEl) return;

  const jumpToInquiry = (typeVal, volumeVal) => {
    const typeSel = document.getElementById('allianceType');
    const volInput = document.getElementById('allianceVolume');
    if (typeSel && typeVal) typeSel.value = typeVal;
    if (volInput && volumeVal) volInput.value = volumeVal;
    form.scrollIntoView({ behavior: 'smooth', block: 'center' });
    document.getElementById('allianceOrg')?.focus();
  };

  initPartnerCalculator(jumpToInquiry);

  document.querySelectorAll('.preset-b2b-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      jumpToInquiry(btn.dataset.type, btn.dataset.volume);
    });
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const type = document.getElementById('allianceType')?.value || 'b2b';
    const name = document.getElementById('allianceName')?.value.trim() || '';
    const email = document.getElementById('allianceEmail')?.value.trim() || '';
    const phone = document.getElementById('alliancePhone')?.value.trim() || '';
    const orgName = document.getElementById('allianceOrg')?.value.trim() || '';
    const volume = document.getElementById('allianceVolume')?.value.trim() || '';
    const message = document.getElementById('allianceMessage')?.value.trim() || '';

    if (name.length < 2 || !email || !orgName) {
      setNotice(statusEl, WEB_COPY.landing.growth.alliances.missingFields, 'err');
      return;
    }

    setNotice(statusEl, '');
    withButtonBusy(submitBtn, async () => {
      try {
        await apiFetch(ENDPOINTS.growthInquiry, {
          method: 'POST',
          body: JSON.stringify({ type, name, email, phone, orgName, volume, message })
        });
        trackEvent('alliance_inquiry_submitted', { type });
        form.reset();
        setNotice(statusEl, WEB_COPY.landing.growth.alliances.sentOk, 'ok');
      } catch (err) {
        setNotice(statusEl, err.message || WEB_COPY.common.unexpectedError, 'err');
      }
    });
  });
}
