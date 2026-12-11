// Bottom navigation, the "Open a case" button and system back.
import assert from 'node:assert/strict';
import { useApp } from '../utils/session.mjs';
import { cases } from '../utils/case.mjs';
import { freshUser } from '../fixtures/index.mjs';
import { APP_ID } from '../config/index.mjs';

const c = cases({ feature: 'AND-NAV', module: 'Navigation', preconditions: 'Signed in as a verified analyst' });

const TABS = [
  { name: 'home', label: 'Home', ready: 'dashboard_hero_amount' },
  { name: 'check_upi', label: 'Check UPI', ready: 'check_upi_query' },
  { name: 'mule_rings', label: 'Mule rings', ready: 'graph_search' },
  { name: 'alerts', label: 'Alerts', ready: 'alerts_filter_all' },
];

describe('Android navigation', function () {
  const s = useApp({ user: () => freshUser('nav') });

  c('AND-NAV-TABS-001', 'The bottom bar has the four tabs, labelled', {
    priority: 'P1', tags: ['smoke', 'critical'], steps: ['Sign in', 'Read the bottom bar'],
    expected: 'Tabs Home, Check UPI, Mule rings, Alerts in that order',
  }, async (ctx) => {
    const labels = [];
    for (const t of TABS) labels.push((await s.app.desc(`nav_${t.name}`)).split('\n')[0]);
    ctx.actual = labels.join(', ');
    assert.deepEqual(labels, TABS.map((t) => t.label));
  });

  c('AND-NAV-HOME-DEFAULT-001', 'Home is the selected tab after sign-in', {
    priority: 'P1', tags: ['smoke'], steps: ['Sign in', 'Read which tab is selected'], expected: 'Home selected, the others not',
  }, async (ctx) => {
    const sel = [];
    for (const t of TABS) sel.push((await s.app.attr(`nav_${t.name}`, 'selected')) === 'true');
    ctx.actual = TABS.map((t, i) => `${t.name}=${sel[i]}`).join(', ');
    assert.deepEqual(sel, [true, false, false, false]);
  });

  for (const [i, t] of TABS.entries()) {
    c(`AND-NAV-TAB-${String(i + 1).padStart(3, '0')}`, `Tapping "${t.label}" shows its screen and selects the tab`, {
      priority: 'P1', tags: i === 0 ? ['regression'] : ['smoke', 'critical'],
      steps: [i === 0 ? 'Open another tab, then tap Home' : `Tap ${t.label}`], expected: `${t.ready} is shown; nav_${t.name} selected`,
    }, async (ctx) => {
      if (i === 0) await s.app.tab('alerts');
      await s.app.tab(t.name);
      await s.app.wait(t.ready);
      const selected = await s.app.attr(`nav_${t.name}`, 'selected');
      ctx.actual = `${t.ready} shown; selected=${selected}`;
      assert.equal(selected, 'true');
    });
  }

  c('AND-NAV-FAB-HOME-001', 'The "Open a case" button is shown on Home', {
    priority: 'P1', tags: ['smoke'], steps: ['Tap Home'], expected: 'fab_open_case shown, labelled "Open a case"',
  }, async (ctx) => {
    await s.app.tab('home');
    ctx.actual = await s.app.desc('fab_open_case');
    assert.match(ctx.actual, /Open a case/);
  });

  for (const [i, t] of TABS.slice(1).entries()) {
    c(`AND-NAV-FAB-HIDDEN-${String(i + 1).padStart(3, '0')}`, `The "Open a case" button is hidden on ${t.label}`, {
      priority: 'P3', steps: [`Tap ${t.label}`], expected: 'fab_open_case not shown',
    }, async (ctx) => {
      await s.app.tab(t.name);
      await s.app.wait(t.ready);
      const shown = await s.app.exists('fab_open_case');
      ctx.actual = `fab shown=${shown}`;
      assert.equal(shown, false);
    });
  }

  c('AND-NAV-FAB-OPEN-001', '"Open a case" opens the new-case form and back returns to Home', {
    priority: 'P1', tags: ['regression', 'critical'], steps: ['Tap Home', 'Tap Open a case', 'Press back'],
    expected: 'report_title "Open a case"; after back, Home is shown',
  }, async (ctx) => {
    await s.app.tab('home');
    await s.app.tap('fab_open_case');
    const title = await s.app.desc('report_title');
    await s.app.hideKeyboard();
    await s.app.tap('report_back');
    await s.app.scrollTo('dashboard_hero_amount'); // Home keeps its scroll position
    ctx.actual = `form "${title}", back to home`;
    assert.equal(title, 'Open a case');
  });

  c('AND-NAV-SYSTEM-BACK-001', 'System back closes a pushed screen and keeps the tab', {
    steps: ['Tap Mule rings', 'Open the first account', 'Press system back'], expected: 'Mule rings is shown again with its tab selected',
  }, async (ctx) => {
    await s.app.tab('mule_rings');
    await s.app.wait('graph_row_MULE01');
    await s.app.tap('graph_row_MULE01');
    await s.app.waitDesc('account_investigation_title', 'MULE01');
    await s.app.back();
    await s.app.wait('graph_search');
    ctx.actual = `selected=${await s.app.attr('nav_mule_rings', 'selected')}`;
    assert.equal(ctx.actual, 'selected=true');
  });

  c('AND-NAV-BACK-ROOT-001', 'System back on a tab leaves the app running in the background, still signed in', {
    priority: 'P3', steps: ['Tap Home', 'Press system back', 'Reopen the app'],
    expected: 'App goes to the background (state 3); reopening shows Home without signing in again',
  }, async (ctx) => {
    await s.app.tab('home');
    await s.app.back();
    const state = await s.driver.execute('mobile: queryAppState', { appId: APP_ID });
    await s.driver.execute('mobile: activateApp', { appId: APP_ID });
    await s.app.wait('nav_home', 30_000);
    ctx.actual = `app state after back=${state}; home shown after reopen`;
    assert.ok(state === 3 || state === 2, `app state ${state}`);
  });
});
