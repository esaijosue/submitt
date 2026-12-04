import { MSG_TYPES, STORAGE_KEYS, THEMES } from '../shared/constants.js';

export function applyThemeUI(theme) {
  const valid = THEMES.includes(theme) ? theme : 'system';
  document.documentElement.setAttribute('data-theme', valid);
  document.querySelectorAll('[data-theme-switcher] .theme-opt').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.themeVal === valid);
  });
}

export async function initSidepanelTheme() {
  const stored = await chrome.storage.local.get([STORAGE_KEYS.theme]);
  applyThemeUI(stored[STORAGE_KEYS.theme] || 'system');

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'local' && changes[STORAGE_KEYS.theme]) {
      applyThemeUI(changes[STORAGE_KEYS.theme].newValue || 'system');
    }
  });

  document.querySelectorAll('[data-theme-switcher] .theme-opt').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const next = btn.dataset.themeVal;
      applyThemeUI(next);
      await chrome.storage.local.set({ [STORAGE_KEYS.theme]: next });
      chrome.runtime.sendMessage({ type: MSG_TYPES.notifyWebThemeUpdated, theme: next }).catch(() => {});
    });
  });
}
