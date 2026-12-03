import { ROUTES } from './js/config.js';
import { clearToken } from './js/api.js';
import { initThemeSwitcher } from './js/theme.js';
import { initSidebarCollapse, initTabs } from './js/sidebar.js';
import { initAuthPage } from './js/pages/auth.js';
import { initAccountPage } from './js/pages/account.js';
import { initAdminPage } from './js/pages/admin.js';

initThemeSwitcher();
initSidebarCollapse();
initTabs();

const logoutBtn = document.getElementById('logoutBtn');
if (logoutBtn) {
  logoutBtn.addEventListener('click', () => {
    clearToken({ notifyExtension: true });
    window.location.href = ROUTES.home;
  });
}

if (document.getElementById('loginForm')) {
  initAuthPage();
} else if (document.querySelector('[data-page="account"]')) {
  initAccountPage();
} else if (document.querySelector('[data-page="admin"]')) {
  initAdminPage();
}
