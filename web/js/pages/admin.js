import { ADMIN_CREDIT_DELTAS, ENDPOINTS, ROUTES } from '../config.js';
import { WEB_COPY } from '../copy.es.js';
import { ApiError, apiFetch, clearToken, getToken } from '../api.js';
import { escapeHtml, formatDatePe, setNotice, withButtonBusy } from '../dom.js';
import { createAdminMarketingController } from './admin-marketing.js';

function renderStatsHtml(metrics) {
  return `
    <div class="stat"><div class="stat-k">${WEB_COPY.admin.stats.users}</div><div class="stat-v">${metrics.totalUsers}</div></div>
    <div class="stat"><div class="stat-k">${WEB_COPY.admin.stats.applications}</div><div class="stat-v">${metrics.totalApplications}</div></div>
    <div class="stat"><div class="stat-k">${WEB_COPY.admin.stats.aiCost}</div><div class="stat-v">${WEB_COPY.common.currencyPrefix}${metrics.totalCostPen.toFixed(3)}</div></div>
    <div class="stat"><div class="stat-k">${WEB_COPY.admin.stats.revenue}</div><div class="stat-v">${WEB_COPY.common.currencyPrefix}${metrics.revenuePen.toFixed(2)}</div></div>
  `;
}

function renderUsersRowsHtml(users) {
  return users
    .map((u) => {
      const buttons = ADMIN_CREDIT_DELTAS
        .map((cfg) => `<button class="btn ${cfg.variant} btn-sm grant-btn" data-id="${escapeHtml(u.id)}" data-delta="${cfg.delta}">${cfg.label}</button>`)
        .join('');
      return `
        <tr>
          <td><strong>${escapeHtml(u.email)}</strong><div class="small muted">${escapeHtml(u.role)}</div></td>
          <td><span class="pill">${escapeHtml(u.planId)}</span></td>
          <td><strong>${u.creditsBalance}</strong></td>
          <td><span class="pill ${u.status === 'active' ? 'pill-ok' : 'pill-warn'}">${escapeHtml(u.status)}</span></td>
          <td class="row">${buttons}</td>
        </tr>
      `;
    })
    .join('');
}

function renderPaymentsHtml(payments) {
  if (!payments.length) {
    return `<p class="muted small m-0">${WEB_COPY.admin.noPayments}</p>`;
  }

  return payments
    .map((p) => `
      <div class="notice row between wrap">
        <div>
          <strong>${escapeHtml(p.userEmail)}</strong> · ${escapeHtml(p.planName)} (${WEB_COPY.common.currencyPrefix}${p.amount})
          <div class="small muted">${escapeHtml(p.status)}</div>
        </div>
        ${p.status === 'pending' ? `
          <div class="row">
            <button class="btn btn-primary btn-sm review-pay-btn" data-id="${escapeHtml(p.id)}" data-action="approve">${WEB_COPY.admin.approve}</button>
            <button class="btn btn-ghost btn-sm review-pay-btn" data-id="${escapeHtml(p.id)}" data-action="reject">${WEB_COPY.admin.reject}</button>
          </div>
        ` : ''}
      </div>
    `)
    .join('');
}

function renderTelemetryHtml(alerts) {
  if (!alerts.length) {
    return `<p class="muted small m-0">${WEB_COPY.admin.noAlerts}</p>`;
  }
  return alerts
    .slice(0, 12)
    .map((a) => `
      <div class="notice small">
        <strong>${escapeHtml(a.portal)}</strong> · ${escapeHtml(a.issue)}
        <span class="muted">(${formatDatePe(a.createdAt)})</span>
      </div>
    `)
    .join('');
}

