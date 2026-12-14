import { ENDPOINTS, MSG_TYPES } from './config.js';
import { WEB_COPY } from './copy.es.js';
import { apiFetch } from './api.js';
import { getStoredRefCode, trackEvent } from './analytics.js';
import { setNotice, withButtonBusy } from './dom.js';

const MP_SDK_URL = 'https://sdk.mercadopago.com/js/v2';

let sdkPromise = null;

function loadMercadoPagoSdk() {
  if (typeof window.MercadoPago === 'function') {
    return Promise.resolve(window.MercadoPago);
  }
  if (!sdkPromise) {
    sdkPromise = new Promise((resolve, reject) => {
      const existing = document.querySelector('script[data-mp-sdk="1"]');
      if (existing) {
        existing.addEventListener('load', () => resolve(window.MercadoPago), { once: true });
        existing.addEventListener('error', () => reject(new Error(WEB_COPY.billing.sdkLoadError)), { once: true });
        return;
      }
      const script = document.createElement('script');
      script.src = MP_SDK_URL;
      script.async = true;
      script.dataset.mpSdk = '1';
      script.onload = () => {
        if (typeof window.MercadoPago === 'function') {
          resolve(window.MercadoPago);
        } else {
          reject(new Error(WEB_COPY.billing.sdkLoadError));
        }
      };
      script.onerror = () => reject(new Error(WEB_COPY.billing.sdkLoadError));
      document.head.appendChild(script);
    });
  }
  return sdkPromise;
}

function getCssToken(name, fallback) {
  const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return val || fallback;
}

