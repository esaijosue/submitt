import { ENDPOINTS } from '../config.js';
import { WEB_COPY } from '../copy.es.js';
import { apiFetch } from '../api.js';
import { trackEvent } from '../analytics.js';
import { setNotice, withButtonBusy } from '../dom.js';

export function initAlliancesPage() {
  const form = document.getElementById('allianceInquiryForm');
  const statusEl = document.getElementById('allianceStatus');
  const submitBtn = document.getElementById('allianceSubmitBtn');
  if (!form || !statusEl) return;

  document.querySelectorAll('.preset-b2b-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const typeSel = document.getElementById('allianceType');
      const volInput = document.getElementById('allianceVolume');
      if (typeSel && btn.dataset.type) typeSel.value = btn.dataset.type;
      if (volInput && btn.dataset.volume) volInput.value = btn.dataset.volume;
      form.scrollIntoView({ behavior: 'smooth', block: 'center' });
      document.getElementById('allianceOrg')?.focus();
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
