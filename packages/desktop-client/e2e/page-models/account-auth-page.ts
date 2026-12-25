import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

/** The Log in and Sign up screens of a Big Money account server. */
export class AccountAuthPage {
  readonly page: Page;
  readonly email: Locator;
  readonly password: Locator;
  readonly confirmPassword: Locator;
  readonly invite: Locator;
  readonly alert: Locator;
  readonly signUpHeading: Locator;
  readonly logInHeading: Locator;

  constructor(page: Page) {
    this.page = page;
    this.email = page.getByLabel('Email');
    this.password = page.getByLabel('Password', { exact: true });
    this.confirmPassword = page.getByLabel('Confirm password');
    this.invite = page.getByLabel('Invite code');
    this.alert = page.getByRole('alert');
    this.signUpHeading = page.getByRole('heading', {
      name: 'Create your account',
    });
    this.logInHeading = page.getByRole('heading', { name: 'Log in' });
  }

  /** Fills Sign up, reaching it from Log in by its link when needed. */
  async signUp(email: string, password: string, invite?: string) {
    await this.signUpHeading.or(this.logInHeading).waitFor();
    if (await this.logInHeading.isVisible()) {
      await this.page.getByRole('link', { name: 'Create an account' }).click();
      await this.signUpHeading.waitFor();
    }
    if (invite !== undefined) {
      await this.invite.fill(invite);
    } else if (await this.invite.isVisible()) {
      await this.invite.fill('');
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

  /** As the owner: opens Invite someone and returns a new code and link. */
  async createInvite(): Promise<{ code: string; link: string }> {
    await this.page
      .getByRole('button', { name: /^Server (online|offline)$/ })
      .click();
    await this.page.getByRole('button', { name: 'Invite someone' }).click();
    await this.page.getByRole('heading', { name: 'Invite someone' }).waitFor();
    await this.page.getByRole('button', { name: 'Create invite code' }).click();
    const codeText = this.page.getByLabel('Invite code', { exact: true });
    await codeText.waitFor();
    const code = (await codeText.textContent())?.trim();
    const link = (
      await this.page.getByLabel('Invite link').textContent()
    )?.trim();
    if (!code || !link) throw new Error('No invite shown');
    await this.page.getByRole('button', { name: 'Done' }).click();
    return { code, link };
  }

  /** From an open budget: closes it and shows the budget list. */
  async switchFile() {
    const budgetList = this.page.getByText('Files', { exact: true });
    const budgetName = this.page.getByTestId('budget-name');
    // Right after a budget opens, a re-render can close the menu before the
    // click lands; open it again until the list shows. Once the budget has
    // closed there is no menu to open, only the list to wait for.
    await expect(async () => {
      if (await budgetList.isVisible()) return;
      if (await budgetName.isVisible()) {
        await budgetName.click({ button: 'right', timeout: 2_000 });
        await this.page
          .getByRole('menu')
          .getByRole('button', { name: 'Switch file' })
          .click({ timeout: 2_000 });
      }
      await budgetList.waitFor({ timeout: 5_000 });
    }).toPass({ timeout: 30_000 });
  }

  async logOut() {
    await this.page
      .getByRole('button', { name: /^Server (online|offline)$/ })
      .click();
    await this.page.getByRole('button', { name: 'Log out' }).click();
    await this.logInHeading.waitFor();
  }
}
