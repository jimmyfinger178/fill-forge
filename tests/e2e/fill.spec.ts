import { test, expect } from '@playwright/test';
import {
  DEMO_URL,
  launchWithExtension,
  openDemo,
  openPopupForDemo,
  readStorage,
  fillTabViaWorker,
  tabIdForUrl,
  type ExtensionSession,
} from './helpers';
import type { FillReport } from '../../src/shared/result';

const SCREENSHOTS = 'docs/screenshots';

async function readDemoState(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const get = (name: string) => document.querySelector(`[name="${name}"]`) as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null;
    const comboboxText = document.getElementById('city-combobox-text')?.textContent ?? '';
    return {
      firstName: get('first_name')?.value ?? '',
      email: get('email')?.value ?? '',
      phone: get('phone')?.value ?? '',
      password: get('password')?.value ?? '',
      passwordRepeat: get('password_repeat')?.value ?? '',
      address: get('address')?.value ?? '',
      city: get('city')?.value ?? '',
      comboboxText,
      comment: get('comment')?.value ?? '',
      agree: (get('agree_terms') as HTMLInputElement | null)?.checked ?? false,
      fileValue: get('avatar')?.value ?? '',
      captchaAnswer: get('captcha_answer')?.value ?? '',
      eventDateIso: get('event_date_iso')?.value ?? '',
      submitAttempts: (window as unknown as { __fillForgeDemo?: { submitAttempts: number } }).__fillForgeDemo?.submitAttempts ?? -1,
      captchaClicks: (window as unknown as { __fillForgeDemo?: { captchaClicks: number } }).__fillForgeDemo?.captchaClicks ?? -1,
      captchaCheckbox: (document.getElementById('captcha-checkbox') as HTMLInputElement | null)?.checked ?? false,
      scriptCount: document.querySelectorAll('script').length,
      badgeText: (document.querySelector('[data-fillforge-ui]')?.shadowRoot?.textContent ?? '').trim(),
    };
  });
}

async function resetDemo(page: import('@playwright/test').Page): Promise<void> {
  await page.reload();
  await page.waitForSelector('#registration-form');
}

