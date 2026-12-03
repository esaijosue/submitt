import { STORAGE_KEYS } from './config.js';
import { WEB_COPY } from './copy.es.js';

export function initSidebarCollapse() {
  const shell = document.body.classList.contains('shell') ? document.body : null;
  const btn = document.getElementById('sidebarToggleBtn');
  if (!shell || !btn) return;

  const apply = (collapsed) => {
    shell.classList.toggle('sidebar-collapsed', collapsed);
    btn.title = collapsed ? WEB_COPY.sidebar.expand : WEB_COPY.sidebar.collapse;
  };

  apply(localStorage.getItem(STORAGE_KEYS.sidebarCollapsed) === '1');
  btn.addEventListener('click', () => {
    const next = !shell.classList.contains('sidebar-collapsed');
    localStorage.setItem(STORAGE_KEYS.sidebarCollapsed, next ? '1' : '0');
    apply(next);
  });
}

export function initTabs() {
  const navButtons = document.querySelectorAll('.nav-item[data-tab]');
  if (!navButtons.length) return;

  const activateTab = (target) => {
    navButtons.forEach((b) => b.classList.toggle('active', b.dataset.tab === target));
    document.querySelectorAll('main > section[id^="tab-"]').forEach((sec) => {
      sec.classList.toggle('hidden', sec.id !== `tab-${target}`);
    });
  };

  navButtons.forEach((btn) => {
    btn.addEventListener('click', () => activateTab(btn.dataset.tab));
  });

  const initialTab = new URLSearchParams(window.location.search).get('tab');
  if (initialTab && document.getElementById(`tab-${initialTab}`)) {
    activateTab(initialTab);
  }
}
