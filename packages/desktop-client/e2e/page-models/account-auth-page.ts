import type { Locator, Page } from '@playwright/test';

/** The Log in and Sign up screens of a Big Money account server. */
export class AccountAuthPage {
  readonly page: Page;
  readonly email: Locator;
  readonly password: Locator;
  readonly confirmPassword: Locator;
  readonly alert: Locator;
  readonly signUpHeading: Locator;
  readonly logInHeading: Locator;

  constructor(page: Page) {
    this.page = page;
    this.email = page.getByLabel('Email');
    this.password = page.getByLabel('Password', { exact: true });
    this.confirmPassword = page.getByLabel('Confirm password');
    this.alert = page.getByRole('alert');
    this.signUpHeading = page.getByRole('heading', {
      name: 'Create your account',
    });
    this.logInHeading = page.getByRole('heading', { name: 'Log in' });
  }

  /** Fills Sign up, reaching it from Log in by its link when needed. */
  async signUp(email: string, password: string) {
    await this.signUpHeading.or(this.logInHeading).waitFor();
    if (await this.logInHeading.isVisible()) {
      await this.page.getByRole('link', { name: 'Create an account' }).click();
      await this.signUpHeading.waitFor();
    }
    await this.email.fill(email);
    await this.password.fill(password);
    await this.confirmPassword.fill(password);
    await this.page.getByRole('button', { name: 'Create account' }).click();
  }

  async logIn(email: string, password: string) {
    await this.logInHeading.waitFor();
    await this.email.fill(email);
    await this.password.fill(password);
    await this.page.getByRole('button', { name: 'Log in' }).click();
  }

  async logOut() {
    await this.page
      .getByRole('button', { name: /^Server (online|offline)$/ })
      .click();
    await this.page.getByRole('button', { name: 'Log out' }).click();
    await this.logInHeading.waitFor();
  }
}
