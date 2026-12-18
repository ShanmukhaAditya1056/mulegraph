// Sidebar navigation, top bar and deep links for a signed-in analyst (one browser for the file).
import assert from 'node:assert/strict';
import { tc } from '../utils/tc.mjs';
import { useBrowser } from '../utils/browser.mjs';
import { AppPage, ROUTES } from '../pages/AppPages.mjs';
import { freshUser } from '../fixtures/index.mjs';

const base = { feature: 'WEB-NAV', module: 'Navigation', priority: 'P2', roles: ['analyst'], fixtureRef: 'automation/selenium/fixtures/index.mjs#freshUser' };

describe('navigation', function () {
  const b = useBrowser({ user: () => freshUser('nav') });

  for (const [name, r] of Object.entries(ROUTES)) {
    if (name === 'admin') continue; // Admin only: opened in 95-roles.spec.mjs
    tc({
      ...base, id: `WEB-NAV-${name.toUpperCase()}-001`, title: `The sidebar item opens ${r.path}`,
      priority: ['dashboard', 'cases'].includes(name) ? 'P1' : 'P2', tags: ['dashboard', 'cases'].includes(name) ? ['smoke'] : ['regression'],
      steps: ['Open /dashboard', `Click the sidebar item for ${r.path}`],
      expected: `URL ${r.path} and the page's main element [data-testid="${r.ready}"] is shown`,
    }, async (ctx) => {
      const p = new AppPage(b.driver);
      if (name === 'dashboard') await p.go('settings'); // start elsewhere so the click is a real navigation
      else await p.go('dashboard');
      await p.nav(name);
      ctx.actual = `on ${await p.path()} with ${r.ready} visible`;
    });
  }

  tc({
    ...base, id: 'WEB-NAV-TOPBAR-USER-001', title: 'The top bar shows the signed-in analyst', tags: ['regression'],
    steps: ['Open /dashboard'], expected: 'Display name, role and email of the signed-in account',
  }, async (ctx) => {
    const p = new AppPage(b.driver);
    await p.go('dashboard');
    assert.equal(await p.text('topbar-user-email'), `Investigator · ${b.user.email}`);
    assert.equal(await p.text('topbar-user-name'), b.user.displayName);
    ctx.actual = `${await p.text('topbar-user-name')} <${await p.text('topbar-user-email')}>`;
  });

  tc({
    ...base, id: 'WEB-NAV-ROOT-REDIRECT-001', title: 'Opening / signed in lands on the dashboard', tags: ['regression'],
    steps: ['Open /'], expected: 'URL /dashboard',
  }, async (ctx) => {
    const p = new AppPage(b.driver);
    await p.open('/');
    await p.waitForPath('/dashboard');
    await p.visible(ROUTES.dashboard.ready);
    ctx.actual = 'redirected to /dashboard';
  });

  tc({
    ...base, id: 'WEB-NAV-DEEPLINK-001', title: 'A deep link to /cases loads that page directly', tags: ['regression'],
    steps: ['Open /cases in the address bar'], expected: 'The cases table renders without passing through the dashboard',
  }, async (ctx) => {
    const p = new AppPage(b.driver);
    await p.open('/cases');
    await p.visible('cases-table');
    assert.equal(await p.path(), '/cases');
    ctx.actual = 'cases table shown at /cases';
  });

  tc({
    ...base, id: 'WEB-NAV-BACK-001', title: 'The browser Back button returns to the previous page', tags: ['regression'],
    steps: ['Open /dashboard', 'Click Cases', 'Press Back'], expected: 'URL /dashboard again',
  }, async (ctx) => {
    const p = new AppPage(b.driver);
    await p.go('dashboard');
    await p.nav('cases');
    await b.driver.navigate().back();
    await p.waitForPath('/dashboard');
    ctx.actual = 'back on /dashboard';
  });

  tc({
    ...base, id: 'WEB-NAV-UNKNOWN-ROUTE-001', title: 'An unknown address shows a not-found page or redirects', priority: 'P3',
    tags: ['regression', 'known-defect'], steps: ['Open /no-such-page'],
    expected: 'A not-found message or a redirect to a known page; never an empty screen',
    defect: { where: 'web/src/App.tsx', summary: 'No catch-all route: unknown paths render an empty page with no navigation' },
  }, async (ctx) => {
    const p = new AppPage(b.driver);
    await p.open('/no-such-page');
    await b.driver.wait(async () => (await p.js(() => document.readyState)) === 'complete', 10_000);
    await b.driver.wait(async () => (await p.path()) !== '/no-such-page' || (await p.js(() => document.body.innerText.trim().length)) > 0, 5_000).catch(() => {});
    const text = await p.js(() => document.body.innerText.trim());
    const at = await p.path();
    ctx.actual = `path ${at}; visible text length ${text.length}`;
    assert.ok(at !== '/no-such-page' || text.length > 0, 'the page is empty');
  });
});
