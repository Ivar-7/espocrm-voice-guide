import { chromium, type Browser, type BrowserContext, type CDPSession, type Page } from 'playwright';
import type {
  ContactDraftState,
  EspoScreenState,
  WorkflowStepState
} from '../../shared/protocol.js';
import { config } from '../config.js';
import { ESPO_SELECTORS } from './selectors.js';

export interface ContactFieldUpdates {
  salutation?: 'Mr.' | 'Ms.' | 'Mrs.' | 'Dr.' | '';
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  phoneType?: 'Mobile' | 'Office' | 'Home' | 'Fax' | 'Other';
  accountName?: string;
  title?: string;
  description?: string;
  street?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
}

export interface ActionResult {
  ok: boolean;
  summary: string;
  warnings?: string[];
  screen: EspoScreenState;
}

export type FrameHandler = (base64Jpeg: string, width: number, height: number) => void;

export class EspoCrmController {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private cdp: CDPSession | null = null;
  private screencasting = false;
  private closed = false;
  private onFrame: FrameHandler;

  constructor(onFrame: FrameHandler) {
    this.onFrame = onFrame;
  }

  async launch(): Promise<EspoScreenState> {
    if (this.closed) throw new Error('Controller already closed');

    this.browser = await chromium.launch({
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--font-render-hinting=none'
      ]
    });

    this.context = await this.browser.newContext({
      viewport: {
        width: config.VIEWPORT_WIDTH,
        height: config.VIEWPORT_HEIGHT
      },
      deviceScaleFactor: 1
    });

    this.page = await this.context.newPage();
    this.cdp = await this.context.newCDPSession(this.page);

    await this.startScreencast();

    await this.page.goto(config.ESPOCRM_URL, {
      waitUntil: 'domcontentloaded',
      timeout: 30_000
    });

