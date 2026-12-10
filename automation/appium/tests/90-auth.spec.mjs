import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cases } from '../utils/case.mjs';
import { api, freshUser, lookupUser, markVerified, oobCodes, PASSWORD } from '../fixtures/index.mjs';
import { useApp } from '../utils/session.mjs';

const login = cases({ feature: 'AND-AUTH-SIGNIN', module: 'Auth', roles: ['guest'] });
const register = cases({ feature: 'AND-AUTH-REGISTER', module: 'Auth', roles: ['guest'] });
const reset = cases({ feature: 'AND-AUTH-RESET', module: 'Auth', roles: ['guest'] });
const verify = cases({ feature: 'AND-AUTH-VERIFY', module: 'Auth', roles: ['unverified'] });
const google = cases({ feature: 'AND-AUTH-GOOGLE', module: 'Auth', roles: ['guest'] });

describe('Android email sign-in and recovery', function () {
  const s = useApp();

  beforeEach(async function () {
    await s.app.fresh();
    await s.app.tap('onboarding_sign_in');
    await s.app.wait('login_email');
  });

  for (const data of [
    { id: 'EMPTY-EMAIL', email: '', password: PASSWORD, error: 'Enter your email.' },
    { id: 'BAD-EMAIL', email: 'invalid', password: PASSWORD, error: 'Enter a valid email address.' },
    { id: 'EMPTY-PASSWORD', email: 'analyst@qa.mulegraph.test', password: '', error: 'Enter your password.' },
  ]) {
    login(`AND-AUTH-LOGIN-${data.id}-001`, `Sign-in shows "${data.error}"`, {
      steps: ['Enter the invalid credentials', 'Tap Sign in'], expected: data.error,
    }, async (ctx) => {
      await s.app.fillLogin(data.email, data.password);
      await s.app.tap('login_sign_in');
      ctx.actual = await s.app.textShown(data.error);
      assert.equal(ctx.actual, data.error);
    });
  }

  login('AND-AUTH-LOGIN-VERIFIED-001', 'A verified account signs in and stays signed in after relaunch', {
    tags: ['smoke', 'critical'], priority: 'P1', steps: ['Sign in with verified credentials', 'Relaunch the app'],
    expected: 'Home opens after sign-in and after relaunch',
  }, async (ctx) => {
    const user = await freshUser('signin');
    await s.app.fillLogin(user.email, user.password);
    await s.app.tap('login_sign_in');
    await s.app.wait('nav_home');
    await s.app.relaunch();
    await s.app.wait('nav_home');
    ctx.actual = 'Home opened after sign-in and after relaunch';
  });

  login('AND-AUTH-LOGIN-WRONG-PASSWORD-001', 'A wrong password leaves the user at sign-in', {
    steps: ['Enter the email and an incorrect password', 'Tap Sign in'],
    expected: 'The sign-in form displays a credential error',
  }, async (ctx) => {
    const user = await freshUser('wrongpassword');
    await s.app.fillLogin(user.email, 'incorrect-password');
    await s.app.tap('login_sign_in');
    ctx.actual = await s.app.desc('login_error');
    assert.match(ctx.actual, /email and password don't match/);
  });

  reset('AND-AUTH-RESET-SEND-001', 'Forgot password carries over the email and requests a reset link', {
    priority: 'P1', steps: ['Enter a known email', 'Tap Forgot password?', 'Send reset link', 'Return to sign-in'],
    expected: 'The email is prefilled, the emulator issues a reset request, and the link back opens sign-in',
  }, async (ctx) => {
    const user = await freshUser('reset');
    await s.app.type('login_email', user.email);
    await s.app.hideKeyboard();
    await s.app.tap('login_forgot_password');
    assert.equal(await s.app.attr('forgot_password_email', 'text'), user.email);
    await s.app.tap('forgot_password_send');
    assert.equal(await s.app.desc('forgot_password_success_title'), 'Check your email');
    assert.ok((await oobCodes(user.email)).some((code) => code.requestType === 'PASSWORD_RESET'));
    await s.app.tap('forgot_password_back_to_sign_in');
    await s.app.wait('login_email');
    ctx.actual = 'Reset request issued and sign-in reopened';
  });

  google('AND-AUTH-GOOGLE-SIGN-IN-001', 'Google sign-in opens Home after provider authentication', {
    steps: ['Tap Google sign-in', 'Authenticate with a Google test account'],
    expected: 'Home opens for the authenticated user',
    blocked: 'The Firebase Auth emulator setup has no Google OAuth Custom Tab test account or provider flow.',
  }, async () => {});
});

describe('Android registration', function () {
  const s = useApp();

  beforeEach(async function () {
    await s.app.fresh();
    await s.app.tap('onboarding_create_account');
    await s.app.wait('create_account_name');
  });

  async function submit(name, email, password) {
    await s.app.type('create_account_name', name);
    await s.app.type('create_account_email', email);
    await s.app.type('create_account_password', password);
    await s.app.hideKeyboard();
    await s.app.tap('create_account_submit');
  }

  for (const data of [
    { id: 'EMPTY-NAME', name: '', password: PASSWORD, error: 'Enter your name.' },
    { id: 'SHORT-PASSWORD', name: 'QA Analyst', password: 'short', error: 'Use at least 6 characters.' },
  ]) {
    register(`AND-AUTH-REGISTER-${data.id}-001`, `Registration shows "${data.error}"`, {
      steps: ['Enter invalid registration details', 'Submit'], expected: data.error,
    }, async (ctx) => {
      await submit(data.name, 'register@qa.mulegraph.test', data.password);
      ctx.actual = await s.app.textShown(data.error);
      assert.equal(ctx.actual, data.error);
    });
  }

  register('AND-AUTH-REGISTER-NEW-001', 'Creating an account sends verification and shows the verification screen', {
    priority: 'P1', steps: ['Create an account with a new email and a valid password'],
    expected: 'Verification is required, the emulator saved the name, and a verification request exists',
  }, async (ctx) => {
    const user = { email: `and.register.${randomUUID()}@qa.mulegraph.test`, password: PASSWORD };
    await submit('QA New Analyst', user.email, user.password);
    await s.app.wait('verify_email_verified');
    const record = await lookupUser(user);
    assert.equal(record.displayName, 'QA New Analyst');
    assert.equal(record.emailVerified, false);
    assert.ok((await oobCodes(user.email)).some((code) => code.requestType === 'VERIFY_EMAIL'));
    ctx.actual = 'Verification required and link issued for the new account';
  });

  register('AND-AUTH-REGISTER-DUPLICATE-001', 'Registration rejects an email that already has an account', {
    steps: ['Enter an existing account email', 'Submit'], expected: 'The duplicate email error asks the user to sign in',
  }, async (ctx) => {
    const user = await freshUser('duplicate');
    await submit('QA Duplicate', user.email, user.password);
    ctx.actual = await s.app.desc('create_account_error');
    assert.match(ctx.actual, /already exists/);
  });
});

describe('Android email verification', function () {
  const s = useApp();
  let user;

  beforeEach(async function () {
    user = await freshUser('verify', { verified: false });
    await s.app.signIn(user, { expect: 'verify_email_verified' });
  });

  verify('AND-AUTH-VERIFY-GATE-001', 'An unverified account stays at verification after checking too early', {
    priority: 'P1', tags: ['smoke', 'critical'], steps: ['Sign in without verifying', 'Tap the verification check'],
    expected: 'The verification screen identifies the email and shows the unverified error',
  }, async (ctx) => {
    const message = await s.app.desc('verify_email_message');
    assert.ok(message.includes(user.email));
    await s.app.tap('verify_email_verified');
    ctx.actual = await s.app.desc('verify_email_error');
    assert.match(ctx.actual, /isn't verified yet/);
  });

  verify('AND-AUTH-VERIFY-RESEND-001', 'An unverified account can request another verification email', {
    steps: ['Tap Resend verification'], expected: 'The emulator issues a verification request and the app confirms it',
  }, async (ctx) => {
    await s.app.tap('verify_email_resend');
    ctx.actual = await s.app.desc('verify_email_note');
    assert.match(ctx.actual, /sent a new link/);
    assert.ok((await oobCodes(user.email)).some((code) => code.requestType === 'VERIFY_EMAIL'));
  });

  verify('AND-AUTH-VERIFY-COMPLETE-001', 'Checking after verification opens Home', {
    priority: 'P1', steps: ['Mark the QA email verified in the emulator', 'Tap the verification check'],
    expected: 'The app refreshes verification and shows Home',
  }, async (ctx) => {
    await markVerified(user.uid);
    await api(user, 'GET', '/api/me/summary');
    await s.app.tap('verify_email_verified');
    await s.app.wait('nav_home');
    ctx.actual = 'Home opened after verification';
  });
});
