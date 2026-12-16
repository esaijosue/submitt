import { ROUTES } from './js/config.js';
import { WEB_COPY } from './js/copy.es.js';
import { clearAuthLoopState, clearSessionAndNotifyExtension, getToken } from './js/api.js';
import { bindGlobalCtaTracking, captureAttributionFromUrl, captureRefFromUrl, initAnalytics } from './js/analytics.js';
import { initThemeSwitcher } from './js/theme.js';
import { initSidebarCollapse, initTabs } from './js/sidebar.js';
import { initAuthPage } from './js/pages/auth.js';
import { initAccountPage } from './js/pages/account.js';
import { initAdminPage } from './js/pages/admin.js';
import { initLandingPage } from './js/pages/landing.js';
import { initContactPage } from './js/pages/contact.js';
import { initUnsubscribePage } from './js/pages/unsubscribe.js';
import { initBlogPage } from './js/pages/blog.js';
import { initAlliancesPage } from './js/pages/alianzas.js';
import { initEvaluateCvPage } from './js/pages/evaluate-cv.js';

captureRefFromUrl();
captureAttributionFromUrl();
initAnalytics();
bindGlobalCtaTracking(document.body?.dataset?.page || 'web');
initThemeSwitcher();
initSidebarCollapse();
initTabs();

if (getToken()) {
  const navAuth = document.getElementById('navAuthLink');
  const loggedCta = document.querySelector('.l-header-actions a[data-logged-cta]');
  if (navAuth && loggedCta) {
    navAuth.classList.add('hidden');
  } else if (navAuth) {
    navAuth.textContent = WEB_COPY.landing.navAccount;
    navAuth.href = ROUTES.account;
  }
  const mobileAuth = document.getElementById('navMobileAuthLink');
  if (mobileAuth) {
    mobileAuth.textContent = WEB_COPY.landing.navAccount;
    mobileAuth.href = ROUTES.account;
  }
}

const logoutBtn = document.getElementById('logoutBtn');
if (logoutBtn) {
  logoutBtn.addEventListener('click', async () => {
    clearAuthLoopState();
    await clearSessionAndNotifyExtension({ waitForExtensionMs: 120, postSendWaitMs: 160 });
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
} else if (pageKind === 'unsubscribe') {
  initUnsubscribePage();
} else if (pageKind === 'blog' || pageKind === 'blog-article') {
  initBlogPage();
} else if (pageKind === 'alliances') {
  initAlliancesPage();
} else if (pageKind === 'evaluate-cv') {
  initEvaluateCvPage();
}
