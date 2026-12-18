import { ENDPOINTS } from '../config.js';
import { WEB_COPY } from '../copy.es.js';
import { apiFetch } from '../api.js';
import { escapeHtml, formatDatePe, setNotice, withButtonBusy } from '../dom.js';

export function createAdminMarketingController() {
  const copy = WEB_COPY.admin.marketing;
  let initialized = false;
  let overview = null;
  let sequencesByState = {};
  let selectedState = 'FREE_EXHAUSTED';
  let selectedStep = 1;
  let eligibleCandidates = [];
  let recipients = [];
  const selectedRecipientIds = new Set();
  let confirmCallback = null;
  let bcPreviewTimer = null;

  const $ = (id) => document.getElementById(id);

  function notify(message, tone = 'ok') {
    setNotice($('mktGlobalMsg'), message, tone);
  }

  function openConfirm(title, text, onConfirm) {
    $('mktConfirmTitle').textContent = title;
    $('mktConfirmText').textContent = text;
    confirmCallback = onConfirm;
    $('mktConfirmModal')?.classList.remove('hidden');
  }

  function closeConfirm() {
    confirmCallback = null;
    $('mktConfirmModal')?.classList.add('hidden');
  }

  function renderKpis() {
    if (!overview) return;
    const totalFunnel = Object.values(overview.stateCounts || {}).reduce((acc, n) => acc + n, 0);
    const eng = overview.engagement30d || {};
    const openRate = eng.totalSent30d > 0 ? Math.round((eng.totalOpened30d / eng.totalSent30d) * 100) : 0;
    const clickRate = eng.totalSent30d > 0 ? Math.round((eng.totalClicked30d / eng.totalSent30d) * 100) : 0;

    $('mktKpis').innerHTML = `
      <div class="stat"><div class="stat-k">Elegibles ahora</div><div class="stat-v">${eligibleCandidates.length}</div></div>
      <div class="stat"><div class="stat-k">Enviados 24h</div><div class="stat-v">${overview.sentLast24h} <span class="small muted">/ ${overview.config.dailySendCap}</span></div></div>
      <div class="stat"><div class="stat-k">Usuarios en embudo</div><div class="stat-v">${totalFunnel}</div></div>
      <div class="stat"><div class="stat-k">Bajas / Rebotes</div><div class="stat-v">${overview.unsubscribedCount} / ${overview.bouncedCount || 0}</div></div>
      <div class="stat"><div class="stat-k">Apertura / Clic (30d)</div><div class="stat-v">${openRate}% / ${clickRate}%</div></div>
    `;
    $('mktRunBatchBtn').textContent = `Ejecutar envíos elegibles (${eligibleCandidates.length})`;
  }

  function renderBadges() {
    if (!overview) return;
    const tBadge = $('mktTransportBadge');
    const aBadge = $('mktAutomationBadge');
    const mode = overview.transportMode || 'none';
    tBadge.textContent = copy.transportLabels[mode] || mode;
    tBadge.className = `pill ${mode === 'none' ? 'pill-warn' : 'pill-ok'}`;

    const autoOn = Boolean(overview.config?.automationEnabled);
    aBadge.textContent = autoOn ? copy.automationOn : copy.automationPaused;
    aBadge.className = `pill ${autoOn ? 'pill-ok' : 'pill-warn'}`;
  }

  function hydrateConfigForm() {
    const c = overview?.config;
    if (!c) return;
    $('mktAutomationEnabled').checked = Boolean(c.automationEnabled);
    $('mktWelcomeEnabled').checked = c.welcomeEmailEnabled !== false;
    $('mktPaymentEnabled').checked = c.paymentEmailEnabled !== false;
    $('mktTrackingEnabled').checked = c.trackingEnabled !== false;
    $('mktCooldownHours').value = c.cooldownHours ?? 72;
    $('mktDailyCap').value = c.dailySendCap ?? 100;
    $('mktSenderName').value = c.senderName || 'Josué de Submitt';
    $('mktReplyTo').value = c.replyToEmail || '';
  }

  function renderFunnelGrid() {
    if (!overview) return;
    const seqs = overview.sequences || [];
    $('mktFunnelGrid').innerHTML = seqs
      .map((seq) => {
        const count = overview.stateCounts?.[seq.state] || 0;
        const active = seq.state === selectedState ? 'active' : '';
        return `
          <button type="button" class="mkt-funnel-card ${active}" data-state="${escapeHtml(seq.state)}">
            <div class="row between">
              <span class="mkt-funnel-num">${count}</span>
              <span class="pill">${seq.steps.length} pasos</span>
            </div>
            <div class="small" style="font-weight:600">${escapeHtml(seq.label)}</div>
          </button>
        `;
      })
      .join('');
  }

  function populateStateSelects() {
    const seqs = overview?.sequences || [];
    const batchSel = $('mktBatchStateFilter');
    const recSel = $('mktRecStateFilter');
    if (batchSel && batchSel.options.length <= 1) {
      seqs.forEach((s) => {
        const opt = document.createElement('option');
        opt.value = s.state;
        opt.textContent = `Solo: ${s.label}`;
        batchSel.appendChild(opt);
      });
    }
    if (recSel && recSel.options.length <= 1) {
      seqs.forEach((s) => {
        const opt = document.createElement('option');
        opt.value = s.state;
        opt.textContent = s.label;
        recSel.appendChild(opt);
      });
      const leadOpt = document.createElement('option');
      leadOpt.value = 'CV_EVAL_LEAD';
      leadOpt.textContent = 'Evaluó CV sin cuenta (/evaluar-cv)';
      recSel.appendChild(leadOpt);
    }
  }

  function renderSequenceExplorer() {
    const seq = sequencesByState[selectedState];
    if (!seq) return;
    $('mktSeqBadge').textContent = seq.label;
    $('mktSeqDesc').textContent = seq.description;
    $('mktSeqExit').textContent = `Salida automática: ${seq.exitCondition}`;

    $('mktStepsList').innerHTML = seq.steps
      .map((st) => {
        const active = st.step === selectedStep ? 'active' : '';
        return `
          <button type="button" class="mkt-step-btn ${active}" data-step="${st.step}">
            <div class="row between">
              <span style="font-weight:600;font-size:13px">Paso ${st.step} · ${escapeHtml(st.angle)}</span>
              <span class="pill">Día ${st.delayDays}</span>
            </div>
            <div class="small muted">${escapeHtml(st.goal)}</div>
          </button>
        `;
      })
      .join('');

    loadLifecyclePreview();
  }

  async function loadLifecyclePreview() {
    $('mktPreviewSubject').textContent = WEB_COPY.common.loading;
    try {
      const data = await apiFetch(ENDPOINTS.adminMarketingPreview, {
        method: 'POST',
        body: JSON.stringify({ state: selectedState, step: selectedStep })
      });
      $('mktPreviewSubject').textContent = `Asunto: ${data.subject}`;
      $('mktLifecycleIframe').srcdoc = data.html || '';
    } catch (err) {
      $('mktPreviewSubject').textContent = err.message || WEB_COPY.common.unexpectedError;
    }
  }

  function renderEligibleTable() {
    $('mktEligibleCountLabel').textContent = String(eligibleCandidates.length);
    const tbody = $('mktEligibleBody');
    if (!eligibleCandidates.length) {
      tbody.innerHTML = `<tr><td colspan="5" class="muted">${copy.noEligible}</td></tr>`;
      return;
    }
    const dl = WEB_COPY.admin.dataLabels.mktEligible;
    tbody.innerHTML = eligibleCandidates
      .map((c) => {
        const seqLabel = sequencesByState[c.state]?.label || c.state;
        return `
          <tr>
            <td data-label="${escapeHtml(dl.user)}"><strong>${escapeHtml(c.fullName || c.email)}</strong><div class="small muted">${escapeHtml(c.email)}</div></td>
            <td data-label="${escapeHtml(dl.state)}"><span class="pill">${escapeHtml(seqLabel)}</span></td>
            <td class="tabular" data-label="${escapeHtml(dl.step)}">#${c.nextStep}/${c.totalSteps}</td>
            <td class="tabular" data-label="${escapeHtml(dl.plan)}"><span class="pill">${escapeHtml(c.planId)}</span> · ${c.creditsBalance}</td>
            <td class="small muted" data-label="${escapeHtml(dl.reason)}">${escapeHtml(c.reason)}</td>
          </tr>
        `;
      })
      .join('');
  }

  function renderCampaignsAndLogs(campaigns, logs) {
    const campEl = $('mktCampaignsList');
    if (!campaigns?.length) {
      campEl.innerHTML = `<p class="small muted m-0">${copy.noCampaigns}</p>`;
    } else {
      campEl.innerHTML = campaigns
        .slice(0, 8)
        .map((c) => `
          <div class="notice row between wrap">
            <div>
              <strong>${escapeHtml(c.name || c.subject)}</strong>
              <div class="small muted">${escapeHtml(c.kind)} · ${formatDatePe(c.createdAt)}</div>
            </div>
            <div class="row gap-sm">
              <span class="pill pill-ok">${c.sentCount} enviados</span>
              ${c.failedCount > 0 ? `<span class="pill pill-err">${c.failedCount} fallidos</span>` : ''}
            </div>
          </div>
        `)
        .join('');
    }

    const tbody = $('mktLogsBody');
    if (!logs?.length) {
      tbody.innerHTML = `<tr><td colspan="7" class="muted">${copy.noLogs}</td></tr>`;
      return;
    }
    const dlLogs = WEB_COPY.admin.dataLabels.mktLogs;
    tbody.innerHTML = logs
      .map((l) => {
        const statusCls = l.status === 'SENT' ? 'pill-ok' : (l.status === 'BOUNCED' ? 'pill-warn' : 'pill-err');
        const stepTxt = l.sequenceStep > 0 ? `#${l.sequenceStep}` : '-';
        return `
          <tr>
            <td data-label="${escapeHtml(dlLogs.email)}"><strong class="admin-email-text">${escapeHtml(l.recipientEmail)}</strong></td>
            <td class="small muted" data-label="${escapeHtml(dlLogs.state)}">${escapeHtml(l.lifecycleState)}</td>
            <td class="tabular" data-label="${escapeHtml(dlLogs.step)}">${stepTxt}</td>
            <td class="small" data-label="${escapeHtml(dlLogs.subject)}">${escapeHtml(l.subject)}${l.errorMessage ? `<div class="small" style="color:var(--err)">${escapeHtml(l.errorMessage)}</div>` : ''}</td>
            <td data-label="${escapeHtml(dlLogs.result)}"><span class="pill ${statusCls}">${escapeHtml(l.status)}</span></td>
            <td class="small muted tabular" data-label="${escapeHtml(dlLogs.engagement)}">${l.openCount || 0} / ${l.clickCount || 0}</td>
            <td class="small muted tabular" data-label="${escapeHtml(dlLogs.date)}">${formatDatePe(l.sentAt)}</td>
          </tr>
        `;
      })
      .join('');
  }

  async function refreshOverview() {
    try {
      overview = await apiFetch(ENDPOINTS.adminMarketingOverview);
      sequencesByState = Object.fromEntries((overview.sequences || []).map((s) => [s.state, s]));
      if (!sequencesByState[selectedState] && overview.sequences?.length) {
        selectedState = overview.sequences[0].state;
      }
      eligibleCandidates = overview.eligibleCandidates || [];
      renderBadges();
      hydrateConfigForm();
      populateStateSelects();
      renderKpis();
      renderFunnelGrid();
      renderSequenceExplorer();
      renderEligibleTable();
      renderCampaignsAndLogs(overview.campaigns, overview.logs);
    } catch (err) {
      notify(err.message || WEB_COPY.common.unexpectedError, 'err');
    }
  }

  async function refreshLogs() {
    const status = $('mktLogsStatusFilter')?.value || 'ALL';
    const search = $('mktLogsSearch')?.value || '';
    const qs = new URLSearchParams({ status, search, limit: '100' }).toString();
    try {
      const data = await apiFetch(`${ENDPOINTS.adminMarketingLogs}?${qs}`);
      renderCampaignsAndLogs(overview?.campaigns || [], data.logs || []);
    } catch (err) {
      notify(err.message || WEB_COPY.common.unexpectedError, 'err');
    }
  }

  // Broadcast helpers
  function getFilteredRecipients() {
    const q = ($('mktRecSearch')?.value || '').trim().toLowerCase();
    const st = $('mktRecStateFilter')?.value || 'ALL';
    const pl = $('mktRecPlanFilter')?.value || 'ALL';
    return recipients.filter((r) => {
      if (st !== 'ALL' && r.lifecycleState !== st) return false;
      if (pl !== 'ALL' && r.planId !== pl) return false;
      if (q && !r.email.toLowerCase().includes(q) && !r.fullName.toLowerCase().includes(q)) return false;
      return true;
    });
  }

  function renderRecipientsList() {
    const listEl = $('mktRecipientsList');
    const filtered = getFilteredRecipients();
    $('mktSelectedRecipientsCount').textContent = String(selectedRecipientIds.size);
    $('mktBcSendBtn').textContent = `Enviar campaña HTML (${selectedRecipientIds.size} seleccionados)`;
    if (!filtered.length) {
      listEl.innerHTML = `<div class="small muted" style="padding:16px;text-align:center">No hay destinatarios que coincidan.</div>`;
      return;
    }
    listEl.innerHTML = filtered
      .map((r) => {
        const checked = selectedRecipientIds.has(r.id);
        const stLabel = sequencesByState[r.lifecycleState]?.label || r.lifecycleState;
        return `
          <button type="button" class="mkt-recipient-row" data-rec-id="${escapeHtml(r.id)}">
            <div class="row gap-sm">
              <input type="checkbox" ${checked ? 'checked' : ''} tabindex="-1" style="pointer-events:none;width:15px;height:15px" />
              <div>
                <div style="font-weight:600;font-size:13px">${escapeHtml(r.fullName)}</div>
                <div class="small muted">${escapeHtml(r.email)}</div>
              </div>
            </div>
            <div class="row gap-sm">
              <span class="pill">${escapeHtml(stLabel)}</span>
              <span class="pill">${escapeHtml(r.planId)} (${r.creditsBalance})</span>
            </div>
          </button>
        `;
      })
      .join('');
  }

  async function loadRecipients() {
    try {
      const data = await apiFetch(ENDPOINTS.adminMarketingRecipients);
      recipients = data.recipients || [];
      if (selectedRecipientIds.size === 0) {
        recipients.forEach((r) => selectedRecipientIds.add(r.id));
      }
      renderRecipientsList();
    } catch (err) {
      notify(err.message || WEB_COPY.common.unexpectedError, 'err');
    }
  }

  function readBroadcastPayload() {
    return {
      subject: $('mktBcSubject').value,
      preheader: $('mktBcPreheader').value,
      headline: $('mktBcHeadline').value,
      bodyText: $('mktBcBody').value,
      highlightBox: $('mktBcHighlight').value,
      ctaLabel: $('mktBcCtaLabel').value,
      ctaPathOrUrl: $('mktBcCtaUrl').value,
      psNote: $('mktBcPs').value
    };
  }

  function applyPreset(preset) {
    $('mktBcSubject').value = preset.subject;
    $('mktBcPreheader').value = preset.preheader;
    $('mktBcHeadline').value = preset.headline;
    $('mktBcBody').value = preset.bodyText;
    $('mktBcHighlight').value = preset.highlightBox;
    $('mktBcCtaLabel').value = preset.ctaLabel;
    $('mktBcCtaUrl').value = preset.ctaPathOrUrl;
    $('mktBcPs').value = preset.psNote;
    scheduleBroadcastPreview();
  }

  function scheduleBroadcastPreview() {
    clearTimeout(bcPreviewTimer);
    bcPreviewTimer = setTimeout(async () => {
      try {
        const firstSel = recipients.find((r) => selectedRecipientIds.has(r.id));
        const data = await apiFetch(ENDPOINTS.adminMarketingBroadcast, {
          method: 'POST',
          body: JSON.stringify({
            mode: 'preview',
            ...readBroadcastPayload(),
            sampleName: firstSel?.fullName || 'Ana Pérez',
            samplePlanId: firstSel?.planId || 'free'
          })
        });
        $('mktBcPreviewSubject').textContent = `Asunto: ${data.subject}`;
        $('mktBcIframe').srcdoc = data.html || '';
      } catch {
        // Ignore transient preview errors while typing
      }
    }, 240);
  }

  function bindEventsOnce() {
    if (initialized) return;
    initialized = true;

    // Subtabs
    document.querySelectorAll('.mkt-subtab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.mktSubtab;
        document.querySelectorAll('.mkt-subtab-btn').forEach((b) => b.classList.toggle('active', b === btn));
        $('mktPaneLifecycle').classList.toggle('hidden', target !== 'lifecycle');
        $('mktPaneBroadcast').classList.toggle('hidden', target !== 'broadcast');
        $('mktPaneLogs').classList.toggle('hidden', target !== 'logs');
        if (target === 'broadcast' && !recipients.length) loadRecipients();
        if (target === 'logs') refreshLogs();
      });
    });

    // Viewport toggle (Desktop / Mobile)
    document.querySelectorAll('.mkt-vp-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const frameId = btn.dataset.target === 'broadcast' ? 'mktBcIframe' : 'mktLifecycleIframe';
        $(frameId)?.classList.toggle('mobile', btn.dataset.vp === 'mobile');
      });
    });

    $('mktRefreshOverviewBtn')?.addEventListener('click', () => refreshOverview());

    $('mktVerifyTransportBtn')?.addEventListener('click', () => {
      const btn = $('mktVerifyTransportBtn');
      withButtonBusy(btn, async () => {
        try {
          const res = await apiFetch(ENDPOINTS.adminMarketingVerify, { method: 'POST', body: '{}' });
          notify(res.detail || 'Verificado', res.ok ? 'ok' : 'err');
        } catch (err) {
          notify(err.message || WEB_COPY.common.unexpectedError, 'err');
        }
      });
    });

    $('mktSaveConfigBtn')?.addEventListener('click', () => {
      const btn = $('mktSaveConfigBtn');
      withButtonBusy(btn, async () => {
        try {
          const res = await apiFetch(ENDPOINTS.adminMarketingConfig, {
            method: 'PUT',
            body: JSON.stringify({
              automationEnabled: $('mktAutomationEnabled').checked,
              welcomeEmailEnabled: $('mktWelcomeEnabled').checked,
              paymentEmailEnabled: $('mktPaymentEnabled').checked,
              trackingEnabled: $('mktTrackingEnabled').checked,
              cooldownHours: Number($('mktCooldownHours').value),
              dailySendCap: Number($('mktDailyCap').value),
              senderName: $('mktSenderName').value.trim(),
              replyToEmail: $('mktReplyTo').value.trim()
            })
          });
          overview.config = res.config;
          renderBadges();
          renderKpis();
          notify(copy.configSaved, 'ok');
        } catch (err) {
          notify(err.message || WEB_COPY.common.unexpectedError, 'err');
        }
      });
    });

    $('mktFunnelGrid')?.addEventListener('click', (e) => {
      const card = e.target.closest('.mkt-funnel-card');
      if (!card) return;
      selectedState = card.dataset.state;
      selectedStep = 1;
      renderFunnelGrid();
      renderSequenceExplorer();
    });

    $('mktStepsList')?.addEventListener('click', (e) => {
      const btn = e.target.closest('.mkt-step-btn');
      if (!btn) return;
      selectedStep = Number(btn.dataset.step || 1);
      renderSequenceExplorer();
    });

    $('mktDryRunBtn')?.addEventListener('click', () => {
      const btn = $('mktDryRunBtn');
      withButtonBusy(btn, async () => {
        try {
          const targetState = $('mktBatchStateFilter')?.value || 'ALL';
          const res = await apiFetch(ENDPOINTS.adminMarketingDispatch, {
            method: 'POST',
            body: JSON.stringify({ mode: 'dry_run', targetState })
          });
          eligibleCandidates = res.candidates || [];
          renderKpis();
          renderEligibleTable();
          notify(copy.dryRunDone(res.eligibleCount || 0), 'ok');
        } catch (err) {
          notify(err.message || WEB_COPY.common.unexpectedError, 'err');
        }
      });
    });

    $('mktRunBatchBtn')?.addEventListener('click', () => {
      if (!eligibleCandidates.length) {
        notify(copy.noEligible, 'err');
        return;
      }
      const cooldown = overview?.config?.cooldownHours ?? 72;
      openConfirm(
        copy.confirmBatchTitle,
        copy.confirmBatchBody(eligibleCandidates.length, cooldown),
        async () => {
          const targetState = $('mktBatchStateFilter')?.value || 'ALL';
          const res = await apiFetch(ENDPOINTS.adminMarketingDispatch, {
            method: 'POST',
            body: JSON.stringify({ mode: 'send_batch', targetState })
          });
          notify(
            copy.batchDone(res.sentCount || 0, res.failedCount || 0),
            res.failedCount > 0 || res.skippedReason ? 'err' : 'ok'
          );
          await refreshOverview();
        }
      );
    });

    $('mktSendLifecycleTestBtn')?.addEventListener('click', () => {
      const email = $('mktLifecycleTestEmail').value.trim();
      if (!email) return;
      withButtonBusy($('mktSendLifecycleTestBtn'), async () => {
        try {
          await apiFetch(ENDPOINTS.adminMarketingDispatch, {
            method: 'POST',
            body: JSON.stringify({
              mode: 'send_test',
              recipientEmail: email,
              state: selectedState,
              step: selectedStep
            })
          });
          notify(copy.testSent(email), 'ok');
        } catch (err) {
          notify(err.message || WEB_COPY.common.unexpectedError, 'err');
        }
      });
    });

    // Presets & Quick routes
    const presetsRow = $('mktPresetsRow');
    if (presetsRow) {
      presetsRow.innerHTML = copy.presets
        .map((p) => `<button type="button" class="btn btn-secondary btn-sm mkt-preset-btn" data-preset="${escapeHtml(p.id)}">${escapeHtml(p.label)}</button>`)
        .join('');
      presetsRow.addEventListener('click', (e) => {
        const btn = e.target.closest('.mkt-preset-btn');
        if (!btn) return;
        const found = copy.presets.find((p) => p.id === btn.dataset.preset);
        if (found) applyPreset(found);
      });
    }

    const routeSel = $('mktBcQuickRoute');
    if (routeSel) {
      routeSel.innerHTML = `<option value="">Ruta...</option>` +
        copy.quickRoutes.map((r) => `<option value="${escapeHtml(r.value)}">${escapeHtml(r.label)}</option>`).join('');
      routeSel.addEventListener('change', () => {
        if (routeSel.value) {
          $('mktBcCtaUrl').value = routeSel.value;
          routeSel.value = '';
          scheduleBroadcastPreview();
        }
      });
    }

    applyPreset(copy.presets[0]);

    ['mktBcSubject', 'mktBcPreheader', 'mktBcHeadline', 'mktBcBody', 'mktBcHighlight', 'mktBcCtaLabel', 'mktBcCtaUrl', 'mktBcPs'].forEach((id) => {
      $(id)?.addEventListener('input', scheduleBroadcastPreview);
    });

    $('mktRecSearch')?.addEventListener('input', renderRecipientsList);
    $('mktRecStateFilter')?.addEventListener('change', renderRecipientsList);
    $('mktRecPlanFilter')?.addEventListener('change', renderRecipientsList);

    $('mktRecipientsList')?.addEventListener('click', (e) => {
      const row = e.target.closest('.mkt-recipient-row');
      if (!row) return;
      const id = row.dataset.recId;
      if (selectedRecipientIds.has(id)) selectedRecipientIds.delete(id);
      else selectedRecipientIds.add(id);
      renderRecipientsList();
    });

    $('mktSelectFilteredBtn')?.addEventListener('click', () => {
      getFilteredRecipients().forEach((r) => selectedRecipientIds.add(r.id));
      renderRecipientsList();
    });

    $('mktClearRecipientsBtn')?.addEventListener('click', () => {
      selectedRecipientIds.clear();
      renderRecipientsList();
    });

    $('mktBcSendTestBtn')?.addEventListener('click', () => {
      const email = $('mktBcTestEmail').value.trim();
      if (!email) return;
      withButtonBusy($('mktBcSendTestBtn'), async () => {
        try {
          await apiFetch(ENDPOINTS.adminMarketingBroadcast, {
            method: 'POST',
            body: JSON.stringify({
              mode: 'send_test',
              testEmail: email,
              ...readBroadcastPayload()
            })
          });
          notify(copy.testSent(email), 'ok');
        } catch (err) {
          notify(err.message || WEB_COPY.common.unexpectedError, 'err');
        }
      });
    });

    $('mktBcSendBtn')?.addEventListener('click', () => {
      if (selectedRecipientIds.size === 0) {
        notify(copy.noRecipientsSelected, 'err');
        return;
      }
      const payload = readBroadcastPayload();
      openConfirm(
        copy.confirmBroadcastTitle,
        copy.confirmBroadcastBody(payload.subject, selectedRecipientIds.size),
        async () => {
          const res = await apiFetch(ENDPOINTS.adminMarketingBroadcast, {
            method: 'POST',
            body: JSON.stringify({
              mode: 'send_campaign',
              recipientIds: [...selectedRecipientIds],
              ...payload
            })
          });
          notify(
            copy.campaignSent(res.sentCount || 0, res.failedCount || 0),
            res.failedCount > 0 ? 'err' : 'ok'
          );
          await refreshOverview();
        }
      );
    });

    $('mktLogsRefreshBtn')?.addEventListener('click', () => refreshLogs());
    $('mktLogsStatusFilter')?.addEventListener('change', () => refreshLogs());

    $('mktConfirmCancelBtn')?.addEventListener('click', closeConfirm);
    $('mktConfirmCancelX')?.addEventListener('click', closeConfirm);
    $('mktConfirmOkBtn')?.addEventListener('click', () => {
      const fn = confirmCallback;
      closeConfirm();
      if (fn) {
        fn().catch((err) => notify(err.message || WEB_COPY.common.unexpectedError, 'err'));
      }
    });
  }

  return {
    open() {
      bindEventsOnce();
      refreshOverview();
    }
  };
}
