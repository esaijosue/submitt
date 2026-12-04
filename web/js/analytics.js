import { ENDPOINTS } from './config.js?v=4';

const GA_MEASUREMENT_ID_RE = /^G-[A-Z0-9]{6,20}$/;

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