test.describe('FillForge in a real Chromium with the unpacked extension', () => {
  let session: ExtensionSession;

  test.beforeAll(async () => {
    session = await launchWithExtension();
  });

  test.afterAll(async () => {
    await session.close();
  });

  test('popup flow: domain confirmation, ru-valid fill, honest report, no submit, badge visible', async () => {
    // Left open while the popup is working: the popup must not be the active tab in the window.
    const demo = await openDemo(session);
    const popup = await openPopupForDemo(session);

    // First run on this domain: the confirmation card is shown before anything is injected.
    await expect(popup.locator('[data-testid="confirm-card"]')).toBeVisible();
    await expect(popup.locator('[data-testid="hostname"]')).toHaveText('127.0.0.1');
    await popup.screenshot({ path: `${SCREENSHOTS}/popup-confirm.png` });

    await popup.locator('[data-testid="confirm-fill"]').click();
    await expect(popup.locator('[data-testid="report"]')).toBeVisible({ timeout: 20_000 });
    await expect(popup.locator('[data-testid="error"]')).toHaveCount(0);

    // No generated value leaked into the report.
    const report = (await popup.locator('[data-testid="report"]').innerText()).toLowerCase();
    const state = await readDemoState(demo);
    expect(state.email).toMatch(/@(example\.(com|org|net)|mail\.example|test\.example)$/);
    expect(report).not.toContain(state.email.toLowerCase());
    expect(report).not.toContain(state.password.toLowerCase());

    // Text, date, select, combobox, textarea and checkbox were filled realistically.
    expect(state.firstName).toMatch(/^[А-ЯЁ][а-яё]+$/);
    expect(state.phone).toMatch(/^\+7 \(\d{3}\) \d{3}-\d{2}-\d{2}$/);
    expect(state.password.length).toBeGreaterThanOrEqual(12);
    expect(state.passwordRepeat).toBe(state.password);
    expect(state.address).toMatch(/^[А-ЯЁ][а-яё-]+(?:-[А-ЯЁ][а-яё-]+)?, (ул\.|пр-т|пер\.|б-р|ш\.|наб\.) [^,]+, д\. \d+, кв\. \d+$/);
    expect(state.comment.length).toBeGreaterThan(10);
    expect(state.city).not.toBe('');
    expect(['Москва', 'Санкт-Петербург', 'Новосибирск', 'Екатеринбург', 'Казань', 'Нижний Новгород', 'Челябинск', 'Самара', 'Омск', 'Ростов-на-Дону']).toContain(state.comboboxText.trim());
    expect(state.agree).toBe(true);
    expect(state.eventDateIso).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    // Nothing dangerous happened.
    expect(state.submitAttempts).toBe(0);
    expect(state.captchaClicks).toBe(0);
    expect(state.captchaCheckbox).toBe(false);
    expect(state.captchaAnswer).toBe('');
    expect(state.fileValue).toBe('');
    expect(state.badgeText).toContain('ТЕСТОВЫЕ ДАННЫЕ');
    expect(state.badgeText).toContain('FillForge');

    // The report lists honest reasons for unsupported/guarded fields.
    const fieldTexts = await popup.locator('[data-testid="report-field"]').allInnerTexts();
    const joined = fieldTexts.join('\n');
    expect(joined).toContain('CAPTCHA не трогаем');
    expect(joined).toContain('Загрузка файлов не поддерживается');
    expect(joined).toContain('Закрытый Shadow DOM не поддерживается');
    expect(joined).toContain('Поле отключено');
    expect(joined).toContain('Поле доступно только для чтения');
    expect(joined).toContain('Не удалось распознать тип данных поля');
    expect(joined).not.toContain('Непредвиденная ошибка');
    expect(joined).not.toContain('Виджет не открылся');

    // Domain confirmation was persisted for this hostname only.
    const settings = await readStorage<{ confirmedDomains: Record<string, number> }>(session, 'fillforge:settings');
    expect(Object.keys(settings?.confirmedDomains ?? {})).toEqual(['127.0.0.1']);

    await popup.screenshot({ path: `${SCREENSHOTS}/popup-report.png`, fullPage: true });
    await popup.close();
    // Scroll the demo page back to the top so both screenshots show the registration form.
    await demo.bringToFront();
    await demo.evaluate(() => window.scrollTo(0, 0));
    // Give the sandboxed demo iframe a moment to paint its srcdoc content.
    await demo.waitForTimeout(300);
    await demo.screenshot({ path: `${SCREENSHOTS}/demo-filled.png` });
    await demo.screenshot({ path: `${SCREENSHOTS}/demo-filled-full.png`, fullPage: true });
    await demo.close();
  });

  test('edge-cases profile: hostile text stays plain text, 5000-char values do not crash, nothing is submitted', async () => {
    const demo = await openDemo(session);
    const popup = await openPopupForDemo(session);
    // From the second test on, the popup page belongs to the same browser profile, so the
    // saved settings say the domain is already confirmed: the fill form is shown directly.
    await expect(popup.locator('[data-testid="form"]')).toBeVisible();
    await popup.locator('[data-testid="profile-select"]').selectOption('edge-cases');
    await popup.locator('[data-testid="seed-input"]').fill('e2e-edge');
    await popup.locator('[data-testid="fill"]').click();
    // The previous report is rendered immediately from storage, so wait for THIS run's report (seed).
    await expect(popup.locator('[data-testid="report"]')).toContainText('e2e-edge', { timeout: 20_000 });
    await expect(popup.locator('[data-testid="report"]')).toContainText('Edge-cases');
    await expect(popup.locator('[data-testid="error"]')).toHaveCount(0);

    const pageErrors: string[] = [];
    demo.on('pageerror', (error) => pageErrors.push(String(error)));
    const state = await readDemoState(demo);
    expect(state.submitAttempts).toBe(0);
    expect(state.captchaCheckbox).toBe(false);
    expect(pageErrors).toEqual([]);
    // No markup from generated values turned into real elements; only the demo's own script exists.
    const injected = await demo.evaluate(() => {
      const values = Array.from(document.querySelectorAll('input, textarea')).map((el) => (el as HTMLInputElement).value);
      return {
        scriptCount: document.querySelectorAll('script').length,
        imgCount: document.querySelectorAll('img').length,
        svgCount: document.querySelectorAll('svg').length,
        iframeWithJs: Array.from(document.querySelectorAll('iframe')).filter((f) => (f.getAttribute('src') ?? '').startsWith('javascript:')).length,
        hasXssText: values.some((v) => v.includes('<script>alert(1)</script>') || v.includes('onerror=alert(1)')) || (document.getElementById('city-combobox-text')?.textContent ?? '').includes('<'),
      };
    });
    expect(injected.scriptCount).toBe(1);
    expect(injected.imgCount).toBe(0);
    expect(injected.svgCount).toBe(0);
    expect(injected.iframeWithJs).toBe(0);
    expect(injected.hasXssText).toBe(true);

    const text = await popup.locator('[data-testid="report"]').innerText();
    expect(text).toContain('Edge-cases');
    expect(text).not.toContain('Непредвиденная ошибка');
    await popup.screenshot({ path: `${SCREENSHOTS}/popup-report-edge.png`, fullPage: true });
    await popup.close();
    await demo.close();
  });

  test('same seed gives the same values; another seed gives different ones', async () => {
    const demo = await openDemo(session);
    const popup = await openPopupForDemo(session);
    await expect(popup.locator('[data-testid="form"]')).toBeVisible();
    await popup.locator('[data-testid="profile-select"]').selectOption('ru-valid');

    // Clicks "Заполнить форму" and waits until the run finished (button disabled while busy,
    // then enabled again with the fresh report rendered).
    const fillAndWait = async (seed: string): Promise<void> => {
      const button = popup.locator('[data-testid="fill"]');
      await button.click();
      await expect(button).toBeDisabled({ timeout: 5000 });
      await expect(button).toBeEnabled({ timeout: 20_000 });
      await expect(popup.locator('[data-testid="report"]')).toContainText(seed);
    };

    await popup.locator('[data-testid="seed-input"]').fill('deterministic-1');
    await fillAndWait('deterministic-1');
    const first = await readDemoState(demo);
    expect(first.email).not.toBe('');
    expect(first.comboboxText).not.toBe('Начните вводить или выберите город');

    await resetDemo(demo);
    await popup.bringToFront();
    await fillAndWait('deterministic-1');
    const second = await readDemoState(demo);
    expect(second.email).toBe(first.email);
    expect(second.phone).toBe(first.phone);
    expect(second.firstName).toBe(first.firstName);
    expect(second.comboboxText).toBe(first.comboboxText);

    await resetDemo(demo);
    await popup.bringToFront();
    await popup.locator('[data-testid="seed-input"]').fill('deterministic-2');
    await fillAndWait('deterministic-2');
    const third = await readDemoState(demo);
    expect(third.email).not.toBe('');
    expect(third.email).not.toBe(first.email);
    await popup.close();
    await demo.close();
  });

  test('context-menu flow on an unconfirmed domain shows the on-page overlay and fills only after the click', async () => {
    // Start from an unconfirmed state for 127.0.0.1.
    await session.serviceWorker.evaluate(async () => {
      const raw = await chrome.storage.local.get('fillforge:settings');
      const settings = raw['fillforge:settings'] as { confirmedDomains: Record<string, number> } | undefined;
      if (settings) {
        settings.confirmedDomains = {};
        await chrome.storage.local.set({ 'fillforge:settings': settings });
      }
      await chrome.storage.local.remove('fillforge:lastReport');
      await chrome.storage.session.remove('fillforge:sessionReport');
    });
    const demo = await openDemo(session);
    const tabId = await tabIdForUrl(session, DEMO_URL);
    expect(tabId).not.toBeNull();

    const response = (await fillTabViaWorker(session, tabId as number, { profileId: 'menu', seed: 'menu', origin: 'menu' })) as { ok: boolean; kind?: string };
    expect(response).toMatchObject({ ok: true, kind: 'pending' });

    const overlay = demo.locator('[data-fillforge-ui]');
    await expect(overlay).toHaveCount(1);
    const overlayText = await demo.evaluate(() => document.querySelector('[data-fillforge-ui]')?.shadowRoot?.textContent ?? '');
    expect(overlayText).toContain('ТЕСТОВЫЕ ДАННЫЕ');
    expect(overlayText).toContain('127.0.0.1');
    expect((await readDemoState(demo)).email).toBe('');
    await demo.screenshot({ path: `${SCREENSHOTS}/on-page-confirm.png` });

    // Click the confirm button inside the shadow root.
    const confirmButton = overlay.locator('button', { hasText: 'Подтвердить и заполнить' });
    await confirmButton.click();
    await expect.poll(async () => (await readDemoState(demo)).email, { timeout: 15_000 }).not.toBe('');
    const state = await readDemoState(demo);
    expect(state.submitAttempts).toBe(0);
    expect(state.captchaCheckbox).toBe(false);
    expect(state.badgeText).toContain('ТЕСТОВЫЕ ДАННЫЕ');

    // The domain is now confirmed and the service worker received the report for its badge/session storage.
    const settings = await readStorage<{ confirmedDomains: Record<string, number> }>(session, 'fillforge:settings');
    expect(Object.keys(settings?.confirmedDomains ?? {})).toEqual(['127.0.0.1']);
    await expect
      .poll(async () =>
        session.serviceWorker.evaluate(async () => {
          const raw = await chrome.storage.session.get('fillforge:sessionReport');
          return Boolean(raw['fillforge:sessionReport']);
        }),
      )
      .toBe(true);
    const sessionReport = await session.serviceWorker.evaluate(async () => {
      const raw = await chrome.storage.session.get('fillforge:sessionReport');
      return raw['fillforge:sessionReport'] as FillReport;
    });
    expect(sessionReport.counts.filled).toBeGreaterThan(10);
    expect(JSON.stringify(sessionReport)).not.toContain(state.email);
    await demo.close();
  });

  test('popup refuses to fill on a restricted page and never injects there', async () => {
    // The popup page itself is the active tab, so it sees a chrome-extension:// URL.
    const popup = await session.context.newPage();
    await popup.setViewportSize({ width: 420, height: 640 });
    await popup.goto(`chrome-extension://${session.extensionId}/popup.html`);
    await popup.waitForSelector('[data-testid="site"]');
    // Without the demo-tab override the popup sees its own chrome-extension:// tab: restricted.
    await expect(popup.locator('[data-testid="site"]')).toContainText('запрещено работать');
    await expect(popup.locator('[data-testid="fill"]')).toHaveCount(0);
    await expect(popup.locator('[data-testid="confirm-card"]')).toHaveCount(0);
    await popup.close();
  });
});
