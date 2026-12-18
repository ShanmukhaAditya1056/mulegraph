// Authentication, route guards and email verification. A fresh browser per test, so no
// signed-in state carries over.
import assert from 'node:assert/strict';
import { tc } from '../utils/tc.mjs';
import { useBrowser } from '../utils/browser.mjs';
import { LoginPage, VerifyEmailPage, signInUI } from '../pages/LoginPage.mjs';
import { AppPage, ROUTES } from '../pages/AppPages.mjs';
import { freshUser, markVerified, PASSWORD } from '../fixtures/index.mjs';

const base = { feature: 'WEB-AUTH-SIGNIN', module: 'Auth', priority: 'P2', fixtureRef: 'automation/selenium/fixtures/index.mjs#freshUser' };

describe('authentication and route guards', function () {
  const b = useBrowser({ perTest: true });

  for (const [name, r] of Object.entries(ROUTES)) {
    tc({
      ...base, id: `WEB-AUTH-GUEST-REDIRECT-${name.toUpperCase()}-001`, feature: 'WEB-GUARDS',
      title: `A guest opening ${r.path} is sent to the sign-in page`, priority: name === 'dashboard' ? 'P1' : 'P2',
      tags: name === 'dashboard' ? ['smoke', 'critical', 'security'] : ['regression', 'security'], roles: ['guest'],
      steps: [`Open ${r.path} without signing in`], expected: 'URL becomes /login and the sign-in form is shown',
    }, async (ctx) => {
      const p = new AppPage(b.driver);
      await p.open(r.path);
      await p.waitForPath('/login');
      await p.visible('login-email');
      ctx.actual = `redirected to ${await p.path()}`;
    });
  }

  tc({
    ...base, id: 'WEB-AUTH-GUEST-REDIRECT-ROOT-001', feature: 'WEB-GUARDS', title: 'A guest opening / sees the public landing page',
    tags: ['regression', 'security'], roles: ['guest'], steps: ['Open /'], expected: 'URL stays /; landing heading and sign-in button are shown',
  }, async (ctx) => {
    const p = new AppPage(b.driver);
    await p.open('/');
    assert.equal(await p.text('landing-heading'), 'Follow the money to the mule.');
    await p.visible('landing-sign-in');
    assert.equal(await p.path(), '/');
    ctx.actual = 'landing page shown at /';
  });

  tc({
    ...base, id: 'WEB-AUTH-LANDING-SIGN-IN-001', feature: 'WEB-GUARDS', title: 'The landing page Sign in button opens the sign-in form',
    tags: ['regression'], roles: ['guest'], steps: ['Open /', 'Click Sign in'], expected: 'URL becomes /login; heading "Welcome Back"',
  }, async (ctx) => {
    const p = new AppPage(b.driver);
    await p.open('/');
    await p.click('landing-sign-in');
    await p.waitForPath('/login');
    assert.equal(await p.text('login-heading'), 'Welcome Back');
    ctx.actual = 'opened /login with "Welcome Back"';
  });

  tc({
    ...base, id: 'WEB-AUTH-LANDING-CREATE-001', feature: 'WEB-GUARDS', title: 'The landing page Create an account button opens the sign-up form',
    tags: ['regression'], roles: ['guest'], steps: ['Open /', 'Click Create an account'], expected: 'URL becomes /login; heading "Create Account"',
  }, async (ctx) => {
    const p = new AppPage(b.driver);
    await p.open('/');
    await p.click('landing-create-account');
    await p.waitForPath('/login');
    assert.equal(await p.text('login-heading'), 'Create Account');
    ctx.actual = 'opened /login with "Create Account"';
  });

  tc({
    ...base, id: 'WEB-AUTH-LOGIN-RENDER-001', title: 'The sign-in form shows its heading, fields and buttons', priority: 'P1',
    tags: ['smoke'], roles: ['guest'], steps: ['Open /login'],
    expected: 'Heading "Welcome Back"; email and password fields; Sign in, Forgot password and Create an Account controls',
  }, async (ctx) => {
    const p = new LoginPage(b.driver);
    await p.open();
    assert.equal(await p.text('login-heading'), 'Welcome Back');
    for (const id of ['login-email', 'login-password', 'login-submit', 'login-forgot-password', 'login-mode-toggle', 'login-google']) await p.visible(id);
    assert.equal(await p.attr('login-password', 'type'), 'password');
    assert.equal(await p.exists('login-first-name'), false);
    ctx.actual = 'heading and all controls present; password masked';
  });

  tc({
    ...base, id: 'WEB-AUTH-LOGIN-LABELS-001', feature: 'WEB-AUTH-SIGNIN', title: 'Sign-in fields have programmatic labels',
    tags: ['regression', 'a11y'], roles: ['guest'], steps: ['Open /login', 'Read each field id and the label pointing at it'],
    expected: 'Email and password inputs carry the ids the visible labels reference (label for=)',
  }, async (ctx) => {
    const p = new LoginPage(b.driver);
    await p.open();
    const labelled = await p.js(() => ['login-email', 'login-password'].map((id) => {
      const input = document.querySelector(`[data-testid="${id}"]`);
      const label = document.querySelector(`label[for="${input?.id}"]`);
      return `${id}:${input?.id}:${label?.textContent?.trim() ?? ''}`;
    }));
    assert.deepEqual(labelled, ['login-email:login-email:Email Address', 'login-password:login-password:Password']);
    ctx.actual = labelled.join(', ');
  });

  tc({
    ...base, id: 'WEB-AUTH-PASSWORD-TOGGLE-001', title: 'The eye button shows and hides the password', tags: ['regression', 'a11y'],
    roles: ['guest'], steps: ['Type a password', 'Click the eye button twice'],
    expected: 'type becomes text with aria-label "Hide password", then password with "Show password"',
  }, async (ctx) => {
    const p = new LoginPage(b.driver);
    await p.open();
    await p.type('login-password', 'secret-value');
    assert.equal(await p.attr('login-toggle-password', 'aria-label'), 'Show password');
    await p.click('login-toggle-password');
    assert.equal(await p.attr('login-password', 'type'), 'text');
    assert.equal(await p.attr('login-toggle-password', 'aria-label'), 'Hide password');
    await p.click('login-toggle-password');
    assert.equal(await p.attr('login-password', 'type'), 'password');
    ctx.actual = 'toggled text and back to password with matching labels';
  });

  tc({
    ...base, id: 'WEB-AUTH-MODE-TOGGLE-001', title: 'Switching to Create Account shows the sign-up fields and back', tags: ['regression'],
    roles: ['guest'], steps: ['Click Create an Account', 'Click Sign In'],
    expected: 'Heading "Create Account" with first/last name and confirm password, then "Welcome Back" without them',
  }, async (ctx) => {
    const p = new LoginPage(b.driver);
    await p.open();
    await p.toSignUp();
    for (const id of ['login-first-name', 'login-last-name', 'login-confirm-password']) await p.visible(id);
    await p.click('login-mode-toggle');
    await p.waitText('login-heading', 'Welcome Back');
    assert.equal(await p.exists('login-confirm-password'), false);
    ctx.actual = 'sign-up fields appear and disappear with the mode';
  });

  tc({
    ...base, id: 'WEB-AUTH-SIGNIN-EMPTY-001', title: 'Signing in with empty fields is stopped by the browser', tags: ['regression'],
    roles: ['guest'], steps: ['Click Sign In with both fields empty'], expected: 'Stays on /login; the email field reports valueMissing',
  }, async (ctx) => {
    const p = new LoginPage(b.driver);
    await p.open();
    await p.click('login-submit');
    assert.equal(await p.path(), '/login');
    const missing = await p.js(() => document.querySelector('[data-testid="login-email"]').validity.valueMissing);
    assert.equal(missing, true);
    assert.equal(await p.exists('login-error'), false);
    ctx.actual = 'native required validation blocked submission';
  });

  tc({
    ...base, id: 'WEB-AUTH-SIGNIN-WRONG-PASSWORD-001', title: 'A wrong password shows a generic error', priority: 'P1',
    tags: ['smoke', 'security'], roles: ['guest'], steps: ['Sign in with a real email and a wrong password'],
    expected: '"Email or password is wrong." and the user stays on /login',
  }, async (ctx) => {
    const u = await freshUser('wrongpw');
    const p = new LoginPage(b.driver);
    await p.open();
    await p.signIn(u.email, 'not-the-password');
    assert.equal(await p.error(), 'Email or password is wrong.');
    assert.equal(await p.path(), '/login');
    ctx.actual = await p.error();
  });

  tc({
    ...base, id: 'WEB-AUTH-SIGNIN-UNKNOWN-USER-001', title: 'An unknown email gets the same error as a wrong password',
    tags: ['regression', 'security'], roles: ['guest'], steps: ['Sign in with an email that has no account'],
    expected: '"Email or password is wrong." (no hint that the account does not exist)',
  }, async (ctx) => {
    const p = new LoginPage(b.driver);
    await p.open();
    await p.signIn('nobody.here@qa.mulegraph.test', PASSWORD);
    assert.equal(await p.error(), 'Email or password is wrong.');
    ctx.actual = await p.error();
  });

  tc({
    ...base, id: 'WEB-AUTH-SIGNIN-SUCCESS-001', title: 'A verified analyst signs in and reaches the dashboard', priority: 'P1',
    tags: ['smoke', 'critical'], roles: ['analyst'], steps: ['Sign in with a verified account'],
    expected: 'URL /dashboard; the top bar shows the account role, email and display name',
  }, async (ctx) => {
    const u = await freshUser('signin');
    await signInUI(b.driver, u);
    const p = new AppPage(b.driver);
    assert.equal(await p.text('topbar-user-email'), `Investigator · ${u.email}`);
    assert.equal(await p.text('topbar-user-name'), u.displayName);
    ctx.actual = `dashboard as ${u.displayName}`;
  });

  tc({
    ...base, id: 'WEB-AUTH-SESSION-PERSIST-001', feature: 'WEB-GUARDS', title: 'A signed-in session survives a page reload', tags: ['regression'],
    roles: ['analyst'], steps: ['Sign in', 'Reload /dashboard'], expected: 'Still on /dashboard after reload, not sent to /login',
  }, async (ctx) => {
    const u = await freshUser('persist');
    await signInUI(b.driver, u);
    await b.driver.navigate().refresh();
    const p = new AppPage(b.driver);
    await p.visible('topbar-user-email');
    assert.equal(await p.path(), '/dashboard');
    ctx.actual = 'session restored after reload';
  });

  tc({
    ...base, id: 'WEB-AUTH-GUEST-GUARD-001', feature: 'WEB-GUARDS', title: 'A signed-in analyst opening /login is sent to the dashboard', tags: ['regression'],
    roles: ['analyst'], steps: ['Sign in', 'Open /login'], expected: 'URL becomes /dashboard',
  }, async (ctx) => {
    const u = await freshUser('guestguard');
    await signInUI(b.driver, u);
    const p = new AppPage(b.driver);
    await p.open('/login');
    await p.waitForPath('/dashboard');
    ctx.actual = 'redirected to /dashboard';
  });

  tc({
    ...base, id: 'WEB-AUTH-LOGOUT-001', feature: 'WEB-GUARDS', title: 'Logging out returns to sign-in and protects pages again', priority: 'P1',
    tags: ['smoke', 'critical', 'security'], roles: ['analyst'], steps: ['Sign in', 'Click Logout', 'Open /cases'],
    expected: '/login after logout; /cases redirects to /login',
  }, async (ctx) => {
    const u = await freshUser('logout');
    await signInUI(b.driver, u);
    const p = new AppPage(b.driver);
    await p.logout();
    await p.open('/cases');
    await p.waitForPath('/login');
    ctx.actual = 'signed out; protected route redirected';
  });

  tc({
    ...base, id: 'WEB-AUTH-SIGNIN-UNVERIFIED-001', feature: 'WEB-AUTH-VERIFY', title: 'An unverified account is sent to email verification',
    priority: 'P1', tags: ['smoke', 'critical', 'security'], roles: ['unverified'], steps: ['Sign in with an unverified account'],
    expected: 'URL /verify-email showing the account email',
  }, async (ctx) => {
    const u = await freshUser('unverified', { verified: false });
    await signInUI(b.driver, u);
    const v = new VerifyEmailPage(b.driver);
    assert.equal(await v.address(), u.email);
    ctx.actual = `verify page for ${await v.address()}`;
  });

  tc({
    ...base, id: 'WEB-AUTH-UNVERIFIED-PROTECTED-001', feature: 'WEB-AUTH-VERIFY', title: 'An unverified account cannot open protected pages',
    tags: ['regression', 'security'], roles: ['unverified'], steps: ['Sign in unverified', 'Open /cases'], expected: 'Redirected to /verify-email',
  }, async (ctx) => {
    const u = await freshUser('unvprot', { verified: false });
    await signInUI(b.driver, u);
    const p = new AppPage(b.driver);
    await p.open('/cases');
    await p.waitForPath('/verify-email');
    ctx.actual = 'redirected to /verify-email';
  });

  tc({
    ...base, id: 'WEB-AUTH-VERIFY-CHECK-NOT-VERIFIED-001', feature: 'WEB-AUTH-VERIFY', title: 'Checking before verifying says the email is not verified',
    tags: ['regression'], roles: ['unverified'], steps: ['Sign in unverified', 'Click "I have verified"'],
    expected: '"Email is not verified yet. Please check your inbox or spam folder." and still on /verify-email',
  }, async (ctx) => {
    const u = await freshUser('vcheck', { verified: false });
    await signInUI(b.driver, u);
    const v = new VerifyEmailPage(b.driver);
    await v.click('verify-email-check');
    assert.equal(await v.message(), 'Email is not verified yet. Please check your inbox or spam folder.');
    assert.equal(await v.path(), '/verify-email');
    ctx.actual = await v.message();
  });

  tc({
    ...base, id: 'WEB-AUTH-VERIFY-CHECK-AFTER-VERIFY-001', feature: 'WEB-AUTH-VERIFY', title: 'After verifying, the check lets the analyst in',
    priority: 'P1', tags: ['regression', 'critical', 'known-defect'], roles: ['unverified'], steps: ['Sign in unverified', 'Verify the email (emulator)', 'Click "I have verified"'],
    expected: 'URL becomes /dashboard',
    defect: { where: 'web/src/contexts/AuthContext.tsx', summary: 'isVerified is computed only when AuthProvider renders; after user.reload() the route guard still sees the old value and sends the analyst back to /verify-email until a full page reload' },
  }, async (ctx) => {
    const u = await freshUser('vafter', { verified: false });
    await signInUI(b.driver, u);
    await markVerified(u.uid);
    const v = new VerifyEmailPage(b.driver);
    await v.click('verify-email-check');
    await v.waitForPath('/dashboard');
    await v.visible('topbar-user-email');
    ctx.actual = 'reached /dashboard';
  });

  tc({
    ...base, id: 'WEB-AUTH-VERIFY-RELOAD-001', feature: 'WEB-AUTH-VERIFY', title: 'After verifying, reloading the page lets the analyst in',
    tags: ['regression'], roles: ['unverified'], steps: ['Sign in unverified', 'Verify the email (emulator)', 'Reload /verify-email', 'Click "I have verified"'],
    expected: 'URL becomes /dashboard',
  }, async (ctx) => {
    const u = await freshUser('vreload', { verified: false });
    await signInUI(b.driver, u);
    await markVerified(u.uid);
    await b.driver.navigate().refresh();
    const v = new VerifyEmailPage(b.driver);
    await v.click('verify-email-check');
    await v.waitForPath('/dashboard');
    await v.visible('topbar-user-email');
    ctx.actual = 'reached /dashboard after a reload';
  });

  tc({
    ...base, id: 'WEB-AUTH-VERIFY-RESEND-001', feature: 'WEB-AUTH-VERIFY', title: 'Resending the verification email confirms it was sent',
    tags: ['regression'], roles: ['unverified'], steps: ['Sign in unverified', 'Click Resend'], expected: '"Verification email sent!"',
  }, async (ctx) => {
    const u = await freshUser('vresend', { verified: false });
    await signInUI(b.driver, u);
    const v = new VerifyEmailPage(b.driver);
    await v.click('verify-email-resend');
    assert.equal(await v.message(), 'Verification email sent!');
    ctx.actual = await v.message();
  });

  tc({
    ...base, id: 'WEB-AUTH-VERIFY-SIGNOUT-001', feature: 'WEB-AUTH-VERIFY', title: 'Signing out from the verification page returns to sign-in',
    tags: ['regression'], roles: ['unverified'], steps: ['Sign in unverified', 'Click Sign out'], expected: 'URL /login',
  }, async (ctx) => {
    const u = await freshUser('vsignout', { verified: false });
    await signInUI(b.driver, u);
    const v = new VerifyEmailPage(b.driver);
    await v.click('verify-email-sign-out');
    await v.waitForPath('/login');
    ctx.actual = 'on /login';
  });

  tc({
    ...base, id: 'WEB-AUTH-SIGNUP-SUCCESS-001', feature: 'WEB-AUTH-REGISTER', title: 'Creating an account leads to email verification', priority: 'P1',
    tags: ['smoke', 'critical'], roles: ['guest'], steps: ['Fill first/last name, email, matching passwords', 'Submit'],
    expected: 'URL /verify-email showing the new email',
  }, async (ctx) => {
    const email = `web.signup.${Date.now()}@qa.mulegraph.test`;
    const p = new LoginPage(b.driver);
    await p.open();
    await p.signUp({ firstName: 'Qa', lastName: 'Signup', email, password: PASSWORD });
    await p.waitForPath('/verify-email');
    assert.equal(await new VerifyEmailPage(b.driver).address(), email);
    ctx.actual = `account created, verify page for ${email}`;
  });

  tc({
    ...base, id: 'WEB-AUTH-SIGNUP-MISMATCH-001', feature: 'WEB-AUTH-REGISTER', title: 'Different passwords are rejected', tags: ['regression'],
    roles: ['guest'], steps: ['Sign up with a confirm password that differs'], expected: '"Passwords do not match." and no account created',
  }, async (ctx) => {
    const p = new LoginPage(b.driver);
    await p.open();
    await p.signUp({ firstName: 'Qa', lastName: 'Mismatch', email: `web.mismatch.${Date.now()}@qa.mulegraph.test`, password: PASSWORD, confirm: `${PASSWORD}-x` });
    assert.equal(await p.error(), 'Passwords do not match.');
    assert.equal(await p.path(), '/login');
    ctx.actual = await p.error();
  });

  tc({
    ...base, id: 'WEB-AUTH-SIGNUP-WEAK-001', feature: 'WEB-AUTH-REGISTER', title: 'A password under 6 characters is rejected', tags: ['regression', 'security'],
    roles: ['guest'], steps: ['Sign up with password "12345"'], expected: '"Password should be at least 6 characters."',
  }, async (ctx) => {
    const p = new LoginPage(b.driver);
    await p.open();
    await p.signUp({ firstName: 'Qa', lastName: 'Weak', email: `web.weak.${Date.now()}@qa.mulegraph.test`, password: '12345' });
    assert.equal(await p.error(), 'Password should be at least 6 characters.');
    ctx.actual = await p.error();
  });

  tc({
    ...base, id: 'WEB-AUTH-SIGNUP-DUPLICATE-001', feature: 'WEB-AUTH-REGISTER', title: 'Signing up with a registered email is refused', tags: ['regression'],
    roles: ['guest'], steps: ['Sign up with an email that already has an account'], expected: '"This email is already registered. Please sign in."',
  }, async (ctx) => {
    const u = await freshUser('dupe');
    const p = new LoginPage(b.driver);
    await p.open();
    await p.signUp({ firstName: 'Qa', lastName: 'Dupe', email: u.email, password: PASSWORD });
    assert.equal(await p.error(), 'This email is already registered. Please sign in.');
    ctx.actual = await p.error();
  });

  tc({
    ...base, id: 'WEB-AUTH-FORGOT-EMPTY-001', feature: 'WEB-AUTH-RESET', title: 'Forgot password without an email asks for one', tags: ['regression'],
    roles: ['guest'], steps: ['Click Forgot password with an empty email'], expected: '"Please enter your email address first to reset password."',
  }, async (ctx) => {
    const p = new LoginPage(b.driver);
    await p.open();
    await p.click('login-forgot-password');
    assert.equal(await p.error(), 'Please enter your email address first to reset password.');
    ctx.actual = await p.error();
  });

  tc({
    ...base, id: 'WEB-AUTH-FORGOT-SENT-001', feature: 'WEB-AUTH-RESET', title: 'Forgot password with an email confirms the reset email', tags: ['regression'],
    roles: ['guest'], steps: ['Type a registered email', 'Click Forgot password'], expected: '"Password reset email sent! Check your inbox."',
  }, async (ctx) => {
    const u = await freshUser('forgot');
    const p = new LoginPage(b.driver);
    await p.open();
    await p.type('login-email', u.email);
    await p.click('login-forgot-password');
    assert.equal(await p.message(), 'Password reset email sent! Check your inbox.');
    ctx.actual = await p.message();
  });

  tc({
    ...base, id: 'WEB-AUTH-GOOGLE-001', feature: 'WEB-AUTH-GOOGLE', title: 'Google sign-in completes and reaches the dashboard',
    tags: ['regression'], roles: ['guest'], steps: ['Click Continue with Google', 'Pick an account in the provider popup'], expected: 'URL /dashboard',
    blocked: 'Automation blocker: Google sign-in opens a provider popup (signInWithPopup); the QA environment has no Google provider to complete it.',
  }, async () => {});
});
