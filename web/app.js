import { ROUTES } from './js/config.js?v=4';
import { clearToken } from './js/api.js?v=4';
import { initAnalytics } from './js/analytics.js?v=4';
import { initThemeSwitcher } from './js/theme.js?v=4';
import { initSidebarCollapse, initTabs } from './js/sidebar.js?v=4';
import { initAuthPage } from './js/pages/auth.js?v=4';
import { initAccountPage } from './js/pages/account.js?v=4';
import { initAdminPage } from './js/pages/admin.js?v=4';
import { initLandingPage } from './js/pages/landing.js?v=4';
import { initContactPage } from './js/pages/contact.js?v=4';

initAnalytics();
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
