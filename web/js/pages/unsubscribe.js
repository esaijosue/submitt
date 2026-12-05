import { ENDPOINTS } from '../config.js';
import { WEB_COPY } from '../copy.es.js';
import { apiFetch } from '../api.js';
import { setNotice, withButtonBusy } from '../dom.js';

export function initUnsubscribePage() {
  const titleEl = document.getElementById('unsubTitle');
  const descEl = document.getElementById('unsubDesc');
  const msgEl = document.getElementById('unsubMsg');
  const btn = document.getElementById('unsubActionBtn');
  if (!titleEl || !descEl || !btn) return;

  const token = new URLSearchParams(window.location.search).get('token') || '';
  if (!token) {
    descEl.textContent = WEB_COPY.unsubscribe.invalidToken;
    return;
  }

  let currentSubscribed = true;

  const renderState = (email, subscribed) => {
    currentSubscribed = subscribed;
    titleEl.textContent = subscribed
      ? WEB_COPY.unsubscribe.subscribedTitle
      : WEB_COPY.unsubscribe.unsubscribedTitle;
    descEl.textContent = subscribed
      ? WEB_COPY.unsubscribe.subscribedDesc(email)
      : WEB_COPY.unsubscribe.unsubscribedDesc(email);
    btn.textContent = subscribed
      ? WEB_COPY.unsubscribe.unsubBtn
      : WEB_COPY.unsubscribe.resubBtn;
    btn.classList.remove('hidden');
  };

  descEl.textContent = WEB_COPY.unsubscribe.loading;
  apiFetch(`${ENDPOINTS.marketingUnsubscribe}?token=${encodeURIComponent(token)}`)
    .then((data) => {
      renderState(data.email, Boolean(data.subscribed));
    })
    .catch(() => {
      descEl.textContent = WEB_COPY.unsubscribe.invalidToken;
    });

  btn.addEventListener('click', () => {
    withButtonBusy(btn, async () => {
      setNotice(msgEl, '');
      try {
        const action = currentSubscribed ? 'unsubscribe' : 'resubscribe';
        const data = await apiFetch(ENDPOINTS.marketingUnsubscribe, {
          method: 'POST',
          body: JSON.stringify({ token, action })
        });
        renderState(data.email, Boolean(data.subscribed));
        setNotice(msgEl, WEB_COPY.unsubscribe.confirmDone, 'ok');
      } catch (err) {
        setNotice(msgEl, err.message || WEB_COPY.common.unexpectedError, 'err');
      }
    });
  });
}
