import { ADMIN_CREDIT_DELTAS, ENDPOINTS, ROUTES } from '../config.js';
import { WEB_COPY } from '../copy.es.js';
import { ApiError, apiFetch, clearAuthLoopState, getToken, handleInvalidSession } from '../api.js';
import { escapeHtml, formatDatePe, setNotice, withButtonBusy } from '../dom.js';
import { createAdminMarketingController } from './admin-marketing.js';
import { createAdminGrowthController } from './admin-growth.js';

function renderStatsHtml(metrics) {
  return `
    <div class="stat"><div class="stat-k">${WEB_COPY.admin.stats.users}</div><div class="stat-v">${metrics.totalUsers}</div></div>
    <div class="stat"><div class="stat-k">${WEB_COPY.admin.stats.applications}</div><div class="stat-v">${metrics.totalApplications}</div></div>
    <div class="stat"><div class="stat-k">${WEB_COPY.admin.stats.aiCost}</div><div class="stat-v">${WEB_COPY.common.currencyPrefix}${metrics.totalCostPen.toFixed(3)}</div></div>
    <div class="stat"><div class="stat-k">${WEB_COPY.admin.stats.revenue}</div><div class="stat-v">${WEB_COPY.common.currencyPrefix}${metrics.revenuePen.toFixed(2)}</div></div>
  `;
}

function renderPlanOptionsHtml(plans, currentPlanId) {
  const copy = WEB_COPY.admin.users;
  const source = Array.isArray(plans) && plans.length
    ? plans
    : [{ id: currentPlanId || 'free', name: currentPlanId || 'free', credits: 0 }];
  return source
    .map((pl) => {
      const selected = pl.id === currentPlanId ? 'selected' : '';
      return `<option value="${escapeHtml(pl.id)}" ${selected}>${escapeHtml(copy.planOption(pl.name, pl.credits))}</option>`;
    })
    .join('');
}