export function createDirectCheckoutController({ getAccountData, onPaymentSuccess }) {
  const panelEl = document.getElementById('directCheckoutPanel');
  const titleEl = document.getElementById('checkoutPlanTitle');
  const closeBtn = document.getElementById('closeCheckoutBtn');
  const payTabYape = document.getElementById('payTabYape');
  const payTabCard = document.getElementById('payTabCard');
  const yapeForm = document.getElementById('yapeCheckoutForm');
  const cardFormEl = document.getElementById('cardCheckoutForm');
  const yapeSubmitBtn = document.getElementById('yapePaySubmitBtn');
  const cardSubmitBtn = document.getElementById('cardPaySubmitBtn');
  const msgEl = document.getElementById('billingMsg');
  const affiliateInput = document.getElementById('checkoutAffiliateInput');
  const affiliateApplyBtn = document.getElementById('checkoutAffiliateApplyBtn');
  const affiliateMsg = document.getElementById('checkoutAffiliateMsg');

  let publicKey = '';
  let directEnabled = false;
  let mpInstance = null;
  let activeCardForm = null;
  let selectedPlan = null;
  let activeMethod = 'yape';
  let activeAffiliateCode = '';
  let affiliateManuallyEdited = false;

  async function validateAffiliateCode(rawCode, { silent = false } = {}) {
    const code = String(rawCode || '').trim().toUpperCase();
    if (!code) {
      activeAffiliateCode = '';
      if (affiliateMsg) setNotice(affiliateMsg, '');
      return;
    }
    if (!silent && affiliateMsg) {
      setNotice(affiliateMsg, WEB_COPY.landing.growth.affiliateChecking, 'ok');
    }
    try {
      const res = await apiFetch(`${ENDPOINTS.growthCode}?code=${encodeURIComponent(code)}`);
      if (res?.valid && res.code) {
        activeAffiliateCode = res.code;
        if (affiliateInput) affiliateInput.value = res.code;
        if (affiliateMsg) {
          setNotice(
            affiliateMsg,
            WEB_COPY.landing.growth.affiliateBonusHint(res.code, res.partnerName || res.code, res.buyerBonusCredits || 10),
            'ok'
          );
        }
        return;
      }
      activeAffiliateCode = '';
      if (silent) {
        if (affiliateInput && !affiliateManuallyEdited) affiliateInput.value = '';
        if (affiliateMsg) setNotice(affiliateMsg, '');
      } else if (affiliateMsg) {
        setNotice(affiliateMsg, WEB_COPY.landing.growth.affiliateInvalid, 'err');
      }
    } catch {
      activeAffiliateCode = '';
      if (!silent && affiliateMsg) {
        setNotice(affiliateMsg, WEB_COPY.landing.growth.affiliateInvalid, 'err');
      }
    }
  }

  function unmountCardForm() {
    if (activeCardForm && typeof activeCardForm.unmount === 'function') {
      try {
        activeCardForm.unmount();
      } catch {
        // Ignora errores al desmontar iframes previos
      }
    }
    activeCardForm = null;
  }

  function closePanel() {
    unmountCardForm();
    selectedPlan = null;
    panelEl?.classList.add('hidden');
    document.querySelectorAll('.plan-card').forEach((card) => card.classList.remove('selected'));
  }

  function updateMethodTabs() {
    const isYape = activeMethod === 'yape';
    payTabYape?.classList.toggle('active', isYape);
    payTabYape?.setAttribute('aria-selected', isYape ? 'true' : 'false');
    payTabCard?.classList.toggle('active', !isYape);
    payTabCard?.setAttribute('aria-selected', !isYape ? 'true' : 'false');
    yapeForm?.classList.toggle('hidden', !isYape);
    cardFormEl?.classList.toggle('hidden', isYape);
  }

  function showBillingNotice(message = '', tone = '') {
    setNotice(msgEl, message, tone);
    if (message) {
      msgEl?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  async function ensureMpInstance() {
    if (mpInstance) return mpInstance;
    const MP = await loadMercadoPagoSdk();
    mpInstance = new MP(publicKey, { locale: 'es-PE' });
    return mpInstance;
  }

  async function mountCardFormForPlan(plan) {
    unmountCardForm();
    if (!plan || activeMethod !== 'card' || !publicKey) return;

    let mp;
    try {
      mp = await ensureMpInstance();
    } catch {
      showBillingNotice(WEB_COPY.billing.sdkLoadError, 'err');
      return;
    }
    const userEmail = getAccountData()?.user?.email || '';
    const emailInput = document.getElementById('mpCardholderEmail');
    if (emailInput && !emailInput.value && userEmail) {
      emailInput.value = userEmail;
    }

    const fieldStyle = {
      color: getCssToken('--text', '#1A1917'),
      placeholderColor: getCssToken('--muted', '#6B6860'),
      fontSize: '13.5px'
    };

    try {
      activeCardForm = mp.cardForm({
        amount: String(Number(plan.pricePen)),
        iframe: true,
        form: {
          id: 'cardCheckoutForm',
          cardNumber: { id: 'mpCardNumber', placeholder: '0000 0000 0000 0000', style: fieldStyle },
          expirationDate: { id: 'mpExpirationDate', placeholder: 'MM/AA', style: fieldStyle },
          securityCode: { id: 'mpSecurityCode', placeholder: 'CVV', style: fieldStyle },
          cardholderName: { id: 'mpCardholderName' },
          issuer: { id: 'mpIssuer' },
          installments: { id: 'mpInstallments' },
          identificationType: { id: 'mpIdentificationType' },
          identificationNumber: { id: 'mpIdentificationNumber' },
          cardholderEmail: { id: 'mpCardholderEmail' }
        },
        callbacks: {
          onFormMounted: (error) => {
            if (error) {
              showBillingNotice(WEB_COPY.billing.sdkLoadError, 'err');
            }
          },
          onError: () => {
            showBillingNotice(WEB_COPY.billing.cardTokenError, 'err');
          },
          onSubmit: (event) => {
            event.preventDefault();
            if (!selectedPlan || !activeCardForm) return;
            withButtonBusy(cardSubmitBtn, async () => {
              showBillingNotice('');
              let data;
              try {
                data = activeCardForm.getCardFormData();
              } catch {
                showBillingNotice(WEB_COPY.billing.cardTokenError, 'err');
                return;
              }
              const paymentMethodId = data?.paymentMethodId || data?.payment_method_id;
              const issuerId = data?.issuerId || data?.issuer_id;
              if (!data?.token || !paymentMethodId) {
                showBillingNotice(WEB_COPY.billing.cardTokenError, 'err');
                return;
              }
              await submitDirectPayment({
                planId: selectedPlan.id,
                token: data.token,
                paymentMethodId,
                issuerId,
                installments: Number(data.installments || 1),
                payerEmail: data.cardholderEmail,
                identificationType: data.identificationType,
                identificationNumber: data.identificationNumber,
                ...(activeAffiliateCode ? { affiliateCode: activeAffiliateCode } : {})
              });
            });
          }
        }
      });
    } catch {
      showBillingNotice(WEB_COPY.billing.sdkLoadError, 'err');
    }
  }

  async function submitDirectPayment(payload) {
    try {
      const out = await apiFetch(ENDPOINTS.billingCheckout, {
        method: 'POST',
        body: JSON.stringify(payload)
      });

      trackEvent('checkout_clicked', { plan_id: payload.planId, method: payload.paymentMethodId });

      if (out.approved) {
        trackEvent('purchase', {
          plan_id: payload.planId,
          value: Number(selectedPlan?.pricePen || 0),
          currency: 'PEN'
        });
        closePanel();
        showBillingNotice(out.message || WEB_COPY.billing.paymentApproved, 'ok');
        window.postMessage({ type: MSG_TYPES.profileUpdated }, window.location.origin);
        await onPaymentSuccess?.();
        return;
      }

      showBillingNotice(out.message || WEB_COPY.billing.paymentPending, 'ok');
      closePanel();
    } catch (err) {
      showBillingNotice(err.message || WEB_COPY.common.unexpectedError, 'err');
    }
  }

  function configure({ mpPublicKey = '', directCheckoutEnabled = false } = {}) {
    publicKey = String(mpPublicKey || '').trim();
    directEnabled = Boolean(directCheckoutEnabled && publicKey);
  }

  async function openForPlan(plan, triggerBtn = null) {
    if (!plan) return;
    setNotice(msgEl, '');
    trackEvent('checkout_opened', {
      plan_id: plan.id,
      price_pen: Number(plan.pricePen || 0),
      mode: directEnabled ? 'direct' : 'redirect'
    });

    if (!directEnabled) {
      await withButtonBusy(triggerBtn, async () => {
        try {
          const out = await apiFetch(ENDPOINTS.billingCheckout, {
            method: 'POST',
            body: JSON.stringify({
              planId: plan.id,
              method: 'mercadopago',
              ...(activeAffiliateCode ? { affiliateCode: activeAffiliateCode } : {})
            })
          });
          trackEvent('checkout_clicked', { plan_id: plan.id });
          setNotice(msgEl, out.message || WEB_COPY.billing.paymentPending, 'ok');
        } catch (err) {
          setNotice(msgEl, err.message || WEB_COPY.common.unexpectedError, 'err');
        }
      });
      return;
    }

    selectedPlan = plan;
    document.querySelectorAll('.plan-card').forEach((card) => {
      card.classList.toggle('selected', card.dataset.planCard === plan.id);
    });

    if (titleEl) titleEl.textContent = WEB_COPY.billing.planSummary(plan.name, plan.pricePen);
    if (yapeSubmitBtn) yapeSubmitBtn.textContent = WEB_COPY.billing.payLabel;
    if (cardSubmitBtn) cardSubmitBtn.textContent = WEB_COPY.billing.payLabel;

    panelEl?.classList.remove('hidden');
    updateMethodTabs();
    if (!affiliateManuallyEdited && !activeAffiliateCode) {
      const storedRef = getStoredRefCode();
      if (storedRef) {
        validateAffiliateCode(storedRef, { silent: true });
      }
    }
    panelEl?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

    if (activeMethod === 'card') {
      await mountCardFormForPlan(plan);
    }
  }

  closeBtn?.addEventListener('click', closePanel);

  affiliateInput?.addEventListener('input', () => {
    affiliateManuallyEdited = true;
    const val = affiliateInput.value.trim().toUpperCase();
    if (!val) {
      activeAffiliateCode = '';
      if (affiliateMsg) setNotice(affiliateMsg, '');
    }
  });

  affiliateApplyBtn?.addEventListener('click', () => {
    affiliateManuallyEdited = true;
    validateAffiliateCode(affiliateInput?.value || '', { silent: false });
  });

  payTabYape?.addEventListener('click', () => {
    activeMethod = 'yape';
    unmountCardForm();
    updateMethodTabs();
  });

  payTabCard?.addEventListener('click', async () => {
    activeMethod = 'card';
    updateMethodTabs();
    if (selectedPlan && directEnabled) {
      await mountCardFormForPlan(selectedPlan);
    }
  });

  yapeForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!selectedPlan || !directEnabled) return;

    const phoneNumber = document.getElementById('yapePhoneInput')?.value.replace(/\D+/g, '') || '';
    const otp = document.getElementById('yapeOtpInput')?.value.replace(/\D+/g, '') || '';
    const dni = document.getElementById('yapeDniInput')?.value.replace(/\D+/g, '') || '';

    if (phoneNumber.length !== 9) {
      showBillingNotice(WEB_COPY.billing.yapeInvalidPhone, 'err');
      return;
    }
    if (otp.length !== 6) {
      showBillingNotice(WEB_COPY.billing.yapeInvalidOtp, 'err');
      return;
    }
    if (dni && dni.length !== 8) {
      showBillingNotice(WEB_COPY.billing.yapeInvalidDni, 'err');
      return;
    }

    withButtonBusy(yapeSubmitBtn, async () => {
      showBillingNotice('');
      let tokenRes;
      try {
        const mp = await ensureMpInstance();
        const yape = mp.yape({ phoneNumber, otp });
        tokenRes = await yape.create();
      } catch {
        showBillingNotice(WEB_COPY.billing.yapeTokenError, 'err');
        return;
      }

      if (!tokenRes?.id) {
        showBillingNotice(WEB_COPY.billing.yapeTokenError, 'err');
        return;
      }

      await submitDirectPayment({
        planId: selectedPlan.id,
        token: tokenRes.id,
        paymentMethodId: 'yape',
        installments: 1,
        payerEmail: getAccountData()?.user?.email || '',
        ...(dni ? { identificationType: 'DNI', identificationNumber: dni } : {}),
        ...(activeAffiliateCode ? { affiliateCode: activeAffiliateCode } : {})
      });
    });
  });

  return { configure, openForPlan, closePanel };
}
