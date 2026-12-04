import { WEB_COPY } from '../copy.es.js?v=4';
import { setNotice } from '../dom.js';

const SUPPORT_EMAIL = 'hola@submittcv.com';

export function initContactPage() {
  const form = document.getElementById('contactForm');
  const statusEl = document.getElementById('contactStatus');
  if (!form || !statusEl) return;

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const email = String(document.getElementById('contactEmail')?.value || '').trim();
    const subject = String(document.getElementById('contactSubject')?.value || '').trim();
    const body = String(document.getElementById('contactMessage')?.value || '').trim();

    if (!email || !subject || !body) {
      setNotice(statusEl, WEB_COPY.landing.contact.missingFields, 'err');
      return;
    }

    const fullSubject = WEB_COPY.landing.contact.mailSubject(subject);
    const fullBody = WEB_COPY.landing.contact.mailBody(email, body);
    window.location.href = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(fullSubject)}&body=${encodeURIComponent(fullBody)}`;
    setNotice(statusEl, WEB_COPY.landing.contact.sentFallback(SUPPORT_EMAIL), 'ok');
  });
}
