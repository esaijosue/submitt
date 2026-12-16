import { ADMIN_CREDIT_DELTAS, ENDPOINTS, ROUTES } from '../config.js';
import { WEB_COPY } from '../copy.es.js';
import { ApiError, apiFetch, clearAuthLoopState, getToken, handleInvalidSession } from '../api.js';
import { escapeHtml, formatDatePe, setNotice, withButtonBusy } from '../dom.js';
import { createAdminMarketingController } from './admin-marketing.js';
import { createAdminGrowthController } from './admin-growth.js';

function safeExternalUrl(url) {
  const raw = String(url || '').trim();
  return /^https?:\/\//i.test(raw) ? raw : '';
}

function sanitizeCsvCell(value) {
  let str = String(value ?? '').replace(/\r?\n/g, ' ');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

function formatSourceLabel(user) {
  const copy = WEB_COPY.admin.sources;
  if (user.signupSource) return user.signupSource;
  if (user.referredBy) return `ref:${user.referredBy}`;
  if (user.authMethod === 'google') return copy.google;
  return copy.direct;
}

function buildNetworkCounts(users) {
  const counts = new Map();
  for (const u of users) {
    if (u.signupNetwork) {
      counts.set(u.signupNetwork, (counts.get(u.signupNetwork) || 0) + 1);
    }
  }
  return counts;
}

function renderStatsHtml(metrics) {
  const sCopy = WEB_COPY.admin.stats;
  const totalTokens = Number(metrics.totalInputTokens || 0) + Number(metrics.totalOutputTokens || 0);
  return `
    <div class="stat">
      <div class="stat-k">${escapeHtml(sCopy.users)}</div>
      <div class="stat-v">${metrics.totalUsers}</div>
      <div class="stat-sub">${escapeHtml(sCopy.usersTodayLabel(metrics.users24h || 0))} · ${escapeHtml(sCopy.usersWithCvLabel(metrics.usersWithCv || 0))}</div>
    </div>
    <div class="stat">
      <div class="stat-k">${escapeHtml(sCopy.applications)}</div>
      <div class="stat-v">${metrics.totalApplications}</div>
      <div class="stat-sub">${escapeHtml(sCopy.tokensTotalLabel(totalTokens.toLocaleString('es-PE')))}</div>
    </div>
    <div class="stat">
      <div class="stat-k">${escapeHtml(sCopy.aiCost)}</div>
      <div class="stat-v">${WEB_COPY.common.currencyPrefix}${Number(metrics.totalCostPen || 0).toFixed(3)}</div>
      <div class="stat-sub">${escapeHtml(sCopy.usdCostLabel(metrics.totalCostUsd))}</div>
    </div>
    <div class="stat">
      <div class="stat-k">${escapeHtml(sCopy.revenue)}</div>
      <div class="stat-v">${WEB_COPY.common.currencyPrefix}${Number(metrics.revenuePen || 0).toFixed(2)}</div>
      <div class="stat-sub">${escapeHtml(sCopy.pendingPaymentsLabel(metrics.pendingPaymentsCount || 0))}</div>
    </div>
    <div class="stat">
      <div class="stat-k">${escapeHtml(sCopy.evalLeadsTitle)}</div>
      <div class="stat-v">${metrics.cvEvalLeadsCount || 0}</div>
      <div class="stat-sub">${escapeHtml(sCopy.evalLeadsLabel)}</div>
    </div>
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

function renderFilterPillsHtml(items, activeId, btnClass, dataAttr) {
  return items
    .map((item) => {
      const active = item.id === activeId ? 'active' : '';
      return `<button type="button" class="admin-filter-chip ${btnClass} ${active}" data-${dataAttr}="${escapeHtml(item.id)}">${escapeHtml(item.label)}</button>`;
    })
    .join('');
}

function renderUsersRowsHtml(users, plans, networkCounts) {
  const copy = WEB_COPY.admin.users;
  const adminCopy = WEB_COPY.admin;
  if (!users.length) {
    return `<tr><td colspan="6" class="muted small">${escapeHtml(copy.emptyMatch)}</td></tr>`;
  }
  return users
    .map((u) => {
      const creditButtons = ADMIN_CREDIT_DELTAS
        .map((cfg) => `<button type="button" class="btn ${cfg.variant} btn-sm grant-btn" data-id="${escapeHtml(u.id)}" data-delta="${cfg.delta}">${escapeHtml(cfg.label)}</button>`)
        .join('');
      const planOptions = renderPlanOptionsHtml(plans, u.planId);
      const expiryHtml = u.creditsExpiresAt
        ? ` · ${escapeHtml(copy.expiresPrefix(formatDatePe(u.creditsExpiresAt)))}`
        : '';
      const nameHtml = u.fullName && u.fullName !== u.email ? ` · ${escapeHtml(u.fullName)}` : '';
      const authBadge = u.authMethod === 'google' ? copy.googleBadge : copy.emailBadge;
      const sourceLabel = formatSourceLabel(u);
      const landingHtml = u.signupLandingPath
        ? `<div class="small muted">${escapeHtml(u.signupLandingPath)}</div>`
        : '';
      const netCount = u.signupNetwork ? (networkCounts.get(u.signupNetwork) || 1) : 0;
      const netClass = netCount > 1 ? 'pill-warn' : '';
      const netHint = u.signupNetwork
        ? `<span class="pill ${netClass} mono">${escapeHtml(u.signupNetwork)}${netCount > 1 ? ` (${netCount})` : ''}</span>`
        : `<span class="small muted">${escapeHtml(adminCopy.noData)}</span>`;

      const cvBadge = u.hasProfile
        ? `<span class="pill pill-ok">${escapeHtml(copy.cvReady)}</span>`
        : `<span class="pill">${escapeHtml(copy.noCv)}</span>`;
      const cvSub = u.cvFileName
        ? `<div class="small muted">${escapeHtml(u.cvFileName)}</div>`
        : (u.profilePhone ? `<div class="small muted">${escapeHtml(u.profilePhone)}</div>` : '');
      const appsLine = `<div class="small muted tabular">${Number(u.appsCount || 0)} ${escapeHtml(copy.appsUnit)}${u.lastAppliedAt ? ` · ${escapeHtml(formatDatePe(u.lastAppliedAt))}` : ''}</div>`;

      const isAdmin = u.role === 'admin';
      const statusPillClass = u.status === 'active' ? 'pill-ok' : 'pill-err';
      const statusLabel = copy.statusLabels[u.status] || u.status;
      const toggleStatusAction = u.status === 'active' ? 'suspended' : 'active';
      const toggleStatusLabel = u.status === 'active' ? copy.suspendBtn : copy.activateBtn;

      const statusToggleHtml = !isAdmin
        ? `<button type="button" class="btn btn-secondary btn-sm toggle-status-btn" data-id="${escapeHtml(u.id)}" data-email="${escapeHtml(u.email)}" data-next-status="${toggleStatusAction}">${escapeHtml(toggleStatusLabel)}</button>`
        : '';
      const deleteBtnHtml = !isAdmin
        ? `<button type="button" class="btn btn-danger btn-sm delete-user-btn" data-id="${escapeHtml(u.id)}" data-email="${escapeHtml(u.email)}">${escapeHtml(copy.deleteBtn)}</button>`
        : `<span class="pill pill-accent">${escapeHtml(copy.adminProtected)}</span>`;

      return `
        <tr>
          <td>
            <div class="row wrap gap-xs">
              <strong>${escapeHtml(u.email)}</strong>
              <span class="pill">${escapeHtml(authBadge)}</span>
            </div>
            <div class="small muted">${escapeHtml(u.role)}${nameHtml}${expiryHtml}</div>
            <div class="small muted tabular">${escapeHtml(formatDatePe(u.createdAt))}</div>
          </td>
          <td>
            <div class="row wrap gap-xs">
              <span class="pill">${escapeHtml(sourceLabel)}</span>
              ${netHint}
            </div>
            ${landingHtml}
          </td>
          <td>
            <div class="row wrap gap-xs">${cvBadge}</div>
            ${cvSub}
            ${appsLine}
          </td>
          <td>
            <div class="row gap-xs mb-xs">
              <select class="admin-plan-select" data-id="${escapeHtml(u.id)}" aria-label="${escapeHtml(u.email)}">
                ${planOptions}
              </select>
              <button type="button" class="btn btn-secondary btn-sm assign-plan-btn" data-id="${escapeHtml(u.id)}" data-email="${escapeHtml(u.email)}">${escapeHtml(copy.assignBtn)}</button>
            </div>
            <div class="small tabular">
              <strong>${u.creditsBalance}</strong> · <span class="muted">${escapeHtml(copy.dailyLimitLabel(u.dailyLimit))}</span>
            </div>
          </td>
          <td><span class="pill ${statusPillClass}">${escapeHtml(statusLabel)}</span></td>
          <td class="admin-actions-cell">
            <div class="row wrap gap-xs">
              <button type="button" class="btn btn-primary btn-sm manage-user-btn" data-id="${escapeHtml(u.id)}" data-email="${escapeHtml(u.email)}">${escapeHtml(copy.manageBtn)}</button>
              ${creditButtons}
              ${statusToggleHtml}
              <button type="button" class="btn btn-ghost btn-sm reset-pass-btn" data-id="${escapeHtml(u.id)}" data-email="${escapeHtml(u.email)}">${escapeHtml(copy.resetBtn)}</button>
              ${deleteBtnHtml}
            </div>
          </td>
        </tr>
      `;
    })
    .join('');
}

function renderPaymentsHtml(payments, hasFilter) {
  const copy = WEB_COPY.admin;
  if (!payments.length) {
    return `<p class="muted small m-0">${escapeHtml(hasFilter ? copy.noFilteredPayments : copy.noPayments)}</p>`;
  }
  return payments
    .map((p) => {
      const statusLabel = copy.paymentStatusLabels[p.status] || p.status;
      const pillClass = p.status === 'approved' ? 'pill-ok' : (p.status === 'pending' ? 'pill-warn' : 'pill-err');
      const reviewBtns = p.status === 'pending'
        ? `
          <button type="button" class="btn btn-primary btn-sm review-pay-btn" data-id="${escapeHtml(p.id)}" data-action="approve">${escapeHtml(copy.approve)}</button>
          <button type="button" class="btn btn-ghost btn-sm review-pay-btn" data-id="${escapeHtml(p.id)}" data-action="reject">${escapeHtml(copy.reject)}</button>
        `
        : '';
      const deleteBtn = p.status !== 'approved'
        ? `<button type="button" class="btn btn-danger btn-sm delete-pay-btn" data-id="${escapeHtml(p.id)}" data-email="${escapeHtml(p.userEmail || '')}" data-amount="${Number(p.amount || 0).toFixed(2)}">${escapeHtml(copy.deletePaymentBtn)}</button>`
        : '';

      return `
        <div class="admin-payment-card">
          <div class="stack-sm">
            <div class="row wrap gap-xs">
              <strong>${escapeHtml(p.userEmail)}</strong>
              <span class="pill ${pillClass}">${escapeHtml(statusLabel)}</span>
            </div>
            <div class="small muted tabular">
              ${escapeHtml(p.planName)} · ${WEB_COPY.common.currencyPrefix}${Number(p.amount || 0).toFixed(2)} · ${escapeHtml(copy.payMethodMeta(p))} · ${escapeHtml(formatDatePe(p.createdAt))}
            </div>
          </div>
          <div class="row wrap gap-xs">
            ${reviewBtns}
            ${deleteBtn}
          </div>
        </div>
      `;
    })
    .join('');
}

function renderRecentAppsHtml(apps) {
  const copy = WEB_COPY.admin.activity;
  if (!apps.length) {
    return `<tr><td colspan="7" class="muted small">${escapeHtml(copy.appsEmpty)}</td></tr>`;
  }
  return apps
    .map((a) => {
      const safeUrl = safeExternalUrl(a.jobUrl);
      const linkHtml = safeUrl
        ? ` · <a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(WEB_COPY.admin.openUrlLabel)}</a>`
        : '';
      const inTok = Number(a.usage?.inputTokens || 0);
      const outTok = Number(a.usage?.outputTokens || 0);
      const costUsd = Number(a.usage?.costUsd || 0);
      const pillClass = a.status === 'applied' ? 'pill-ok' : (a.status === 'failed' ? 'pill-err' : 'pill-warn');

      return `
        <tr>
          <td><strong>${escapeHtml(a.userEmail || WEB_COPY.admin.noData)}</strong></td>
          <td>
            <div>${escapeHtml(a.jobTitle || WEB_COPY.admin.noData)}</div>
            <div class="small muted">${escapeHtml(a.companyName || WEB_COPY.admin.noData)}${linkHtml}</div>
          </td>
          <td><span class="pill">${escapeHtml(a.portal || WEB_COPY.admin.noData)}</span></td>
          <td><span class="pill ${pillClass}">${escapeHtml(a.status || WEB_COPY.admin.noData)}</span></td>
          <td class="small muted tabular">
            <div>${escapeHtml(copy.tokensShort(inTok, outTok))}</div>
            <div>USD ${costUsd.toFixed(4)}</div>
          </td>
          <td class="small muted tabular">${escapeHtml(formatDatePe(a.appliedAt))}</td>
          <td>
            <button type="button" class="btn btn-danger btn-sm delete-app-btn" data-id="${escapeHtml(a.id)}" data-title="${escapeHtml(a.jobTitle || '')}" data-email="${escapeHtml(a.userEmail || '')}">${escapeHtml(copy.deleteBtn)}</button>
          </td>
        </tr>
      `;
    })
    .join('');
}

function renderLeadsHtml(leads) {
  const copy = WEB_COPY.admin.activity;
  if (!leads.length) {
    return `<tr><td colspan="5" class="muted small">${escapeHtml(copy.leadsEmpty)}</td></tr>`;
  }
  return leads
    .map((l) => `
      <tr>
        <td>
          <strong>${escapeHtml(l.email || WEB_COPY.admin.noData)}</strong>
          <div class="small muted">${escapeHtml(l.summary || '')}</div>
        </td>
        <td class="small">
          <div>${escapeHtml(l.targetRole || WEB_COPY.admin.noData)}</div>
          <div class="muted">${escapeHtml(l.targetCountry || '')}</div>
        </td>
        <td><span class="pill ${Number(l.score || 0) >= 70 ? 'pill-ok' : 'pill-warn'} tabular">${escapeHtml(copy.scoreLabel(Number(l.score || 0)))}</span></td>
        <td class="small muted tabular">${escapeHtml(formatDatePe(l.updatedAt || l.createdAt))}</td>
        <td>
          <button type="button" class="btn btn-danger btn-sm delete-lead-btn" data-id="${escapeHtml(l.id)}" data-email="${escapeHtml(l.email || '')}">${escapeHtml(copy.deleteBtn)}</button>
        </td>
      </tr>
    `)
    .join('');
}

function renderTelemetryHtml(alerts) {
  if (!alerts.length) {
    return `<p class="muted small m-0">${escapeHtml(WEB_COPY.admin.noAlerts)}</p>`;
  }
  return alerts
    .slice(0, 20)
    .map((a) => `
      <div class="notice small row between wrap gap-sm">
        <div>
          <strong>${escapeHtml(a.portal)}</strong> · ${escapeHtml(a.issue)}
          <span class="muted">(${escapeHtml(formatDatePe(a.createdAt))})</span>
        </div>
        <button type="button" class="btn btn-ghost btn-sm delete-alert-btn" data-id="${escapeHtml(a.id)}">${escapeHtml(WEB_COPY.admin.deleteAlertBtn)}</button>
      </div>
    `)
    .join('');
}

function renderUserDetailBodyHtml(detail, plans, sameNetworkCount) {
  const u = detail.user;
  const prof = detail.profile;
  const apps = detail.applications || [];
  const pays = detail.payments || [];
  const uCopy = WEB_COPY.admin.users;
  const adminCopy = WEB_COPY.admin;

  const isAdmin = u.role === 'admin';
  const statusPillClass = u.status === 'active' ? 'pill-ok' : 'pill-err';
  const statusLabel = uCopy.statusLabels[u.status] || u.status;
  const toggleAction = u.status === 'active' ? 'suspended' : 'active';
  const toggleLabel = u.status === 'active' ? uCopy.suspendBtn : uCopy.activateBtn;

  const structured = prof?.structured || {};
  const prefs = prof?.preferences || {};
  const salaryLabel = prefs.minSalary ? `${prefs.salaryCurrency || 'PEN'} ${prefs.minSalary}` : adminCopy.noData;
  const locationsLabel = Array.isArray(prefs.locations) && prefs.locations.length ? prefs.locations.join(', ') : adminCopy.noData;
  const keywordsLabel = Array.isArray(prefs.keywords) && prefs.keywords.length ? prefs.keywords.join(', ') : adminCopy.noData;

  const appsRows = apps.length
    ? apps
        .map((a) => `
          <tr>
            <td>${escapeHtml(a.jobTitle || adminCopy.noData)} <div class="small muted">${escapeHtml(a.companyName || '')}</div></td>
            <td><span class="pill">${escapeHtml(a.portal || adminCopy.noData)}</span></td>
            <td><span class="pill ${a.status === 'applied' ? 'pill-ok' : 'pill-warn'}">${escapeHtml(a.status || '')}</span></td>
            <td class="small muted tabular">${escapeHtml(formatDatePe(a.appliedAt))}</td>
            <td><button type="button" class="btn btn-danger btn-sm modal-del-app-btn" data-id="${escapeHtml(a.id)}">${escapeHtml(uCopy.deleteBtn)}</button></td>
          </tr>
        `)
        .join('')
    : `<tr><td colspan="5" class="muted small">${escapeHtml(uCopy.noUserApps)}</td></tr>`;

  const payRows = pays.length
    ? pays
        .map((p) => `
          <tr>
            <td>${escapeHtml(p.planName || adminCopy.noData)} · ${WEB_COPY.common.currencyPrefix}${Number(p.amount || 0).toFixed(2)}</td>
            <td class="small muted">${escapeHtml(p.method || 'manual')}${p.referenceCode ? ` · ${escapeHtml(p.referenceCode)}` : ''}</td>
            <td><span class="pill">${escapeHtml(adminCopy.paymentStatusLabels[p.status] || p.status)}</span></td>
            <td class="small muted tabular">${escapeHtml(formatDatePe(p.createdAt))}</td>
            <td>${p.status !== 'approved' ? `<button type="button" class="btn btn-danger btn-sm modal-del-pay-btn" data-id="${escapeHtml(p.id)}">${escapeHtml(uCopy.deleteBtn)}</button>` : ''}</td>
          </tr>
        `)
        .join('')
    : `<tr><td colspan="5" class="muted small">${escapeHtml(uCopy.noUserPayments)}</td></tr>`;

  return `
    <div class="admin-detail-grid">
      <div class="admin-detail-box">
        <div class="row between wrap gap-xs">
          <span class="semibold small">${escapeHtml(uCopy.detailIdentityTitle)}</span>
          <span class="pill ${statusPillClass}">${escapeHtml(statusLabel)}</span>
        </div>
        <div class="admin-detail-kv"><span class="k">${escapeHtml(uCopy.roleLabel)}</span><span class="v">${escapeHtml(u.role)}</span></div>
        <div class="admin-detail-kv"><span class="k">${escapeHtml(uCopy.authMethodLabel)}</span><span class="v">${escapeHtml(u.authMethod === 'google' ? uCopy.googleBadge : uCopy.emailBadge)}</span></div>
        <div class="admin-detail-kv"><span class="k">${escapeHtml(uCopy.registeredLabel)}</span><span class="v tabular">${escapeHtml(formatDatePe(u.createdAt))}</span></div>
        <div class="row wrap gap-xs mt-xs">
          ${!isAdmin ? `<button type="button" class="btn btn-secondary btn-sm modal-status-btn" data-id="${escapeHtml(u.id)}" data-email="${escapeHtml(u.email)}" data-next-status="${toggleAction}">${escapeHtml(toggleLabel)}</button>` : ''}
          <button type="button" class="btn btn-ghost btn-sm modal-reset-btn" data-id="${escapeHtml(u.id)}" data-email="${escapeHtml(u.email)}">${escapeHtml(uCopy.resetBtn)}</button>
          ${!isAdmin ? `<button type="button" class="btn btn-danger btn-sm modal-del-user-btn" data-id="${escapeHtml(u.id)}" data-email="${escapeHtml(u.email)}">${escapeHtml(uCopy.deleteBtn)}</button>` : ''}
        </div>
      </div>

      <div class="admin-detail-box">
        <span class="semibold small">${escapeHtml(uCopy.detailAttributionTitle)}</span>
        <div class="admin-detail-kv"><span class="k">${escapeHtml(uCopy.sourceLabel)}</span><span class="v">${escapeHtml(formatSourceLabel(u))}</span></div>
        <div class="admin-detail-kv"><span class="k">${escapeHtml(uCopy.landingLabel)}</span><span class="v">${escapeHtml(u.signupLandingPath || adminCopy.noData)}</span></div>
        <div class="admin-detail-kv"><span class="k">${escapeHtml(uCopy.referrerLabel)}</span><span class="v">${escapeHtml(u.signupReferrer || adminCopy.noData)}</span></div>
        <div class="admin-detail-kv"><span class="k">${escapeHtml(uCopy.networkLabel)}</span><span class="v mono">${escapeHtml(u.signupNetwork || adminCopy.noData)}${sameNetworkCount > 1 ? ` (${uCopy.sameNetworkHint(sameNetworkCount)})` : ''}</span></div>
      </div>

      <div class="admin-detail-box">
        <span class="semibold small">${escapeHtml(uCopy.detailCreditsTitle)}</span>
        <div class="row gap-xs">
          <select id="modalUserPlanSelect" class="admin-plan-select flex-1">
            ${renderPlanOptionsHtml(plans, u.planId)}
          </select>
          <button type="button" class="btn btn-secondary btn-sm modal-assign-plan-btn" data-id="${escapeHtml(u.id)}" data-email="${escapeHtml(u.email)}">${escapeHtml(uCopy.assignBtn)}</button>
        </div>
        <form id="modalUserCreditsForm" class="growth-inline-row" data-id="${escapeHtml(u.id)}" data-email="${escapeHtml(u.email)}">
          <input type="number" id="modalUserCreditsDelta" step="1" placeholder="${escapeHtml(uCopy.creditsDeltaLabel)}" required />
          <button type="submit" class="btn btn-primary btn-sm">${escapeHtml(uCopy.creditsDeltaBtn)}</button>
        </form>
        <div class="small muted tabular">${escapeHtml(String(u.creditsBalance))} cr. · ${escapeHtml(uCopy.dailyLimitLabel(u.dailyLimit))}${u.creditsExpiresAt ? ` · ${escapeHtml(uCopy.expiresPrefix(formatDatePe(u.creditsExpiresAt)))}` : ''}</div>
      </div>

      <div class="admin-detail-box">
        <span class="semibold small">${escapeHtml(uCopy.detailProfileTitle)}</span>
        ${prof ? `
          <div class="admin-detail-kv"><span class="k">${escapeHtml(uCopy.cvFileLabel)}</span><span class="v">${escapeHtml(prof.fileName || adminCopy.noData)}</span></div>
          <div class="admin-detail-kv"><span class="k">${escapeHtml(uCopy.cvMethodLabel)}</span><span class="v">${escapeHtml(prof.extractionMethod || adminCopy.noData)}</span></div>
          <div class="admin-detail-kv"><span class="k">${escapeHtml(uCopy.minSalaryLabel)}</span><span class="v">${escapeHtml(salaryLabel)}</span></div>
          <div class="admin-detail-kv"><span class="k">${escapeHtml(uCopy.locationsLabel)}</span><span class="v">${escapeHtml(locationsLabel)}</span></div>
          <div class="admin-detail-kv"><span class="k">${escapeHtml(uCopy.keywordsLabel)}</span><span class="v">${escapeHtml(keywordsLabel)}</span></div>
          ${structured.phone ? `<div class="admin-detail-kv"><span class="k">${escapeHtml(uCopy.phoneLabel)}</span><span class="v">${escapeHtml(structured.phone)}</span></div>` : ''}
        ` : `<p class="muted small m-0">${escapeHtml(uCopy.noProfileText)}</p>`}
      </div>
    </div>

    <div class="panel panel-table">
      <div class="admin-table-toolbar">
        <h3 class="panel-title">${escapeHtml(uCopy.detailAppsTitle(apps.length))}</h3>
      </div>
      <div class="table-wrap">
        <table>
          <tbody>${appsRows}</tbody>
        </table>
      </div>
    </div>

    <div class="panel panel-table">
      <div class="admin-table-toolbar">
        <h3 class="panel-title">${escapeHtml(uCopy.detailPaymentsTitle(pays.length))}</h3>
      </div>
      <div class="table-wrap">
        <table>
          <tbody>${payRows}</tbody>
        </table>
      </div>
    </div>
  `;
}

export function initAdminPage() {
  if (!getToken()) {
    window.location.href = ROUTES.login;
    return;
  }

  const usersBody = document.getElementById('adminUsersBody');
  const usersSearchEl = document.getElementById('adminUsersSearch');
  const usersCountEl = document.getElementById('adminUsersCount');
  const usersFilterGroup = document.getElementById('adminUsersFilterGroup');
  const sourcesStripEl = document.getElementById('adminSourcesStrip');
  const refreshBtn = document.getElementById('adminRefreshBtn');
  const exportCsvBtn = document.getElementById('adminExportCsvBtn');

  const recentAppsBody = document.getElementById('adminRecentAppsBody');
  const appsSearchEl = document.getElementById('adminAppsSearch');
  const appsCountEl = document.getElementById('adminAppsCount');
  const leadsBody = document.getElementById('adminLeadsBody');
  const leadsSearchEl = document.getElementById('adminLeadsSearch');
  const leadsCountEl = document.getElementById('adminLeadsCount');
  const activityMsg = document.getElementById('adminActivityMsg');

  const payEl = document.getElementById('adminPaymentsList');
  const paymentsSearchEl = document.getElementById('adminPaymentsSearch');
  const paymentsCountEl = document.getElementById('adminPaymentsCount');
  const paymentsFilterGroup = document.getElementById('adminPaymentsFilterGroup');
  const paymentsMsg = document.getElementById('adminPaymentsMsg');

  const telemetryEl = document.getElementById('adminTelemetryList');
  const clearTelemetryBtn = document.getElementById('clearTelemetryBtn');
  const adminActionMsg = document.getElementById('adminActionMsg');

  const confirmModal = document.getElementById('adminConfirmModal');
  const confirmTitle = document.getElementById('adminConfirmTitle');
  const confirmText = document.getElementById('adminConfirmText');
  const confirmOkBtn = document.getElementById('adminConfirmOkBtn');
  const confirmCancelBtn = document.getElementById('adminConfirmCancelBtn');
  const confirmCancelX = document.getElementById('adminConfirmCancelX');

  const userModal = document.getElementById('adminUserModal');
  const userModalTitle = document.getElementById('adminUserModalTitle');
  const userModalMsg = document.getElementById('adminUserModalMsg');
  const userModalBody = document.getElementById('adminUserModalBody');
  const userModalClose = document.getElementById('adminUserModalClose');

  let cachedUsers = [];
  let cachedPlans = [];
  let cachedPayments = [];
  let cachedRecentApps = [];
  let cachedLeads = [];
  let cachedSources = [];
  let activeUserFilter = 'all';
  let activeSourceFilter = '';
  let activePaymentFilter = 'pending';
  let activeModalUserId = null;
  let pendingConfirmAction = null;

  function filterUsersList() {
    const query = String(usersSearchEl?.value || '').trim().toLowerCase();
    const dayAgoMs = Date.now() - 86_400_000;
    return cachedUsers.filter((u) => {
      if (activeUserFilter === 'today' && Date.parse(u.createdAt || 0) < dayAgoMs) return false;
      if (activeUserFilter === 'with_cv' && !u.hasProfile) return false;
      if (activeUserFilter === 'no_cv' && u.hasProfile) return false;
      if (activeUserFilter === 'paid' && u.planId === 'free') return false;
      if (activeUserFilter === 'free' && u.planId !== 'free') return false;
      if (activeUserFilter === 'suspended' && u.status !== 'suspended') return false;
      if (activeSourceFilter) {
        const srcKey = u.signupSource || (u.referredBy ? `ref:${u.referredBy}` : 'directo');
        if (srcKey !== activeSourceFilter) return false;
      }
      if (!query) return true;
      const haystack = `${u.email} ${u.fullName || ''} ${u.planId || ''} ${u.role || ''} ${formatSourceLabel(u)} ${u.signupNetwork || ''} ${u.cvFileName || ''}`.toLowerCase();
      return haystack.includes(query);
    });
  }

  function renderSourcesStrip() {
    if (!sourcesStripEl) return;
    if (!cachedSources.length) {
      sourcesStripEl.classList.add('hidden');
      sourcesStripEl.innerHTML = '';
      return;
    }
    sourcesStripEl.classList.remove('hidden');
    const chips = [
      `<button type="button" class="admin-filter-chip source-chip ${activeSourceFilter === '' ? 'active' : ''}" data-source="">${escapeHtml(WEB_COPY.admin.sources.allSources)} (${cachedUsers.length})</button>`,
      ...cachedSources.map(
        (s) => `<button type="button" class="admin-filter-chip source-chip ${activeSourceFilter === s.source ? 'active' : ''}" data-source="${escapeHtml(s.source)}">${escapeHtml(s.source)} (${s.count})</button>`
      )
    ].join('');
    sourcesStripEl.innerHTML = `<span class="admin-sources-label">${escapeHtml(WEB_COPY.admin.sources.title)}</span>${chips}`;
  }

  function renderFilteredUsers() {
    if (usersFilterGroup) {
      usersFilterGroup.innerHTML = renderFilterPillsHtml(WEB_COPY.admin.users.filters, activeUserFilter, 'user-filter-chip', 'filter');
    }
    const filtered = filterUsersList();
    if (usersCountEl) {
      usersCountEl.textContent = WEB_COPY.admin.users.countLabel(filtered.length, cachedUsers.length);
    }
    const netCounts = buildNetworkCounts(cachedUsers);
    usersBody.innerHTML = renderUsersRowsHtml(filtered, cachedPlans, netCounts);
  }

  function renderFilteredPayments() {
    if (paymentsFilterGroup) {
      paymentsFilterGroup.innerHTML = renderFilterPillsHtml(WEB_COPY.admin.paymentFilters, activePaymentFilter, 'pay-filter-chip', 'pay-filter');
    }
    const query = String(paymentsSearchEl?.value || '').trim().toLowerCase();
    const filtered = cachedPayments.filter((p) => {
      if (activePaymentFilter !== 'all' && p.status !== activePaymentFilter) return false;
      if (!query) return true;
      const hay = `${p.userEmail || ''} ${p.planName || ''} ${p.referenceCode || ''} ${p.method || ''} ${p.affiliateCode || ''}`.toLowerCase();
      return hay.includes(query);
    });
    if (paymentsCountEl) {
      paymentsCountEl.textContent = String(filtered.length);
    }
    const hasFilter = activePaymentFilter !== 'all' || Boolean(query);
    payEl.innerHTML = renderPaymentsHtml(filtered, hasFilter);
  }

  function renderFilteredActivity() {
    const aCopy = WEB_COPY.admin.activity;
    if (recentAppsBody) {
      const appQuery = String(appsSearchEl?.value || '').trim().toLowerCase();
      const filteredApps = appQuery
        ? cachedRecentApps.filter((a) => `${a.userEmail || ''} ${a.jobTitle || ''} ${a.companyName || ''} ${a.portal || ''}`.toLowerCase().includes(appQuery))
        : cachedRecentApps;
      if (appsCountEl) {
        appsCountEl.textContent = aCopy.appsCountLabel(filteredApps.length, cachedRecentApps.length);
      }
      recentAppsBody.innerHTML = renderRecentAppsHtml(filteredApps);
    }
    if (leadsBody) {
      const leadQuery = String(leadsSearchEl?.value || '').trim().toLowerCase();
      const filteredLeads = leadQuery
        ? cachedLeads.filter((l) => `${l.email || ''} ${l.targetRole || ''} ${l.targetCountry || ''} ${l.summary || ''}`.toLowerCase().includes(leadQuery))
        : cachedLeads;
      if (leadsCountEl) {
        leadsCountEl.textContent = aCopy.leadsCountLabel(filteredLeads.length, cachedLeads.length);
      }
      leadsBody.innerHTML = renderLeadsHtml(filteredLeads);
    }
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

  function closeUserModal() {
    activeModalUserId = null;
    userModal?.classList.add('hidden');
  }

  async function openUserDetailModal(userId, emailLabel = '') {
    if (!userModal || !userModalBody) return;
    activeModalUserId = userId;
    userModalTitle.textContent = WEB_COPY.admin.users.detailTitle(emailLabel || userId);
    setNotice(userModalMsg, '');
    userModalBody.innerHTML = `<p class="muted small m-0">${escapeHtml(WEB_COPY.admin.users.detailLoading)}</p>`;
    userModal.classList.remove('hidden');
    try {
      const detail = await apiFetch(ENDPOINTS.adminUserDetail(userId));
      if (activeModalUserId !== userId) return;
      userModalTitle.textContent = WEB_COPY.admin.users.detailTitle(detail.user.email);
      const netCounts = buildNetworkCounts(cachedUsers);
      const netCount = detail.user.signupNetwork ? (netCounts.get(detail.user.signupNetwork) || 1) : 0;
      userModalBody.innerHTML = renderUserDetailBodyHtml(detail, cachedPlans, netCount);
    } catch (err) {
      setNotice(userModalMsg, err.message || WEB_COPY.common.unexpectedError, 'err');
      userModalBody.innerHTML = '';
    }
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

  userModalClose?.addEventListener('click', closeUserModal);
  userModal?.addEventListener('click', (e) => {
    if (e.target === userModal) closeUserModal();
  });

  refreshBtn?.addEventListener('click', () => {
    withButtonBusy(refreshBtn, async () => {
      await refreshAdminOverview();
    });
  });

  exportCsvBtn?.addEventListener('click', () => {
    const rowsToExport = filterUsersList();
    const headers = WEB_COPY.admin.csvHeaders;
    const lines = [
      headers.map(sanitizeCsvCell).join(','),
      ...rowsToExport.map((u) => [
        u.email,
        u.fullName || '',
        u.role,
        u.status,
        u.planId,
        u.creditsBalance,
        u.dailyLimit,
        u.appsCount || 0,
        u.cvFileName || '',
        u.profilePhone || '',
        formatSourceLabel(u),
        u.signupLandingPath || '',
        u.signupReferrer || '',
        u.signupNetwork || '',
        u.authMethod || 'email',
        u.createdAt || '',
        u.lastAppliedAt || ''
      ].map(sanitizeCsvCell).join(','))
    ];
    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = WEB_COPY.admin.csvFileName(new Date().toISOString().slice(0, 10));
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setNotice(adminActionMsg, WEB_COPY.admin.csvExported(rowsToExport.length), 'ok');
  });

  sourcesStripEl?.addEventListener('click', (e) => {
    const chip = e.target.closest('.source-chip');
    if (!chip) return;
    activeSourceFilter = chip.dataset.source || '';
    renderSourcesStrip();
    renderFilteredUsers();
  });

  usersFilterGroup?.addEventListener('click', (e) => {
    const chip = e.target.closest('.user-filter-chip');
    if (!chip) return;
    activeUserFilter = chip.dataset.filter || 'all';
    renderFilteredUsers();
  });

  paymentsFilterGroup?.addEventListener('click', (e) => {
    const chip = e.target.closest('.pay-filter-chip');
    if (!chip) return;
    activePaymentFilter = chip.dataset.payFilter || 'pending';
    renderFilteredPayments();
  });

  usersSearchEl?.addEventListener('input', renderFilteredUsers);
  paymentsSearchEl?.addEventListener('input', renderFilteredPayments);
  appsSearchEl?.addEventListener('input', renderFilteredActivity);
  leadsSearchEl?.addEventListener('input', renderFilteredActivity);

  function promptStatusToggle(userId, userEmail, nextStatus, feedbackEl) {
    const uCopy = WEB_COPY.admin.users;
    const isSuspend = nextStatus === 'suspended';
    openConfirmModal({
      title: isSuspend ? uCopy.statusConfirmSuspendTitle : uCopy.statusConfirmActivateTitle,
      body: isSuspend ? uCopy.statusConfirmSuspendBody(userEmail) : uCopy.statusConfirmActivateBody(userEmail),
      okLabel: isSuspend ? uCopy.suspendBtn : uCopy.activateBtn,
      danger: isSuspend,
      onConfirm: async () => {
        setNotice(feedbackEl, '');
        try {
          await apiFetch(ENDPOINTS.adminUserStatus(userId), {
            method: 'POST',
            body: JSON.stringify({ status: nextStatus })
          });
          await refreshAdminOverview();
          if (activeModalUserId === userId) await openUserDetailModal(userId, userEmail);
          setNotice(feedbackEl, uCopy.statusUpdated(userEmail, nextStatus), 'ok');
        } catch (err) {
          setNotice(feedbackEl, err.message, 'err');
        }
      }
    });
  }

  function promptPasswordReset(userId, userEmail, feedbackEl) {
    const uCopy = WEB_COPY.admin.users;
    openConfirmModal({
      title: uCopy.resetConfirmTitle,
      body: uCopy.resetConfirmBody(userEmail),
      okLabel: uCopy.resetConfirmBtn,
      onConfirm: async () => {
        setNotice(feedbackEl, '');
        try {
          const out = await apiFetch(ENDPOINTS.adminUserPasswordReset(userId), { method: 'POST' });
          const msg = out.sent
            ? uCopy.resetEmailSent(userEmail)
            : uCopy.resetLinkFallback(userEmail, out.resetUrl || '');
          setNotice(feedbackEl, msg, 'ok');
        } catch (err) {
          setNotice(feedbackEl, err.message, 'err');
        }
      }
    });
  }

  function promptDeleteUser(userId, userEmail, feedbackEl) {
    const uCopy = WEB_COPY.admin.users;
    openConfirmModal({
      title: uCopy.deleteConfirmTitle,
      body: uCopy.deleteConfirmBody(userEmail),
      okLabel: uCopy.deleteConfirmBtn,
      danger: true,
      onConfirm: async () => {
        setNotice(feedbackEl, '');
        try {
          await apiFetch(ENDPOINTS.adminUserDelete(userId), { method: 'DELETE' });
          if (activeModalUserId === userId) closeUserModal();
          await refreshAdminOverview();
          setNotice(adminActionMsg, uCopy.userDeleted(userEmail), 'ok');
        } catch (err) {
          setNotice(feedbackEl, err.message, 'err');
        }
      }
    });
  }

  usersBody.addEventListener('click', (e) => {
    const manageBtn = e.target.closest('.manage-user-btn');
    if (manageBtn) {
      openUserDetailModal(manageBtn.dataset.id, manageBtn.dataset.email || '');
      return;
    }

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

    const statusBtn = e.target.closest('.toggle-status-btn');
    if (statusBtn) {
      promptStatusToggle(statusBtn.dataset.id, statusBtn.dataset.email || '', statusBtn.dataset.nextStatus, adminActionMsg);
      return;
    }

    const resetBtn = e.target.closest('.reset-pass-btn');
    if (resetBtn) {
      promptPasswordReset(resetBtn.dataset.id, resetBtn.dataset.email || '', adminActionMsg);
      return;
    }

    const deleteBtn = e.target.closest('.delete-user-btn');
    if (deleteBtn) {
      promptDeleteUser(deleteBtn.dataset.id, deleteBtn.dataset.email || '', adminActionMsg);
    }
  });

  userModalBody?.addEventListener('click', (e) => {
    const statusBtn = e.target.closest('.modal-status-btn');
    if (statusBtn) {
      promptStatusToggle(statusBtn.dataset.id, statusBtn.dataset.email || '', statusBtn.dataset.nextStatus, userModalMsg);
      return;
    }

    const resetBtn = e.target.closest('.modal-reset-btn');
    if (resetBtn) {
      promptPasswordReset(resetBtn.dataset.id, resetBtn.dataset.email || '', userModalMsg);
      return;
    }

    const delUserBtn = e.target.closest('.modal-del-user-btn');
    if (delUserBtn) {
      promptDeleteUser(delUserBtn.dataset.id, delUserBtn.dataset.email || '', userModalMsg);
      return;
    }

    const assignBtn = e.target.closest('.modal-assign-plan-btn');
    if (assignBtn) {
      const userId = assignBtn.dataset.id;
      const userEmail = assignBtn.dataset.email || '';
      const planId = document.getElementById('modalUserPlanSelect')?.value || '';
      if (!planId) return;
      withButtonBusy(assignBtn, async () => {
        setNotice(userModalMsg, '');
        try {
          const out = await apiFetch(ENDPOINTS.adminUserPlan(userId), {
            method: 'POST',
            body: JSON.stringify({ planId })
          });
          const planMeta = cachedPlans.find((p) => p.id === planId);
          await refreshAdminOverview();
          await openUserDetailModal(userId, userEmail);
          setNotice(
            userModalMsg,
            WEB_COPY.admin.users.planAssigned(userEmail, planMeta?.name || planId, out.user?.creditsBalance ?? 0),
            'ok'
          );
        } catch (err) {
          setNotice(userModalMsg, err.message, 'err');
        }
      });
      return;
    }

    const delAppBtn = e.target.closest('.modal-del-app-btn');
    if (delAppBtn) {
      const appId = delAppBtn.dataset.id;
      withButtonBusy(delAppBtn, async () => {
        try {
          await apiFetch(ENDPOINTS.adminApplicationDelete(appId), { method: 'DELETE' });
          await refreshAdminOverview();
          if (activeModalUserId) await openUserDetailModal(activeModalUserId);
        } catch (err) {
          setNotice(userModalMsg, err.message, 'err');
        }
      });
      return;
    }

    const delPayBtn = e.target.closest('.modal-del-pay-btn');
    if (delPayBtn) {
      const payId = delPayBtn.dataset.id;
      withButtonBusy(delPayBtn, async () => {
        try {
          await apiFetch(ENDPOINTS.adminPaymentDelete(payId), { method: 'DELETE' });
          await refreshAdminOverview();
          if (activeModalUserId) await openUserDetailModal(activeModalUserId);
        } catch (err) {
          setNotice(userModalMsg, err.message, 'err');
        }
      });
    }
  });

  userModalBody?.addEventListener('submit', (e) => {
    const form = e.target.closest('#modalUserCreditsForm');
    if (!form) return;
    e.preventDefault();
    const userId = form.dataset.id;
    const userEmail = form.dataset.email || '';
    const delta = Number(document.getElementById('modalUserCreditsDelta')?.value || 0);
    if (!Number.isInteger(delta) || delta === 0) {
      setNotice(userModalMsg, WEB_COPY.admin.users.creditsInvalidError, 'err');
      return;
    }
    const submitBtn = form.querySelector('button[type="submit"]');
    withButtonBusy(submitBtn, async () => {
      setNotice(userModalMsg, '');
      try {
        await apiFetch(ENDPOINTS.adminUserCredits(userId), {
          method: 'POST',
          body: JSON.stringify({ delta })
        });
        await refreshAdminOverview();
        await openUserDetailModal(userId, userEmail);
        setNotice(userModalMsg, WEB_COPY.admin.users.creditsAdjusted(userEmail, delta), 'ok');
      } catch (err) {
        setNotice(userModalMsg, err.message, 'err');
      }
    });
  });

  payEl.addEventListener('click', (e) => {
    const reviewBtn = e.target.closest('.review-pay-btn');
    if (reviewBtn) {
      withButtonBusy(reviewBtn, async () => {
        setNotice(paymentsMsg, '');
        try {
          await apiFetch(ENDPOINTS.adminPaymentReview(reviewBtn.dataset.id), {
            method: 'POST',
            body: JSON.stringify({ action: reviewBtn.dataset.action })
          });
          await refreshAdminOverview();
          setNotice(paymentsMsg, WEB_COPY.admin.paymentUpdated(reviewBtn.dataset.action), 'ok');
        } catch (err) {
          setNotice(paymentsMsg, err.message, 'err');
        }
      });
      return;
    }

    const delPayBtn = e.target.closest('.delete-pay-btn');
    if (delPayBtn) {
      const payId = delPayBtn.dataset.id;
      const email = delPayBtn.dataset.email || '';
      const amount = delPayBtn.dataset.amount || '0.00';
      openConfirmModal({
        title: WEB_COPY.admin.deletePayConfirmTitle,
        body: WEB_COPY.admin.deletePayConfirmBody(email, amount),
        okLabel: WEB_COPY.admin.deletePayConfirmBtn,
        danger: true,
        onConfirm: async () => {
          setNotice(paymentsMsg, '');
          try {
            await apiFetch(ENDPOINTS.adminPaymentDelete(payId), { method: 'DELETE' });
            await refreshAdminOverview();
            setNotice(paymentsMsg, WEB_COPY.admin.paymentDeleted, 'ok');
          } catch (err) {
            setNotice(paymentsMsg, err.message, 'err');
          }
        }
      });
    }
  });

  recentAppsBody?.addEventListener('click', (e) => {
    const delBtn = e.target.closest('.delete-app-btn');
    if (!delBtn) return;
    const aCopy = WEB_COPY.admin.activity;
    openConfirmModal({
      title: aCopy.deleteAppConfirmTitle,
      body: aCopy.deleteAppConfirmBody(delBtn.dataset.title || '', delBtn.dataset.email || ''),
      okLabel: aCopy.deleteAppConfirmBtn,
      danger: true,
      onConfirm: async () => {
        setNotice(activityMsg, '');
        try {
          await apiFetch(ENDPOINTS.adminApplicationDelete(delBtn.dataset.id), { method: 'DELETE' });
          await refreshAdminOverview();
          setNotice(activityMsg, aCopy.appDeleted, 'ok');
        } catch (err) {
          setNotice(activityMsg, err.message, 'err');
        }
      }
    });
  });

  leadsBody?.addEventListener('click', (e) => {
    const delBtn = e.target.closest('.delete-lead-btn');
    if (!delBtn) return;
    const aCopy = WEB_COPY.admin.activity;
    openConfirmModal({
      title: aCopy.deleteLeadConfirmTitle,
      body: aCopy.deleteLeadConfirmBody(delBtn.dataset.email || ''),
      okLabel: aCopy.deleteLeadConfirmBtn,
      danger: true,
      onConfirm: async () => {
        setNotice(activityMsg, '');
        try {
          await apiFetch(ENDPOINTS.adminLeadDelete(delBtn.dataset.id), { method: 'DELETE' });
          await refreshAdminOverview();
          setNotice(activityMsg, aCopy.leadDeleted, 'ok');
        } catch (err) {
          setNotice(activityMsg, err.message, 'err');
        }
      }
    });
  });

  telemetryEl?.addEventListener('click', (e) => {
    const delBtn = e.target.closest('.delete-alert-btn');
    if (!delBtn) return;
    withButtonBusy(delBtn, async () => {
      try {
        await apiFetch(ENDPOINTS.adminTelemetryClear(delBtn.dataset.id), { method: 'DELETE' });
        await refreshAdminOverview();
      } catch (err) {
        setNotice(adminActionMsg, err.message, 'err');
      }
    });
  });

  clearTelemetryBtn?.addEventListener('click', () => {
    openConfirmModal({
      title: WEB_COPY.admin.clearAlertsConfirmTitle,
      body: WEB_COPY.admin.clearAlertsConfirmBody,
      okLabel: WEB_COPY.admin.clearAlertsConfirmBtn,
      danger: true,
      onConfirm: async () => {
        await apiFetch(ENDPOINTS.adminTelemetryClear(), { method: 'DELETE' });
        await refreshAdminOverview();
        setNotice(document.getElementById('portalSaveMsg'), WEB_COPY.admin.alertsCleared, 'ok');
      }
    });
  });

  async function refreshAdminOverview() {
    const activeToken = getToken();
    try {
      const data = await apiFetch(ENDPOINTS.adminOverview);
      clearAuthLoopState();
      document.getElementById('adminStats').innerHTML = renderStatsHtml(data.metrics || {});

      document.getElementById('llmProvider').value = data.settings.llm.provider;
      document.getElementById('llmModel').value = data.settings.llm.model;
      document.getElementById('llmBaseUrl').value = data.settings.llm.baseUrl || '';
      const maxCharsEl = document.getElementById('llmMaxChars');
      if (maxCharsEl) maxCharsEl.value = data.settings.llm.maxInputCharsJob || 3500;
      const usdToPenEl = document.getElementById('llmUsdToPen');
      if (usdToPenEl) usdToPenEl.value = data.settings.usdToPen || 3.75;

      const compCfg = data.portalConfigs?.computrabajo;
      const bumCfg = data.portalConfigs?.bumeran;
      document.getElementById('selComputrabajo').value = JSON.stringify(compCfg?.selectors || {}, null, 2);
      document.getElementById('selBumeran').value = JSON.stringify(bumCfg?.selectors || {}, null, 2);
      const compToggle = document.getElementById('portalComputrabajoEnabled');
      if (compToggle) compToggle.checked = compCfg?.enabled !== false;
      const bumToggle = document.getElementById('portalBumeranEnabled');
      if (bumToggle) bumToggle.checked = bumCfg?.enabled !== false;

      cachedUsers = data.users || [];
      cachedPlans = data.plans || [];
      cachedPayments = data.payments || [];
      cachedRecentApps = data.recentApplications || [];
      cachedLeads = data.cvEvalLeads || [];
      cachedSources = data.sourceBreakdown || [];

      renderSourcesStrip();
      renderFilteredUsers();
      renderFilteredPayments();
      renderFilteredActivity();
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
        const maxCharsVal = Number(document.getElementById('llmMaxChars')?.value);
        const usdToPenVal = Number(document.getElementById('llmUsdToPen')?.value);
        await apiFetch(ENDPOINTS.adminLlm, {
          method: 'PUT',
          body: JSON.stringify({
            provider: document.getElementById('llmProvider').value,
            model: document.getElementById('llmModel').value.trim(),
            baseUrl: document.getElementById('llmBaseUrl').value.trim(),
            maxInputCharsJob: Number.isFinite(maxCharsVal) && maxCharsVal > 0 ? maxCharsVal : undefined,
            usdToPen: Number.isFinite(usdToPenVal) && usdToPenVal > 1 ? usdToPenVal : undefined
          })
        });
        setNotice(msg, WEB_COPY.admin.settingsSaved, 'ok');
        await refreshAdminOverview();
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
          const toggleEl = document.getElementById(portal === 'computrabajo' ? 'portalComputrabajoEnabled' : 'portalBumeranEnabled');
          await apiFetch(ENDPOINTS.adminPortal(portal), {
            method: 'PUT',
            body: JSON.stringify({
              selectors: JSON.parse(raw),
              enabled: toggleEl ? toggleEl.checked : undefined
            })
          });
          setNotice(msg, WEB_COPY.admin.portalUpdated(portal), 'ok');
          await refreshAdminOverview();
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

  const growthController = createAdminGrowthController({ onChanged: refreshAdminOverview });
  const growthNavBtn = document.querySelector('.nav-item[data-tab="growth"]');
  let growthLoaded = false;
  const openGrowthOnce = () => {
    if (growthLoaded) return;
    growthLoaded = true;
    growthController.open();
  };
  growthNavBtn?.addEventListener('click', openGrowthOnce);

  const requestedTab = new URLSearchParams(window.location.search).get('tab');
  if (requestedTab && /^[a-z0-9_-]+$/i.test(requestedTab)) {
    const requestedNavBtn = document.querySelector(`.nav-item[data-tab="${requestedTab}"]`);
    requestedNavBtn?.click();
    if (requestedTab === 'marketing') openMarketingOnce();
    if (requestedTab === 'growth') openGrowthOnce();
  }
}
