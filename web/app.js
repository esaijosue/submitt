import { ROUTES } from './js/config.js';
import { clearToken } from './js/api.js';
import { initThemeSwitcher } from './js/theme.js';
import { initSidebarCollapse, initTabs } from './js/sidebar.js';
import { initAuthPage } from './js/pages/auth.js';
import { initAccountPage } from './js/pages/account.js';
import { initAdminPage } from './js/pages/admin.js';
import { initLandingPage } from './js/pages/landing.js?v=2';
import { initContactPage } from './js/pages/contact.js';

initThemeSwitcher();
initSidebarCollapse();
initTabs();

const logoutBtn = document.getElementById('logoutBtn');
if (logoutBtn) {
  logoutBtn.addEventListener('click', () => {
    clearToken({ notifyExtension: true });
    window.location.href = ROUTES.login;
  });
}

const pageKind = document.body?.dataset?.page || '';
if (pageKind === 'landing') {
  initLandingPage();
} else if (pageKind === 'contact') {
  initContactPage();
} else if (document.getElementById('loginForm')) {
  initAuthPage();
} else if (pageKind === 'account') {
  initAccountPage();
} else if (pageKind === 'admin') {
  initAdminPage();
}
