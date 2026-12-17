// Sign-in / sign-up page (/login) and the email verification page (/verify-email).
import { BasePage } from './BasePage.mjs';

export class LoginPage extends BasePage {
  async open() { await super.open('/login'); await this.visible('login-heading'); }
  async fill(email, password) {
    await this.type('login-email', email);
    await this.type('login-password', password);
  }
  async signIn(email, password) {
    await this.fill(email, password);
    await this.click('login-submit');
  }
  async toSignUp() {
    await this.click('login-mode-toggle');
    await this.waitText('login-heading', 'Create Account');
  }
  async signUp({ firstName, lastName, email, password, confirm }) {
    await this.toSignUp();
    if (firstName !== undefined) await this.type('login-first-name', firstName);
    if (lastName !== undefined) await this.type('login-last-name', lastName);
    await this.fill(email, password);
    await this.type('login-confirm-password', confirm ?? password);
    await this.click('login-submit');
  }
  async error() { return this.text('login-error'); }
  async message() { return this.text('login-message'); }
}

export class VerifyEmailPage extends BasePage {
  async address() { return this.text('verify-email-address'); }
  async message() { return this.text('verify-email-message'); }
}

/** Signs `user` in through the UI and waits for the page their account lands on (`ready`: an element that proves it). */
export async function signInUI(driver, user, { ready = 'topbar-user-email' } = {}) {
  const page = new LoginPage(driver);
  await page.open();
  await page.signIn(user.email, user.password);
  await page.waitForPath(user.verified === false ? '/verify-email' : '/dashboard');
  if (user.verified !== false) await page.visible(ready);
}
