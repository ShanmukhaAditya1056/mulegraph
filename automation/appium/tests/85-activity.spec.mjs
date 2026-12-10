import assert from 'node:assert/strict';
import { cases } from '../utils/case.mjs';
import { api, freshUser } from '../fixtures/index.mjs';
import { useApp } from '../utils/session.mjs';

const c = cases({ feature: 'AND-ACTIVITY', module: 'Profile', preconditions: 'Signed in with server-recorded activity' });

describe('Android activity history', function () {
  const s = useApp({ user: () => freshUser('activity') });

  async function openHistory() {
    await s.app.home();
    await s.app.tap('dashboard_profile');
    await s.app.wait('profile_title');
    await s.app.tap('profile_see_all_activity');
    await s.app.wait('activity_row_0');
  }

  c('AND-ACTIVITY-HISTORY-001', 'Opening an account appears at the top of activity history', {
    tags: ['smoke'], steps: ['Open MULE01 through Check UPI', 'Open Profile and See all activity'],
    expected: 'The activity title is Your activity and the latest entry is Viewed account MULE01',
  }, async (ctx) => {
    await s.app.openAccount('MULE01');
    await openHistory();
    assert.equal(await s.app.desc('activity_title'), 'Your activity');
    ctx.actual = await s.app.desc('activity_row_0');
    assert.match(ctx.actual, /Viewed account MULE01/);
  });

  c('AND-ACTIVITY-OPEN-ACCOUNT-001', 'A viewed-account entry opens that investigation', {
    priority: 'P1', steps: ['Open MULE01', 'Open activity history', 'Tap its latest viewed-account entry'],
    expected: 'The investigation title is MULE01 and Back returns to activity history',
  }, async (ctx) => {
    await s.app.openAccount('MULE01');
    await openHistory();
    assert.match(await s.app.desc('activity_row_0'), /Viewed account MULE01/);
    await s.app.tap('activity_row_0');
    ctx.actual = await s.app.desc('account_investigation_title');
    assert.equal(ctx.actual, 'MULE01');
    await s.app.back();
    await s.app.wait('activity_title');
  });

  c('AND-ACTIVITY-OLDER-001', 'Show older appends the next page of server history', {
    steps: ['Record 31 account views through the QA API', 'Open activity history', 'Tap Show older'],
    expected: 'A 31st row appears and the first row is preserved',
  }, async (ctx) => {
    for (let i = 0; i < 31; i++) await api(s.user, 'GET', '/api/accounts/MULE01');
    await openHistory();
    const first = (await s.app.desc('activity_row_0')).split('\n')[0];
    await s.app.tap('activity_show_older');
    const older = await s.app.scrollTo('activity_row_30', 10_000);
    assert.match(older.label, /Viewed account MULE01/);
    const firstAgain = (await s.app.scrollTo('activity_row_0')).label.split('\n')[0];
    assert.equal(firstAgain, first);
    ctx.actual = 'A 31st row appeared and the first row was preserved';
  });
});