export function initAdminPage() {
  if (!getToken()) {
    window.location.href = ROUTES.login;
    return;
  }

  const usersBody = document.getElementById('adminUsersBody');
  const payEl = document.getElementById('adminPaymentsList');
  const telemetryEl = document.getElementById('adminTelemetryList');
  const adminActionMsg = document.getElementById('adminActionMsg');

  usersBody.addEventListener('click', (e) => {
    const btn = e.target.closest('.grant-btn');
    if (!btn) return;
    withButtonBusy(btn, async () => {
      setNotice(adminActionMsg, '');
      try {
        await apiFetch(ENDPOINTS.adminUserCredits(btn.dataset.id), {
          method: 'POST',
          body: JSON.stringify({ delta: Number(btn.dataset.delta) })
        });
        await refreshAdminOverview();
      } catch (err) {
        setNotice(adminActionMsg, err.message, 'err');
      }
    });
  });

  payEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.review-pay-btn');
    if (!btn) return;
    withButtonBusy(btn, async () => {
      setNotice(adminActionMsg, '');
      try {
        await apiFetch(ENDPOINTS.adminPaymentReview(btn.dataset.id), {
          method: 'POST',
          body: JSON.stringify({ action: btn.dataset.action })
        });
        await refreshAdminOverview();
      } catch (err) {
        setNotice(adminActionMsg, err.message, 'err');
      }
    });
  });

  async function refreshAdminOverview() {
    try {
      const data = await apiFetch(ENDPOINTS.adminOverview);
      document.getElementById('adminStats').innerHTML = renderStatsHtml(data.metrics);

      document.getElementById('llmProvider').value = data.settings.llm.provider;
      document.getElementById('llmModel').value = data.settings.llm.model;
      document.getElementById('llmBaseUrl').value = data.settings.llm.baseUrl || '';

      document.getElementById('selComputrabajo').value = JSON.stringify(data.portalConfigs?.computrabajo?.selectors || {}, null, 2);
      document.getElementById('selBumeran').value = JSON.stringify(data.portalConfigs?.bumeran?.selectors || {}, null, 2);

      usersBody.innerHTML = renderUsersRowsHtml(data.users || []);
      payEl.innerHTML = renderPaymentsHtml(data.payments || []);
      if (telemetryEl) telemetryEl.innerHTML = renderTelemetryHtml(data.telemetryAlerts || []);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearToken();
        window.location.href = ROUTES.login;
        return;
      }
      if (err instanceof ApiError && err.status === 403) {
        window.location.href = ROUTES.account;
        return;
      }
      document.getElementById('adminStats').innerHTML =
        `<p class="notice err">${escapeHtml(err.message || WEB_COPY.common.unexpectedError)}</p>`;
    }
  }

  const saveLlmBtn = document.getElementById('saveLlmBtn');
  saveLlmBtn.addEventListener('click', () => {
    const msg = document.getElementById('llmMsg');
    withButtonBusy(saveLlmBtn, async () => {
      try {
        await apiFetch(ENDPOINTS.adminLlm, {
          method: 'PUT',
          body: JSON.stringify({
            provider: document.getElementById('llmProvider').value,
            model: document.getElementById('llmModel').value.trim(),
            baseUrl: document.getElementById('llmBaseUrl').value.trim()
          })
        });
        setNotice(msg, WEB_COPY.common.updated, 'ok');
      } catch (err) {
        setNotice(msg, err.message || WEB_COPY.common.unexpectedError, 'err');
      }
    });
  });

  document.querySelectorAll('.save-portal-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const portal = btn.dataset.portal;
      const msg = document.getElementById('portalSaveMsg');
      withButtonBusy(btn, async () => {
        try {
          const raw = document.getElementById(portal === 'computrabajo' ? 'selComputrabajo' : 'selBumeran').value;
          await apiFetch(ENDPOINTS.adminPortal(portal), {
            method: 'PUT',
            body: JSON.stringify({ selectors: JSON.parse(raw) })
          });
          setNotice(msg, WEB_COPY.admin.portalUpdated(portal), 'ok');
        } catch (err) {
          setNotice(msg, err.message || WEB_COPY.common.unexpectedError, 'err');
        }
      });
    });
  });

  refreshAdminOverview();

  const marketingController = createAdminMarketingController();
  const mktNavBtn = document.querySelector('.nav-item[data-tab="marketing"]');
  let marketingLoaded = false;
  const openMarketingOnce = () => {
    if (marketingLoaded) return;
    marketingLoaded = true;
    marketingController.open();
  };
  mktNavBtn?.addEventListener('click', openMarketingOnce);
  if (new URLSearchParams(window.location.search).get('tab') === 'marketing') {
    openMarketingOnce();
  }
}