    await this.ensureLoggedIn();
    await this.injectVisualGuideHelper();
    return this.getScreenState();
  }

  private async startScreencast(): Promise<void> {
    if (!this.cdp || this.screencasting) return;
    this.screencasting = true;

    this.cdp.on('Page.screencastFrame', async (event) => {
      if (this.closed || !this.cdp) return;
      try {
        this.onFrame(
          event.data,
          event.metadata.deviceWidth || config.VIEWPORT_WIDTH,
          event.metadata.deviceHeight || config.VIEWPORT_HEIGHT
        );
        await this.cdp.send('Page.screencastFrameAck', {
          sessionId: event.sessionId
        });
      } catch {
        // Ignore ack errors during teardown
      }
    });

    await this.cdp.send('Page.startScreencast', {
      format: 'jpeg',
      quality: 74,
      maxWidth: config.VIEWPORT_WIDTH,
      maxHeight: config.VIEWPORT_HEIGHT,
      everyNthFrame: 1
    });
  }

  private async ensureLoggedIn(): Promise<void> {
    const page = this.requirePage();
    await page.waitForTimeout(800);

    const loginBtn = page.locator(ESPO_SELECTORS.login.submitButton).first();
    const contactsNav = page.locator(ESPO_SELECTORS.nav.contactsLink).first();

    // Wait for either the login button or the main nav to appear
    await Promise.race([
      loginBtn.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => undefined),
      contactsNav.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => undefined)
    ]);

    if (await loginBtn.isVisible().catch(() => false)) {
      await loginBtn.click();
      await contactsNav.waitFor({ state: 'visible', timeout: 20_000 });
    }
    await page.waitForTimeout(500);
  }

  private async injectVisualGuideHelper(): Promise<void> {
    const page = this.requirePage();
    await page.addStyleTag({
      content: `
        @keyframes cedarGuidePulse {
          0% { box-shadow: 0 0 0 0 rgba(217, 119, 6, 0.72), 0 0 0 3px rgba(245, 158, 11, 0.9); }
          70% { box-shadow: 0 0 0 12px rgba(217, 119, 6, 0), 0 0 0 3px rgba(245, 158, 11, 0.9); }
          100% { box-shadow: 0 0 0 0 rgba(217, 119, 6, 0), 0 0 0 3px rgba(245, 158, 11, 0.9); }
        }
        .cedar-guide-spotlight {
          position: relative !important;
          z-index: 9998 !important;
          border-radius: 6px !important;
          animation: cedarGuidePulse 1.1s ease-out 2 !important;
          outline: 2.5px solid #f59e0b !important;
          outline-offset: 2px !important;
        }
      `
    }).catch(() => undefined);
  }

  private async spotlight(selector: string): Promise<void> {
    const page = this.requirePage();
    await page
      .evaluate((sel) => {
        document.querySelectorAll('.cedar-guide-spotlight').forEach((el) => {
          el.classList.remove('cedar-guide-spotlight');
        });
        const target = document.querySelector(sel);
        if (target instanceof HTMLElement) {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
          target.classList.add('cedar-guide-spotlight');
          setTimeout(() => target.classList.remove('cedar-guide-spotlight'), 2600);
        }
      }, selector)
      .catch(() => undefined);
  }

  async getScreenState(): Promise<EspoScreenState> {
    const page = this.requirePage();
    const raw = await page.evaluate(() => {
      const url = window.location.href;
      const hash = window.location.hash || '#';
      const pageTitle = document.title;

      let view: EspoScreenState['view'] = 'other';
      let recordId: string | null = null;
      let recordName: string | null = null;

      if (document.querySelector('button#btn-login')) {
        view = 'login';
      } else if (hash === '#' || hash === '' || hash === '#Home') {
        view = 'dashboard';
      } else if (hash === '#Contact' || hash.startsWith('#Contact/list')) {
        view = 'contacts_list';
      } else if (hash.startsWith('#Contact/create') || hash.startsWith('#Contact/edit/')) {
        view = 'contact_create';
      } else if (hash.startsWith('#Contact/view/')) {
        view = 'contact_detail';
        recordId = hash.replace('#Contact/view/', '').split('?')[0] || null;
        const breadcrumbItems = document.querySelectorAll('.header-title .breadcrumb-item, .header-title .title-item, .header-title .font-size-flexible');
        const lastCrumb = breadcrumbItems.length > 0 ? breadcrumbItems[breadcrumbItems.length - 1] : null;
        const headerEl =
          lastCrumb ||
          document.querySelector('.header-title .title') ||
          document.querySelector('.page-header h3');
        recordName = headerEl?.textContent?.trim().replace(/\s+/g, ' ') || null;
      }

      const getVal = (sel: string): string => {
        const el = document.querySelector(sel);
        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
          return el.value.trim();
        }
        return '';
      };

      let form: ContactDraftState | null = null;
      const validationErrors: string[] = [];

      if (view === 'contact_create') {
        const salutationItem = document.querySelector('.field[data-name="name"] .selectize-input .item');
        const phoneTypeItem = document.querySelector('.field[data-name="phoneNumber"] .selectize-input .item');
        const linkedAccounts = Array.from(
          document.querySelectorAll('.field[data-name="accounts"] .link-container .list-group-item')
        )
          .map((item) => {
            const clone = item.cloneNode(true) as HTMLElement;
            clone.querySelectorAll('input, button, a.remove').forEach((n) => n.remove());
            return clone.textContent?.trim() || '';
          })
          .filter(Boolean);

        form = {
          salutation: salutationItem?.textContent?.trim() || '',
          firstName: getVal('input[placeholder="First Name"]'),
          lastName: getVal('input[placeholder="Last Name"]'),
          email: getVal('.field[data-name="emailAddress"] input.email-address'),
          phone: getVal('.field[data-name="phoneNumber"] input.phone-number'),
          phoneType: phoneTypeItem?.textContent?.trim() || 'Mobile',
          accounts: linkedAccounts,
          title: getVal('.field[data-name="accounts"] input[placeholder="Title"]'),
          description: getVal('.field[data-name="description"] textarea'),
          street: getVal('textarea[placeholder="Street"], input[placeholder="Street"]'),
          city: getVal('input[placeholder="City"]'),
          state: getVal('input[placeholder="State"]'),
          postalCode: getVal('input[placeholder="Postal Code"]'),
          country: getVal('input[placeholder="Country"]')
        };

        document.querySelectorAll('.cell.has-error, .form-group.has-error').forEach((cell) => {
          const label = cell.querySelector('label')?.textContent?.trim();
          if (label) validationErrors.push(`${label.replace('*', '').trim()} is required or invalid`);
        });
      }

      return {
        url,
        hash,
        view,
        pageTitle,
        recordId,
        recordName,
        form,
        validationErrors
      };
    });

    return raw;
  }

  async navigateToContacts(): Promise<ActionResult> {
    const page = this.requirePage();
    await this.spotlight(ESPO_SELECTORS.nav.contactsLink);
    const link = page.locator(ESPO_SELECTORS.nav.contactsLink).first();
    await link.click();

    await this.dismissUnsavedModalIfPresent();
    await page.locator(ESPO_SELECTORS.contactsList.createButton).waitFor({ state: 'visible', timeout: 15_000 });
    await page.waitForTimeout(300);

    const screen = await this.getScreenState();
    return {
      ok: screen.view === 'contacts_list',
      summary: 'Navigated to the Contacts list in EspoCRM.',
      screen
    };
  }

  async openCreateContactForm(): Promise<ActionResult> {
    const page = this.requirePage();
    const current = await this.getScreenState();

    if (current.view === 'contact_create') {
      return {
        ok: true,
        summary: 'The Create Contact form is already open.',
        screen: current
      };
    }

    if (current.view !== 'contacts_list') {
      await this.navigateToContacts();
    }

    await this.spotlight(ESPO_SELECTORS.contactsList.createButton);
    await page.locator(ESPO_SELECTORS.contactsList.createButton).first().click();
    await page.locator(ESPO_SELECTORS.contactForm.lastNameInput).first().waitFor({ state: 'visible', timeout: 15_000 });
    await page.waitForTimeout(300);

    const screen = await this.getScreenState();
    return {
      ok: screen.view === 'contact_create',
      summary: 'Opened the Create Contact form.',
      screen
    };
  }

  async fillContactFields(updates: ContactFieldUpdates): Promise<ActionResult> {
    const page = this.requirePage();
    const current = await this.getScreenState();
    const warnings: string[] = [];
    const applied: string[] = [];

    if (current.view !== 'contact_create') {
      await this.openCreateContactForm();
    }

    if (updates.salutation !== undefined) {
      await this.selectSelectizeOption(
        ESPO_SELECTORS.contactForm.salutationSelectizeInput,
        ESPO_SELECTORS.contactForm.salutationSelectizeOption,
        updates.salutation
      );
      applied.push(`salutation="${updates.salutation || '(none)'}"`);
    }

    if (updates.firstName !== undefined) {
      await this.spotlight('input[placeholder="First Name"]');
      await page.getByPlaceholder('First Name').fill(updates.firstName);
      applied.push(`firstName="${updates.firstName}"`);
    }

    if (updates.lastName !== undefined) {
      await this.spotlight('input[placeholder="Last Name"]');
      await page.getByPlaceholder('Last Name').fill(updates.lastName);
      applied.push(`lastName="${updates.lastName}"`);
    }

    if (updates.accountName !== undefined && updates.accountName.trim() !== '') {
      const linked = await this.linkAccount(updates.accountName.trim());
      if (linked.matched) {
        applied.push(`account="${linked.matched}"`);
      } else {
        warnings.push(
          `No existing EspoCRM account matched "${updates.accountName}". You can try another company name or leave Account blank.`
        );
      }
    }

    if (updates.title !== undefined) {
      const titleInput = page.locator(ESPO_SELECTORS.contactForm.accountsTitleInput).first();
      if (await titleInput.isVisible().catch(() => false)) {
        await this.spotlight(ESPO_SELECTORS.contactForm.accountsTitleInput);
        await titleInput.fill(updates.title);
        applied.push(`title="${updates.title}"`);
      } else {
        warnings.push(
          'In EspoCRM, a contact Title is linked to an Account and only appears after an Account is selected first.'
        );
      }
    }

    if (updates.email !== undefined) {
      await this.spotlight('.field[data-name="emailAddress"] input.email-address');
      await page.locator(ESPO_SELECTORS.contactForm.emailInput).first().fill(updates.email);
      applied.push(`email="${updates.email}"`);
    }

    if (updates.phoneType !== undefined) {
      await this.selectSelectizeOption(
        ESPO_SELECTORS.contactForm.phoneTypeSelectizeInput,
        ESPO_SELECTORS.contactForm.phoneTypeSelectizeOption,
        updates.phoneType
      );
      applied.push(`phoneType="${updates.phoneType}"`);
    }

    if (updates.phone !== undefined) {
      await this.spotlight('.field[data-name="phoneNumber"] input.phone-number');
      await page.locator(ESPO_SELECTORS.contactForm.phoneInput).first().fill(updates.phone);
      applied.push(`phone="${updates.phone}"`);
    }

    if (updates.street !== undefined) {
      await page.getByPlaceholder('Street').fill(updates.street);
      applied.push(`street="${updates.street}"`);
    }
    if (updates.city !== undefined) {
      await page.getByPlaceholder('City').fill(updates.city);
      applied.push(`city="${updates.city}"`);
    }
    if (updates.state !== undefined) {
      await page.getByPlaceholder('State').fill(updates.state);
      applied.push(`state="${updates.state}"`);
    }
    if (updates.postalCode !== undefined) {
      await page.getByPlaceholder('Postal Code').fill(updates.postalCode);
      applied.push(`postalCode="${updates.postalCode}"`);
    }
    if (updates.country !== undefined) {
      await page.getByPlaceholder('Country').fill(updates.country);
      applied.push(`country="${updates.country}"`);
    }

    if (updates.description !== undefined) {
      await this.spotlight('.field[data-name="description"] textarea');
      await page.locator(ESPO_SELECTORS.contactForm.descriptionTextarea).first().fill(updates.description);
      applied.push('description updated');
    }

    await page.waitForTimeout(250);
    const screen = await this.getScreenState();

    return {
      ok: applied.length > 0 || warnings.length === 0,
      summary:
        applied.length > 0
          ? `Updated contact fields: ${applied.join(', ')}. Form is NOT saved yet.`
          : 'No fields were changed.',
      warnings: warnings.length > 0 ? warnings : undefined,
      screen
    };
  }

  private async selectSelectizeOption(
    inputSelector: string,
    optionSelector: string,
    value: string
  ): Promise<void> {
    const page = this.requirePage();
    await this.spotlight(inputSelector);
    const control = page.locator(inputSelector).first();
    await control.click();
    await page.waitForTimeout(150);

    if (!value) {
      const firstEmpty = page.locator(optionSelector).first();
      await firstEmpty.click();
      return;
    }

    const option = page.locator(optionSelector, { hasText: value }).first();
    if (await option.isVisible().catch(() => false)) {
      await option.click();
    } else {
      await page.keyboard.type(value);
      await page.keyboard.press('Enter');
    }
  }

  private async linkAccount(query: string): Promise<{ matched: string | null }> {
    const page = this.requirePage();
    const input = page.locator(ESPO_SELECTORS.contactForm.accountsInput).first();
    await this.spotlight('.field[data-name="accounts"]');
    await input.click();
    await input.fill('');
    await input.type(query, { delay: 35 });

    const suggestion = page.locator(ESPO_SELECTORS.contactForm.accountsAutocompleteItem).first();
    const appeared = await suggestion
      .waitFor({ state: 'visible', timeout: 4_000 })
      .then(() => true)
      .catch(() => false);

    if (!appeared) {
      await input.fill('');
      return { matched: null };
    }

    const text = (await suggestion.textContent())?.trim() || query;
    await suggestion.click();
    await page.waitForTimeout(250);
    return { matched: text };
  }

  async saveContact(): Promise<ActionResult> {
    const page = this.requirePage();
    const before = await this.getScreenState();

    if (before.view !== 'contact_create') {
      return {
        ok: false,
        summary: 'Cannot save because the Create Contact form is not currently open.',
        screen: before
      };
    }

    await this.spotlight(ESPO_SELECTORS.contactForm.saveButton);
    await page.locator(ESPO_SELECTORS.contactForm.saveButton).first().click();

    // Wait for either transition to #Contact/view/... or validation error
    await Promise.race([
      page.waitForFunction(() => window.location.hash.startsWith('#Contact/view/'), {
        timeout: 12_000
      }).catch(() => undefined),
      page.locator(ESPO_SELECTORS.contactForm.errorCells).first().waitFor({
        state: 'visible',
        timeout: 4_000
      }).catch(() => undefined)
    ]);

    await page.waitForTimeout(450);
    const after = await this.getScreenState();

    if (after.view === 'contact_detail' && after.recordId) {
      return {
        ok: true,
        summary: `Saved and verified contact "${after.recordName || 'New Contact'}" (ID: ${after.recordId}). The saved record is now open on screen.`,
        screen: after
      };
    }

    if (after.validationErrors.length > 0) {
      return {
        ok: false,
        summary: `Save was blocked by EspoCRM validation: ${after.validationErrors.join('; ')}.`,
        screen: after
      };
    }

    return {
      ok: false,
      summary: 'Clicked Save, but EspoCRM did not navigate to the saved contact record yet. Please verify required fields (Last Name).',
      screen: after
    };
  }

  async searchAndOpenContact(query: string): Promise<ActionResult> {
    const page = this.requirePage();
    const current = await this.getScreenState();

    if (current.view !== 'contacts_list') {
      await this.navigateToContacts();
    }

    const searchInput = page.locator(ESPO_SELECTORS.contactsList.searchInput).first();
    await this.spotlight(ESPO_SELECTORS.contactsList.searchInput);
    await searchInput.fill(query);
    await searchInput.press('Enter');
    await page.waitForTimeout(900);

    const firstLink = page.locator(ESPO_SELECTORS.contactsList.firstRowLink).first();
    const found = await firstLink.isVisible().catch(() => false);

    if (!found) {
      const screen = await this.getScreenState();
      return {
        ok: false,
        summary: `No contact matching "${query}" was found in EspoCRM.`,
        screen
      };
    }

    const name = (await firstLink.textContent())?.trim() || query;
    await this.spotlight(ESPO_SELECTORS.contactsList.firstRowLink);
    await firstLink.click();
    await page.waitForFunction(() => window.location.hash.startsWith('#Contact/view/'), {
      timeout: 10_000
    }).catch(() => undefined);
    await page.waitForTimeout(400);

    const screen = await this.getScreenState();
    return {
      ok: screen.view === 'contact_detail',
      summary: `Opened contact record "${screen.recordName || name}".`,
      screen
    };
  }

  async cancelForm(): Promise<ActionResult> {
    const page = this.requirePage();
    const current = await this.getScreenState();

    if (current.view !== 'contact_create') {
      return {
        ok: true,
        summary: 'No open contact form to cancel.',
        screen: current
      };
    }

    await this.spotlight(ESPO_SELECTORS.contactForm.cancelButton);
    await page.locator(ESPO_SELECTORS.contactForm.cancelButton).first().click();
    await this.dismissUnsavedModalIfPresent();
    await page.waitForTimeout(400);

    const screen = await this.getScreenState();
    return {
      ok: true,
      summary: 'Cancelled the Create Contact form and returned to Contacts.',
      screen
    };
  }

  async resetToDashboard(): Promise<EspoScreenState> {
    const page = this.requirePage();
    await page.goto(config.ESPOCRM_URL, { waitUntil: 'domcontentloaded', timeout: 20_000 });
    await this.dismissUnsavedModalIfPresent();
    await this.ensureLoggedIn();
    await this.injectVisualGuideHelper();
    return this.getScreenState();
  }

  async clickAt(x: number, y: number): Promise<void> {
    const page = this.page;
    if (!page || this.closed) return;
    await page.mouse.click(x, y).catch(() => undefined);
  }

  async scrollBy(deltaY: number): Promise<void> {
    const page = this.page;
    if (!page || this.closed) return;
    await page.mouse.wheel(0, deltaY).catch(() => undefined);
  }

  private async dismissUnsavedModalIfPresent(): Promise<void> {
    const page = this.requirePage();
    const confirmBtn = page.locator(ESPO_SELECTORS.modal.confirmButton).first();
    if (await confirmBtn.isVisible({ timeout: 600 }).catch(() => false)) {
      await confirmBtn.click().catch(() => undefined);
    }
  }

  static computeWorkflowSteps(screen: EspoScreenState): WorkflowStepState[] {
    const hasDetails = Boolean(
      screen.form &&
        (screen.form.firstName ||
          screen.form.lastName ||
          screen.form.email ||
          screen.form.phone ||
          screen.form.accounts.length > 0)
    );
    const readyToSave = Boolean(screen.form && screen.form.lastName);
    const saved = screen.view === 'contact_detail' && Boolean(screen.recordId);

    const atOrPastContacts =
      screen.view === 'contacts_list' || screen.view === 'contact_create' || saved;
    const atOrPastForm = screen.view === 'contact_create' || saved;

    return [
      {
        id: 'connect',
        label: 'Connect to EspoCRM',
        status: screen.view !== 'login' ? 'done' : 'active'
      },
      {
        id: 'navigate_contacts',
        label: 'Open Contacts',
        status: saved || screen.view === 'contact_create'
          ? 'done'
          : screen.view === 'contacts_list'
            ? 'done'
            : 'active'
      },
      {
        id: 'open_form',
        label: 'Create Contact Form',
        status: saved
          ? 'done'
          : screen.view === 'contact_create'
            ? 'done'
            : atOrPastContacts
              ? 'active'
              : 'pending'
      },
      {
        id: 'fill_details',
        label: 'Fill Contact Details',
        status: saved
          ? 'done'
          : readyToSave
            ? 'done'
            : atOrPastForm
              ? 'active'
              : 'pending'
      },
      {
        id: 'review_confirm',
        label: 'Review & Confirm',
        status: saved
          ? 'done'
          : readyToSave && hasDetails
            ? 'active'
            : 'pending'
      },
      {
        id: 'save_verify',
        label: 'Save & Verify Record',
        status: saved ? 'done' : 'pending'
      }
    ];
  }

  private requirePage(): Page {
    if (!this.page || this.closed) {
      throw new Error('Browser session is not initialized or has been closed.');
    }
    return this.page;
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    try {
      if (this.cdp && this.screencasting) {
        await this.cdp.send('Page.stopScreencast').catch(() => undefined);
      }
      await this.context?.close().catch(() => undefined);
      await this.browser?.close().catch(() => undefined);
    } finally {
      this.cdp = null;
      this.page = null;
      this.context = null;
      this.browser = null;
    }
  }
}