function renderUsersRowsHtml(users, plans) {
  const copy = WEB_COPY.admin.users;
  if (!users.length) {
    return `<tr><td colspan="5" class="muted small">${escapeHtml(copy.emptyMatch)}</td></tr>`;
  }
  return users
    .map((u) => {
      const creditButtons = ADMIN_CREDIT_DELTAS
        .map((cfg) => `<button type="button" class="btn ${cfg.variant} btn-sm grant-btn" data-id="${escapeHtml(u.id)}" data-delta="${cfg.delta}">${cfg.label}</button>`)
        .join('');
      const planOptions = renderPlanOptionsHtml(plans, u.planId);
      const expiryHtml = u.creditsExpiresAt
        ? ` · ${escapeHtml(copy.expiresPrefix(formatDatePe(u.creditsExpiresAt)))}`
        : '';
      const nameHtml = u.fullName && u.fullName !== u.email ? ` · ${escapeHtml(u.fullName)}` : '';
      const deleteBtnHtml = u.role !== 'admin'
        ? `<button type="button" class="btn btn-danger btn-sm delete-user-btn" data-id="${escapeHtml(u.id)}" data-email="${escapeHtml(u.email)}">${escapeHtml(copy.deleteBtn)}</button>`
        : '';

      return `
        <tr>
          <td>
            <strong>${escapeHtml(u.email)}</strong>
            <div class="small muted">${escapeHtml(u.role)}${nameHtml}${expiryHtml}</div>
          </td>
          <td>
            <div class="row gap-sm">
              <select class="admin-plan-select" data-id="${escapeHtml(u.id)}" aria-label="${escapeHtml(u.email)}">
                ${planOptions}
              </select>
              <button type="button" class="btn btn-secondary btn-sm assign-plan-btn" data-id="${escapeHtml(u.id)}" data-email="${escapeHtml(u.email)}">${escapeHtml(copy.assignBtn)}</button>
            </div>
          </td>
          <td>
            <strong>${u.creditsBalance}</strong>
            <div class="small muted">${u.dailyLimit}/día</div>
          </td>
          <td><span class="pill ${u.status === 'active' ? 'pill-ok' : 'pill-warn'}">${escapeHtml(u.status)}</span></td>
          <td>
            <div class="row wrap gap-sm">
              ${creditButtons}
              <button type="button" class="btn btn-secondary btn-sm reset-pass-btn" data-id="${escapeHtml(u.id)}" data-email="${escapeHtml(u.email)}">${escapeHtml(copy.resetBtn)}</button>
              ${deleteBtnHtml}
            </div>
          </td>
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
  const usersSearchEl = document.getElementById('adminUsersSearch');
  const usersCountEl = document.getElementById('adminUsersCount');
  const payEl = document.getElementById('adminPaymentsList');
  const telemetryEl = document.getElementById('adminTelemetryList');
  const adminActionMsg = document.getElementById('adminActionMsg');
  const confirmModal = document.getElementById('adminConfirmModal');
  const confirmTitle = document.getElementById('adminConfirmTitle');
  const confirmText = document.getElementById('adminConfirmText');
  const confirmOkBtn = document.getElementById('adminConfirmOkBtn');
  const confirmCancelBtn = document.getElementById('adminConfirmCancelBtn');
  const confirmCancelX = document.getElementById('adminConfirmCancelX');

  let cachedUsers = [];
  let cachedPlans = [];
  let pendingConfirmAction = null;

  function renderFilteredUsers() {
    const query = String(usersSearchEl?.value || '').trim().toLowerCase();
    const filtered = query
      ? cachedUsers.filter((u) => {
          const haystack = `${u.email} ${u.fullName || ''} ${u.planId || ''} ${u.role || ''}`.toLowerCase();
          return haystack.includes(query);
        })
      : cachedUsers;
    if (usersCountEl) {
      usersCountEl.textContent = WEB_COPY.admin.users.countLabel(filtered.length, cachedUsers.length);
    }
    usersBody.innerHTML = renderUsersRowsHtml(filtered, cachedPlans);
  }

  function closeConfirmModal() {
    pendingConfirmAction = null;
    confirmModal?.classList.add('hidden');
  }

  function openConfirmModal({ title, body, okLabel, danger = false, onConfirm }) {
    if (!confirmModal) {
      void onConfirm();
      return;
    }
    confirmTitle.textContent = title;
    confirmText.textContent = body;
    confirmOkBtn.textContent = okLabel;
    confirmOkBtn.className = `btn ${danger ? 'btn-danger' : 'btn-primary'} btn-sm`;
    pendingConfirmAction = onConfirm;
    confirmModal.classList.remove('hidden');
  }

  confirmCancelBtn?.addEventListener('click', closeConfirmModal);
  confirmCancelX?.addEventListener('click', closeConfirmModal);
  confirmModal?.addEventListener('click', (e) => {
    if (e.target === confirmModal) closeConfirmModal();
  });
  confirmOkBtn?.addEventListener('click', () => {
    if (!pendingConfirmAction) return;
    const actionFn = pendingConfirmAction;
    withButtonBusy(confirmOkBtn, async () => {
      try {
        await actionFn();
      } finally {
        closeConfirmModal();
      }
    });
  });

  usersSearchEl?.addEventListener('input', renderFilteredUsers);

  usersBody.addEventListener('click', (e) => {
    const grantBtn = e.target.closest('.grant-btn');
    if (grantBtn) {
      withButtonBusy(grantBtn, async () => {
        setNotice(adminActionMsg, '');
        try {
          await apiFetch(ENDPOINTS.adminUserCredits(grantBtn.dataset.id), {
            method: 'POST',
            body: JSON.stringify({ delta: Number(grantBtn.dataset.delta) })
          });
          await refreshAdminOverview();
        } catch (err) {
          setNotice(adminActionMsg, err.message, 'err');
        }
      });
      return;
    }

    const assignPlanBtn = e.target.closest('.assign-plan-btn');
    if (assignPlanBtn) {
      const userId = assignPlanBtn.dataset.id;
      const userEmail = assignPlanBtn.dataset.email || '';
      const row = assignPlanBtn.closest('tr');
      const selectEl = row?.querySelector('.admin-plan-select');
      const planId = selectEl?.value || '';
      if (!planId) return;

      withButtonBusy(assignPlanBtn, async () => {
        setNotice(adminActionMsg, '');
        try {
          const out = await apiFetch(ENDPOINTS.adminUserPlan(userId), {
            method: 'POST',
            body: JSON.stringify({ planId })
          });
          const planMeta = cachedPlans.find((p) => p.id === planId);
          await refreshAdminOverview();
          setNotice(
            adminActionMsg,
            WEB_COPY.admin.users.planAssigned(userEmail, planMeta?.name || planId, out.user?.creditsBalance ?? 0),
            'ok'
          );
        } catch (err) {
          setNotice(adminActionMsg, err.message, 'err');
        }
      });
      return;
    }

    const resetBtn = e.target.closest('.reset-pass-btn');
    if (resetBtn) {
      const userId = resetBtn.dataset.id;
      const userEmail = resetBtn.dataset.email || '';
      const uCopy = WEB_COPY.admin.users;
      openConfirmModal({
        title: uCopy.resetConfirmTitle,
        body: uCopy.resetConfirmBody(userEmail),
        okLabel: uCopy.resetConfirmBtn,
        onConfirm: async () => {
          setNotice(adminActionMsg, '');
          try {
            const out = await apiFetch(ENDPOINTS.adminUserPasswordReset(userId), { method: 'POST' });
            const msg = out.sent
              ? uCopy.resetEmailSent(userEmail)
              : uCopy.resetLinkFallback(userEmail, out.resetUrl || '');
            setNotice(adminActionMsg, msg, 'ok');
          } catch (err) {
            setNotice(adminActionMsg, err.message, 'err');
          }
        }
      });
      return;
    }

    const deleteBtn = e.target.closest('.delete-user-btn');
    if (deleteBtn) {
      const userId = deleteBtn.dataset.id;
      const userEmail = deleteBtn.dataset.email || '';
      const uCopy = WEB_COPY.admin.users;
      openConfirmModal({
        title: uCopy.deleteConfirmTitle,
        body: uCopy.deleteConfirmBody(userEmail),
        okLabel: uCopy.deleteConfirmBtn,
        danger: true,
        onConfirm: async () => {
          setNotice(adminActionMsg, '');
          try {
            await apiFetch(ENDPOINTS.adminUserDelete(userId), { method: 'DELETE' });
            await refreshAdminOverview();
            setNotice(adminActionMsg, uCopy.userDeleted(userEmail), 'ok');
          } catch (err) {
            setNotice(adminActionMsg, err.message, 'err');
          }
        }
      });
    }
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
    const activeToken = getToken();
    try {
      const data = await apiFetch(ENDPOINTS.adminOverview);
      clearAuthLoopState();
      document.getElementById('adminStats').innerHTML = renderStatsHtml(data.metrics);

      document.getElementById('llmProvider').value = data.settings.llm.provider;
      document.getElementById('llmModel').value = data.settings.llm.model;
      document.getElementById('llmBaseUrl').value = data.settings.llm.baseUrl || '';

      document.getElementById('selComputrabajo').value = JSON.stringify(data.portalConfigs?.computrabajo?.selectors || {}, null, 2);
      document.getElementById('selBumeran').value = JSON.stringify(data.portalConfigs?.bumeran?.selectors || {}, null, 2);

      cachedUsers = data.users || [];
      cachedPlans = data.plans || [];
      renderFilteredUsers();
      payEl.innerHTML = renderPaymentsHtml(data.payments || []);
      if (telemetryEl) telemetryEl.innerHTML = renderTelemetryHtml(data.telemetryAlerts || []);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        const out = await handleInvalidSession(activeToken, ROUTES.login);
        if (out?.loopDetected) {
          document.getElementById('adminStats').innerHTML = `
            <p class="notice err">
              ${escapeHtml(WEB_COPY.auth.sessionExpiredNotice)}
              <a href="${ROUTES.login}?session_expired=1" class="btn btn-primary btn-sm ml-sm">${escapeHtml(WEB_COPY.auth.sessionExpiredAction)}</a>
            </p>
          `;
        }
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

  const growthController = createAdminGrowthController({ onChanged: refreshAdminOverview });
  const growthNavBtn = document.querySelector('.nav-item[data-tab="growth"]');
  let growthLoaded = false;
  const openGrowthOnce = () => {
    if (growthLoaded) return;
    growthLoaded = true;
    growthController.open();
  };
  growthNavBtn?.addEventListener('click', openGrowthOnce);
  if (new URLSearchParams(window.location.search).get('tab') === 'growth') {
    openGrowthOnce();
  }
}
