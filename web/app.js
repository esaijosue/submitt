import { ROUTES } from './js/config.js';
import { clearToken } from './js/api.js';
import { initThemeSwitcher } from './js/theme.js';
import { initSidebarCollapse, initTabs } from './js/sidebar.js';
import { initAuthPage } from './js/pages/auth.js';
import { initAccountPage } from './js/pages/account.js';
import { initAdminPage } from './js/pages/admin.js';
import { initLandingPage } from './js/pages/landing.js?v=3';
import { initContactPage } from './js/pages/contact.js?v=3';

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

const mobileToggle = document.getElementById('mobileNavBtn');
const navDrawer = document.getElementById('landingNavLinks');
if (mobileToggle && navDrawer) {
  mobileToggle.addEventListener('click', () => {
    const isOpen = navDrawer.classList.toggle('open');
    mobileToggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  });
  navDrawer.addEventListener('click', (e) => {
    if (e.target.closest('a')) {
      navDrawer.classList.remove('open');
      mobileToggle.setAttribute('aria-expanded', 'false');
    }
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
