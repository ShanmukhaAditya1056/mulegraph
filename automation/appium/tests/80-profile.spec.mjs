import assert from 'node:assert/strict';
import { cases } from '../utils/case.mjs';
import { freshUser, lookupUser, oobCodes } from '../fixtures/index.mjs';
import { useApp } from '../utils/session.mjs';
import { cfg } from '../config/index.mjs';

const c = cases({ feature: 'AND-PROFILE', module: 'Profile', preconditions: 'Signed in with a verified email' });

describe('Android profile', function () {
  const s = useApp({ user: () => freshUser('profile') });

  beforeEach(async function () {
    await s.app.home();
    await s.app.tap('dashboard_profile');
    await s.app.wait('profile_title');
  });

  c('AND-PROFILE-HEADER-001', 'The signed-in name, role and verification status appear in the profile', {
    tags: ['smoke'], expected: 'The account name, Investigator and Email verified appear',
  }, async (ctx) => {
    const values = [];
    for (const id of ['profile_title', 'profile_pill_role', 'profile_pill_verified']) values.push(await s.app.desc(id));
    ctx.actual = values.join(', ');
    assert.deepEqual(values, [s.user.displayName, 'Investigator', 'Email verified']);
  });

  for (const row of [
    { id: 'role', expected: 'Investigator' },
    { id: 'signs_in_with', expected: 'Email and password' },
    { id: 'user_id', expected: () => s.user.uid.slice(0, 8) },
    { id: 'server', expected: () => `http://10.0.2.2:${5100 + cfg.slot * 10}/api` },
  ]) {
    const label = row.id.replaceAll('_', ' ');
    c(`AND-PROFILE-FIELD-${row.id.replaceAll('_', '-').toUpperCase()}-001`, `Profile shows the correct ${label}`, {
      steps: ['Open Profile', `Read the ${label} row`], expected: `The ${label} matches the signed-in QA session`,
    }, async (ctx) => {
      ctx.actual = (await s.app.scrollTo(`profile_${row.id}`)).label;
      assert.equal(ctx.actual, typeof row.expected === 'function' ? row.expected() : row.expected);
    });
  }

  c('AND-PROFILE-NAME-CANCEL-001', 'Cancelling a name change preserves the saved name', {
    steps: ['Open Name', 'Enter a different name', 'Tap Cancel'], expected: 'Firebase retains the original name',
  }, async (ctx) => {
    const before = (await lookupUser(s.user)).displayName;
    await s.app.tap('profile_name');
    await s.app.type('profile_name_field', 'Discarded Name');
    await s.app.hideKeyboard();
    await s.app.tap('profile_name_cancel');
    await s.app.gone('profile_name_field');
    ctx.actual = (await lookupUser(s.user)).displayName;
    assert.equal(ctx.actual, before);
  });

  c('AND-PROFILE-NAME-SAVE-001', 'Saving a name updates the profile and Firebase', {
    priority: 'P1', steps: ['Open Name', 'Enter a name with surrounding spaces', 'Tap Save'],
    expected: 'The profile and Firebase both show the trimmed name',
  }, async (ctx) => {
    const name = 'Updated QA Investigator';
    await s.app.tap('profile_name');
    await s.app.type('profile_name_field', `  ${name}  `);
    await s.app.hideKeyboard();
    await s.app.tap('profile_name_save');
    await s.app.gone('profile_name_field');
    await s.app.scrollTo('profile_name_value');
    ctx.actual = await s.app.waitDesc('profile_name_value', name);
    assert.equal(ctx.actual, name);
    assert.equal((await lookupUser(s.user)).displayName, name);
  });

  c('AND-PROFILE-RESET-001', 'Profile can request a password reset for the signed-in address', {
    steps: ['Open Profile', 'Tap Reset password'], expected: 'The Auth emulator issues a new PASSWORD_RESET request',
  }, async (ctx) => {
    const resetCount = async () => (await oobCodes(s.user.email)).filter((code) => code.requestType === 'PASSWORD_RESET').length;
    const before = await resetCount();
    await s.app.tap('profile_reset_password');
    await s.driver.waitUntil(async () => (await resetCount()) > before);
    ctx.actual = 'The emulator issued a new PASSWORD_RESET request';
  });

  c('AND-PROFILE-SIGN-OUT-CANCEL-001', 'Cancelling sign-out keeps the profile open', {
    steps: ['Tap Sign out', 'Tap Cancel'], expected: 'The profile remains open for the signed-in user',
  }, async (ctx) => {
    await s.app.tap('profile_sign_out');
    await s.app.tap('profile_sign_out_cancel');
    await s.app.gone('profile_sign_out_confirm');
    ctx.actual = (await s.app.scrollTo('profile_name_value')).label;
    assert.equal(ctx.actual, (await lookupUser(s.user)).displayName);
  });

  c('AND-PROFILE-SIGN-OUT-001', 'Confirming sign-out clears the session across relaunch', {
    priority: 'P1', tags: ['smoke', 'critical'], steps: ['Tap Sign out', 'Confirm', 'Relaunch'],
    expected: 'The login form opens, and relaunch remains signed out',
  }, async (ctx) => {
    try {
      await s.app.tap('profile_sign_out');
      await s.app.tap('profile_sign_out_confirm');
      await s.app.wait('login_email');
      await s.app.relaunch();
      ctx.actual = await s.app.loaded(['onboarding_sign_in', 'login_email', 'nav_home'], cfg.timeouts.launch);
      assert.notEqual(ctx.actual, 'nav_home');
    } finally {
      await s.app.signIn(s.user);
    }
  });
});
