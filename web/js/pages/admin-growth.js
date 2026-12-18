import { ENDPOINTS } from '../config.js';
import { WEB_COPY } from '../copy.es.js';
import { apiFetch } from '../api.js';
import { escapeHtml, formatDatePe, setNotice, withButtonBusy } from '../dom.js';

function sanitizeCsvCell(value) {
  const s = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function createAdminGrowthController({ onChanged } = {}) {
  const copy = WEB_COPY.landing.growth.admin;
  let initialized = false;
  let activeVouchers = [];
  let activeBatchName = '';

  const $ = (id) => document.getElementById(id);

  function notify(msg, tone = 'ok') {
    setNotice($('growthGlobalMsg'), msg, tone);
  }

  function renderStats(data) {
    const partners = data.affiliatePartners || [];
    const batches = data.voucherBatches || [];
    const inquiries = data.partnerInquiries || [];
    const pendingPay = partners.reduce((acc, p) => acc + Number(p.unpaidCommissionPen || 0), 0);
    const totalCodes = batches.reduce((acc, b) => acc + Number(b.totalCount || 0), 0);
    const usedCodes = batches.reduce((acc, b) => acc + Number(b.redeemedCount || 0), 0);
    const row = $('growthStatsRow');
    if (!row) return;
    row.innerHTML = `
      <div class="stat"><div class="stat-k">Afiliados activos</div><div class="stat-v">${partners.filter((p) => p.active).length}</div></div>
      <div class="stat"><div class="stat-k">Comisión por pagar</div><div class="stat-v">S/ ${pendingPay.toFixed(2)}</div></div>
      <div class="stat"><div class="stat-k">Códigos B2B</div><div class="stat-v">${usedCodes} / ${totalCodes}</div></div>
      <div class="stat"><div class="stat-k">Solicitudes</div><div class="stat-v">${inquiries.length}</div></div>
    `;
  }

  function renderAffiliates(partners) {
    const tbody = $('affiliatesTableBody');
    if (!tbody) return;
    if (!partners.length) {
      tbody.innerHTML = `<tr><td colspan="7" class="small muted">${escapeHtml(copy.noAffiliates)}</td></tr>`;
      return;
    }
    const dl = WEB_COPY.admin.dataLabels.growthAffiliates;
    tbody.innerHTML = partners.map((p) => `
      <tr>
        <td class="mono" data-label="${escapeHtml(dl.code)}">${escapeHtml(p.code)}</td>
        <td data-label="${escapeHtml(dl.creator)}">
          <div>${escapeHtml(p.partnerName)}</div>
          <div class="small muted">${escapeHtml(p.partnerEmail || p.partnerPhone || '-')}</div>
        </td>
        <td class="tabular" data-label="${escapeHtml(dl.sales)}">${Number(p.salesCount || 0)} (S/ ${Number(p.grossPen || 0).toFixed(2)})</td>
        <td class="tabular" data-label="${escapeHtml(dl.commission)}">S/ ${Number(p.commissionPen || 0).toFixed(2)} (${Number(p.commissionPct || 30)}%)</td>
        <td class="tabular" data-label="${escapeHtml(dl.unpaid)}">S/ ${Number(p.unpaidCommissionPen || 0).toFixed(2)}</td>
        <td data-label="${escapeHtml(dl.status)}"><span class="pill ${p.active ? 'pill-ok' : 'pill-warn'}">${p.active ? escapeHtml(copy.statusActive) : escapeHtml(copy.statusInactive)}</span></td>
        <td class="admin-action-col" data-label="${escapeHtml(dl.actions)}">
          ${Number(p.unpaidCommissionPen || 0) > 0
            ? `<button type="button" class="btn btn-secondary btn-sm mark-aff-paid-btn" data-code="${escapeHtml(p.code)}">Marcar pagado</button>`
            : '<span class="small muted">Al día</span>'}
        </td>
      </tr>
    `).join('');
  }

  function renderBatches(batches) {
    const tbody = $('voucherBatchesTableBody');
    if (!tbody) return;
    if (!batches.length) {
      tbody.innerHTML = `<tr><td colspan="5" class="small muted">${escapeHtml(copy.noBatches)}</td></tr>`;
      return;
    }
    const dl = WEB_COPY.admin.dataLabels.growthBatches;
    tbody.innerHTML = batches.map((b) => `
      <tr>
        <td class="mono" data-label="${escapeHtml(dl.batch)}">${escapeHtml(b.batchName)}</td>
        <td data-label="${escapeHtml(dl.org)}">${escapeHtml(b.partnerOrg || '-')}</td>
        <td class="small" data-label="${escapeHtml(dl.plan)}">${escapeHtml(b.planId)} (${Number(b.creditsAmount || 0)} créd.)</td>
        <td class="tabular" data-label="${escapeHtml(dl.redeemed)}">${Number(b.redeemedCount || 0)} / ${Number(b.totalCount || 0)}</td>
        <td class="admin-action-col" data-label="${escapeHtml(dl.actions)}"><button type="button" class="btn btn-ghost btn-sm view-batch-btn" data-batch="${escapeHtml(b.batchName)}">Ver</button></td>
      </tr>
    `).join('');
  }

  function renderInquiries(inquiries) {
    const tbody = $('partnerInquiriesTableBody');
    if (!tbody) return;
    if (!inquiries.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="small muted">${escapeHtml(copy.noInquiries)}</td></tr>`;
      return;
    }
    const dl = WEB_COPY.admin.dataLabels.growthInquiries;
    tbody.innerHTML = inquiries.map((inq) => `
      <tr>
        <td class="small muted tabular" data-label="${escapeHtml(dl.date)}">${escapeHtml(formatDatePe(inq.createdAt))}</td>
        <td data-label="${escapeHtml(dl.type)}"><span class="pill">${escapeHtml(inq.type)}</span></td>
        <td data-label="${escapeHtml(dl.org)}">${escapeHtml(inq.orgName || '-')}</td>
        <td class="small" data-label="${escapeHtml(dl.contact)}">
          <div>${escapeHtml(inq.name)}</div>
          <div class="muted">${escapeHtml(inq.email)}${inq.phone ? ` · ${escapeHtml(inq.phone)}` : ''}</div>
        </td>
        <td class="small" data-label="${escapeHtml(dl.volume)}">${escapeHtml(inq.volume || '-')}</td>
        <td class="small" data-label="${escapeHtml(dl.message)}">${escapeHtml(inq.message || '-')}</td>
      </tr>
    `).join('');
  }

  function displayBatchVouchers(batchName, vouchers) {
    activeBatchName = batchName || '';
    activeVouchers = Array.isArray(vouchers) ? vouchers : [];
    const label = $('selectedBatchLabel');
    const box = $('voucherCodesBox');
    const copyBtn = $('copyBatchCodesBtn');
    const csvBtn = $('downloadBatchCsvBtn');
    if (label) label.textContent = batchName ? `Lote: ${batchName} (${activeVouchers.length})` : 'Códigos del lote';
    if (box) {
      box.textContent = activeVouchers.length
        ? activeVouchers.map((v) => `${v.code}  [${v.redeemedAt ? `${copy.statusUsed}: ${v.redeemedByEmail}` : copy.statusAvailable}]`).join('\n')
        : 'Sin códigos en este lote.';
    }
    if (copyBtn) copyBtn.disabled = activeVouchers.length === 0;
    if (csvBtn) csvBtn.disabled = activeVouchers.length === 0;
  }

  async function refresh() {
    try {
      const data = await apiFetch(ENDPOINTS.adminGrowthOverview);
      renderStats(data);
      renderAffiliates(data.affiliatePartners || []);
      renderBatches(data.voucherBatches || []);
      renderInquiries(data.partnerInquiries || []);
    } catch (err) {
      notify(err.message || copy.loadError, 'err');
    }
  }

  function bindOnce() {
    if (initialized) return;
    initialized = true;

    $('refreshGrowthBtn')?.addEventListener('click', refresh);

    $('affCreateForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const code = $('affCode')?.value.trim().toUpperCase() || '';
      const partnerName = $('affName')?.value.trim() || '';
      if (code.length < 3 || partnerName.length < 2) {
        notify(copy.affiliateMissing, 'err');
        return;
      }
      withButtonBusy($('affSaveBtn'), async () => {
        try {
          await apiFetch(ENDPOINTS.adminGrowthAffiliates, {
            method: 'POST',
            body: JSON.stringify({
              code,
              partnerName,
              partnerEmail: $('affEmail')?.value.trim() || '',
              partnerPhone: $('affPhone')?.value.trim() || '',
              commissionPct: Number($('affCommissionPct')?.value || 30),
              buyerBonusCredits: Number($('affBuyerBonus')?.value || 10),
              active: Boolean($('affActive')?.checked)
            })
          });
          notify(copy.affiliateSaved(code), 'ok');
          $('affCreateForm')?.reset();
          if ($('affCommissionPct')) $('affCommissionPct').value = '30';
          if ($('affBuyerBonus')) $('affBuyerBonus').value = '10';
          if ($('affActive')) $('affActive').checked = true;
          await refresh();
          onChanged?.();
        } catch (err) {
          notify(err.message || WEB_COPY.common.unexpectedError, 'err');
        }
      });
    });

    $('voucherBatchForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const batchName = $('vbBatchName')?.value.trim() || '';
      const partnerOrg = $('vbPartnerOrg')?.value.trim() || '';
      const planId = $('vbPlanId')?.value || 'plus_90';
      const count = Number($('vbCount')?.value || 0);
      const durationDays = Number($('vbDurationDays')?.value || 30);
      const codePrefix = $('vbCodePrefix')?.value.trim() || 'B2B';
      if (!batchName || count < 1) {
        notify(copy.voucherMissing, 'err');
        return;
      }
      withButtonBusy($('vbCreateBtn'), async () => {
        try {
          const out = await apiFetch(ENDPOINTS.adminGrowthVouchers, {
            method: 'POST',
            body: JSON.stringify({ batchName, partnerOrg, planId, count, durationDays, codePrefix })
          });
          displayBatchVouchers(out.batchName, out.vouchers || []);
          notify(copy.voucherCreated(out.batchName, out.count), 'ok');
          await refresh();
          onChanged?.();
        } catch (err) {
          notify(err.message || WEB_COPY.common.unexpectedError, 'err');
        }
      });
    });

    $('affiliatesTableBody')?.addEventListener('click', (e) => {
      const btn = e.target.closest('.mark-aff-paid-btn');
      if (!btn) return;
      const code = btn.dataset.code || '';
      withButtonBusy(btn, async () => {
        try {
          const out = await apiFetch(ENDPOINTS.adminGrowthAffiliatePaid(code), { method: 'POST' });
          notify(copy.affiliatePaid(code, Number(out?.updatedCount || 0)), 'ok');
          await refresh();
          onChanged?.();
        } catch (err) {
          notify(err.message || WEB_COPY.common.unexpectedError, 'err');
        }
      });
    });

    $('voucherBatchesTableBody')?.addEventListener('click', (e) => {
      const btn = e.target.closest('.view-batch-btn');
      if (!btn) return;
      const batch = btn.dataset.batch || '';
      withButtonBusy(btn, async () => {
        try {
          const out = await apiFetch(ENDPOINTS.adminGrowthVoucherBatch(batch));
          displayBatchVouchers(out.batchName, out.vouchers || []);
          notify(copy.batchLoaded(out.batchName, (out.vouchers || []).length), 'ok');
        } catch (err) {
          notify(err.message || WEB_COPY.common.unexpectedError, 'err');
        }
      });
    });

    $('copyBatchCodesBtn')?.addEventListener('click', async () => {
      const lines = activeVouchers.filter((v) => !v.redeemedAt).map((v) => v.code);
      const list = lines.length ? lines : activeVouchers.map((v) => v.code);
      if (!list.length) return;
      await navigator.clipboard.writeText(list.join('\n')).catch(() => {});
      notify(copy.codesCopied(list.length), 'ok');
    });

    $('downloadBatchCsvBtn')?.addEventListener('click', () => {
      if (!activeVouchers.length) return;
      const header = ['code', 'batchName', 'partnerOrg', 'planId', 'creditsAmount', 'durationDays', 'redeemedByEmail', 'redeemedAt'];
      const rows = activeVouchers.map((v) => [
        v.code,
        v.batchName,
        v.partnerOrg,
        v.planId,
        v.creditsAmount,
        v.durationDays,
        v.redeemedByEmail || '',
        v.redeemedAt || ''
      ].map(sanitizeCsvCell).join(','));
      const csv = [header.join(','), ...rows].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(activeBatchName || 'lote').replace(/[^a-zA-Z0-9_-]/g, '_')}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    });
  }

  return {
    open() {
      bindOnce();
      refresh();
    }
  };
}
