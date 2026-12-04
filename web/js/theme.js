import { MSG_TYPES, STORAGE_KEYS, THEMES } from './config.js';

export function applyTheme(theme) {
  const valid = THEMES.includes(theme) ? theme : 'system';
  document.documentElement.setAttribute('data-theme', valid);
  document.querySelectorAll('[data-theme-switcher] [data-theme-val]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.themeVal === valid);
  });
}

export function initThemeSwitcher() {
  const saved = localStorage.getItem(STORAGE_KEYS.theme) || 'system';
  applyTheme(saved);

  document.querySelectorAll('[data-theme-switcher] [data-theme-val]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.themeVal;
      localStorage.setItem(STORAGE_KEYS.theme, next);
      applyTheme(next);
      window.postMessage({ type: MSG_TYPES.themeSync, theme: next }, window.location.origin);
    });
  });

  const pairs = [
    ['accountMenuBtn', 'accountPopover'],
    ['authThemeBtn', 'authThemePopover']
  ]
    .map(([btnId, popId]) => ({
      btn: document.getElementById(btnId),
      pop: document.getElementById(popId)
    }))
    .filter((p) => p.btn && p.pop);

  if (pairs.length) {
    pairs.forEach(({ btn, pop }) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        pop.classList.toggle('hidden');
      });
      pop.addEventListener('click', (e) => e.stopPropagation());
    });

    document.addEventListener('click', () => {
      pairs.forEach(({ pop }) => pop.classList.add('hidden'));
    });
  }

  window.addEventListener('message', (event) => {
    if (event.source === window && event.data?.type === MSG_TYPES.themeApplied) {
      const incoming = event.data.theme || 'system';
      localStorage.setItem(STORAGE_KEYS.theme, incoming);
      applyTheme(incoming);
    }
  });

  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEYS.theme) {
      applyTheme(event.newValue || 'system');
    }
  });
}
