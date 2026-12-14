import { ENDPOINTS, EXTENSION_STORE_URL, STORAGE_KEYS } from './config.js';

const GA_MEASUREMENT_ID_RE = /^G-[A-Z0-9]{6,20}$/;
const REF_CODE_RE = /^[A-Z0-9_-]{3,32}$/i;

export function captureRefFromUrl() {
  if (typeof window === 'undefined') return '';
  try {
    const params = new URLSearchParams(window.location.search);
    const rawRef = String(params.get('ref') || params.get('codigo') || '').trim().toUpperCase();
    if (REF_CODE_RE.test(rawRef)) {
      localStorage.setItem(STORAGE_KEYS.refCode, rawRef);
      return rawRef;
    }
    return String(localStorage.getItem(STORAGE_KEYS.refCode) || '').trim().toUpperCase();
  } catch {
    return '';
  }
}

export function getStoredRefCode() {
  try {
    const raw = String(localStorage.getItem(STORAGE_KEYS.refCode) || '').trim().toUpperCase();
    return REF_CODE_RE.test(raw) ? raw : '';
  } catch {
    return '';
  }
}

export function bindGlobalCtaTracking(pageKind = 'web') {
  if (typeof document === 'undefined') return;
  document.addEventListener('click', (event) => {
    const target = event.target?.closest?.('a, button');
    if (!target) return;
    const href = String(target.getAttribute?.('href') || '');
    if (href.includes('chromewebstore.google.com') || href === EXTENSION_STORE_URL) {
      trackEvent('cws_install_clicked', {
        page: pageKind || 'web',
        location: target.dataset?.trackCta || 'link'
      });
      return;
    }
    const trackKey = target.dataset?.trackCta;
    if (trackKey) {
      trackEvent('cta_clicked', {
        cta_name: trackKey,
        page: pageKind || 'web'
      });
    }
  });
}

let activeMeasurementId = '';
let initStarted = false;
const pendingEvents = [];

function ensureGtagQueue() {
  window.dataLayer = window.dataLayer || [];
  if (typeof window.gtag !== 'function') {
    window.gtag = function gtag() {
      window.dataLayer.push(arguments);
    };
  }
}

export function trackEvent(eventName, params = {}) {
  if (!eventName || typeof window === 'undefined') return;
  if (!activeMeasurementId) {
    pendingEvents.push([eventName, params]);
    return;
  }
  ensureGtagQueue();
  window.gtag('event', eventName, params);
}

export function initAnalytics() {
  if (initStarted || typeof window === 'undefined') return;
  initStarted = true;

  fetch(ENDPOINTS.providers)
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      const id = String(data?.gaMeasurementId || '').trim();
      if (!GA_MEASUREMENT_ID_RE.test(id)) {
        pendingEvents.length = 0;
        return;
      }
      activeMeasurementId = id;
      ensureGtagQueue();

      if (!document.querySelector('script[data-submitt-ga="1"]')) {
        const script = document.createElement('script');
        script.async = true;
        script.dataset.submittGa = '1';
        script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
        document.head.appendChild(script);
      }

      window.gtag('js', new Date());
      window.gtag('config', id);
      while (pendingEvents.length) {
        const [evName, evParams] = pendingEvents.shift();
        window.gtag('event', evName, evParams);
      }
    })
    .catch(() => {
      pendingEvents.length = 0;
    });
}
