import { test, expect, type Page } from '@playwright/test';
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
import {
  isValidIban,
  isValidLuhn,
  isValidRouting,
  isValidSsnFormat,
  isValidSwift,
  isValidUkNino,
  isValidUsPhone,
  isValidVin,
} from '../../src/core/validators/intl';

const SCREENSHOTS = 'docs/screenshots';
const FIXTURES_URL = 'http://127.0.0.1:4173/tests/fixtures/pages/';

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
      paymentSubmitAttempts: Number(document.getElementById('payment-submit-counter')?.dataset.count ?? '-1'),
      enSubmitAttempts: Number(document.getElementById('en-submit-counter')?.dataset.count ?? '-1'),
      submitAttempts: (window as unknown as { __dummyDeckDemo?: { submitAttempts: number } }).__dummyDeckDemo?.submitAttempts ?? -1,
      captchaClicks: (window as unknown as { __dummyDeckDemo?: { captchaClicks: number } }).__dummyDeckDemo?.captchaClicks ?? -1,
      captchaCheckbox: (document.getElementById('captcha-checkbox') as HTMLInputElement | null)?.checked ?? false,
      scriptCount: document.querySelectorAll('script').length,
      badgeText: (document.querySelector('[data-dummydeck-ui]')?.shadowRoot?.textContent ?? '').trim(),
    };
  });
}

async function resetDemo(page: Page): Promise<void> {
  await page.reload();
  await page.waitForSelector('#registration-form');
}

/** Current DOM values (for assertions only) of the named form controls. */
async function valuesOf(page: Page, names: readonly string[]): Promise<Record<string, string>> {
  return page.evaluate((list) => {
    const out: Record<string, string> = {};
    for (const name of list) {
      const el = document.querySelector(`[name="${name}"], [autocomplete="${name}"]`) as HTMLInputElement | HTMLSelectElement | null;
      out[name] = el ? el.value : '';
    }
    return out;
  }, names);
}

/** Selects the profile, types the seed, clicks fill and waits for THIS run's report. */
async function fillViaPopup(popup: Page, profileId: string, seed: string): Promise<void> {
  await popup.bringToFront();
  // First run on a fresh profile: the popup shows the domain confirmation card before the form.
  const confirm = popup.locator('[data-testid="confirm-fill"]');
  const profileSelect = popup.locator('[data-testid="profile-select"]');
  await expect(popup.locator('[data-testid="form"], [data-testid="confirm-card"]').first()).toBeVisible({ timeout: 15_000 });
  await popup.locator('[data-testid="seed-input"], [data-testid="confirm-fill"]').first().waitFor({ state: 'visible' });
  if (await confirm.isVisible()) {
    // The confirmation run uses the saved profile/seed; set them first where possible.
    if (await popup.locator('[data-testid="seed-input"]').count()) {
      await popup.locator('[data-testid="profile-select"]').selectOption(profileId);
      await popup.locator('[data-testid="seed-input"]').fill(seed);
    }
    await confirm.click();
    await expect(profileSelect).toBeVisible({ timeout: 30_000 });
  }
  await profileSelect.selectOption(profileId);
  await popup.locator('[data-testid="seed-input"]').fill(seed);
  const button = popup.locator('[data-testid="fill"]');
  await button.click();
  await expect(button).toBeDisabled({ timeout: 5000 });
  await expect(button).toBeEnabled({ timeout: 20_000 });
  // The previous run's report is rendered from storage immediately, so wait for a report
  // carrying THIS run's seed.
  await expect(popup.locator('[data-testid="report"]')).toContainText(`Seed: ${seed} ·`);
  await expect(popup.locator('[data-testid="error"]')).toHaveCount(0);
}

interface ReportRow {
  label: string;
  meta: string;
  reason: string;
  status: string;
}

/** Structured field reports from the popup DOM (label, dataType, status, reason, detail). */
async function reportRows(popup: Page): Promise<ReportRow[]> {
  return popup.evaluate(() =>
    Array.from(document.querySelectorAll('[data-testid="report-field"]')).map((li) => ({
      label: li.querySelector('.field-label')?.textContent ?? '',
      status: li.querySelector('.field-status')?.textContent ?? '',
      meta: li.querySelector('.field-meta')?.textContent ?? '',
      reason: li.querySelector('.field-reason')?.textContent ?? '',
    })),
  );
}

function rowByLabel(rows: ReportRow[], fragment: string): ReportRow | undefined {
  return rows.find((row) => row.label.includes(fragment));
}

/** Reloads an offline fixture page and waits for the named form to exist again. */
async function resetFixture(page: Page, formId: string): Promise<void> {
  await page.reload();
  await page.waitForSelector(`#${formId}`);
}

/** Reads the submit/reset counter stored by an offline fixture page. */
async function fixtureAttempts(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { __dummyDeckFixture?: { submitAttempts: number } }).__dummyDeckFixture?.submitAttempts ?? -1);
}

test.describe('Dummy Deck in a real Chromium with the unpacked extension', () => {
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
    // Untouched demo page for the "before" screenshots (docs and store listing).
    await demo.waitForTimeout(300);
    await demo.screenshot({ path: `${SCREENSHOTS}/demo-before.png` });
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
    expect(state.address).toMatch(/^[А-ЯЁ][а-яё-]+(?:-[А-ЯЁ][а-яё-]+)?, (ул\.|пр-т|пер\.|б-р|ш\.|наб\.) [^,]+, д\. \d+, корп\. \d+, кв\. \d+$/);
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
    expect(state.badgeText).toContain('Dummy Deck');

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
    const settings = await readStorage<{ confirmedDomains: Record<string, number> }>(session, 'dummydeck:settings');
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
    expect(state.paymentSubmitAttempts).toBe(0);
    expect(state.enSubmitAttempts).toBe(0);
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
    const firstValues = await valuesOf(demo, ['card_number', 'vin', 'iban', 'en_card_number']);
    expect(first.email).not.toBe('');
    expect(first.comboboxText).not.toBe('Начните вводить или выберите город');
    expect(first.paymentSubmitAttempts).toBe(0);
    expect(first.enSubmitAttempts).toBe(0);

    await resetDemo(demo);
    await popup.bringToFront();
    await popup.reload();
    await popup.waitForSelector('[data-testid="profile-select"]');
    await expect(popup.locator('[data-testid="profile-select"]')).toHaveValue('ru-valid');
    await fillAndWait('deterministic-1');
    const second = await readDemoState(demo);
    expect(second.email).toBe(first.email);
    expect(second.phone).toBe(first.phone);
    expect(second.firstName).toBe(first.firstName);
    expect(second.comboboxText).toBe(first.comboboxText);
    expect(await valuesOf(demo, ['card_number', 'vin', 'iban', 'en_card_number'])).toEqual(firstValues);
    expect(second.submitAttempts).toBe(first.submitAttempts);
    expect(second.paymentSubmitAttempts).toBe(0);
    expect(second.enSubmitAttempts).toBe(0);

    await resetDemo(demo);
    await popup.bringToFront();
    await popup.reload();
    await popup.waitForSelector('[data-testid="profile-select"]');
    await popup.locator('[data-testid="seed-input"]').fill('deterministic-2');
    await fillAndWait('deterministic-2');
    const third = await readDemoState(demo);
    expect(third.email).not.toBe('');
    expect(third.email).not.toBe(first.email);
    const thirdValues = await valuesOf(demo, ['card_number', 'vin', 'iban']);
    expect(thirdValues.card_number).not.toBe(firstValues.card_number);
    expect(thirdValues.vin).not.toBe(firstValues.vin);
    expect(thirdValues.iban).not.toBe(firstValues.iban);
    await popup.close();
    await demo.close();
  });

  test('ru-valid persona: coherent card, bank, vehicle and ID data with valid checksums and honest profile_missing skips', async () => {
    const demo = await openDemo(session);
    const popup = await openPopupForDemo(session);
    await expect(popup.locator('[data-testid="form"]')).toBeVisible();
    await fillViaPopup(popup, 'ru-valid', 'e2e-ru-persona');
    await expect(popup.locator('[data-testid="report"]')).toContainText('Валидный пользователь RU');

    const v = await valuesOf(demo, [
      'first_name', 'last_name', 'middle_name', 'email', 'phone', 'organization', 'city', 'postal_code',
      'card_type', 'card_number', 'card_exp', 'card_exp_month', 'card_exp_year', 'card_cvc', 'card_holder', 'card_issuer', 'card_support_phone',
      'iban', 'swift', 'bank_account', 'routing_number', 'ssn', 'driver_license', 'nino', 'passport',
      'car_make', 'car_model', 'car_year', 'vin', 'license_plate', 'engine_number', 'vehicle_registration', 'vehicle_title',
      'insurance_company', 'insurance_policy', 'insurance_valid_until', 'next_maintenance_date',
      'comment', 'avatar', 'captcha_answer', 'en_ssn', 'en_routing',
    ]);

    // RU persona is Cyrillic and Russian.
    expect(v.first_name).toMatch(/^[А-ЯЁ][а-яё]+$/);
    expect(v.email).toMatch(/@(example\.(com|org|net)|mail\.example|test\.example)$/);
    expect(v.phone).toMatch(/^\+7 \(\d{3}\) \d{3}-\d{2}-\d{2}$/);
    expect(v.card_issuer).toMatch(/^[А-ЯЁ][а-яёА-ЯЁ-]+$/);

    // Card: mask from the placeholder (spaces, maxlength 19), Luhn-valid Visa/MasterCard test BIN, coherent brand and expiry.
    expect(v.card_number).toMatch(/^\d{4} \d{4} \d{4} \d{4}$/);
    const cardDigits = (v.card_number ?? '').replace(/ /g, '');
    expect(isValidLuhn(cardDigits)).toBe(true);
    const brand = cardDigits.startsWith('411111') ? 'visa' : cardDigits.startsWith('555555') ? 'mc' : '';
    expect(brand).not.toBe('');
    expect(v.card_type).toBe(brand);
    expect(v.card_cvc).toMatch(/^\d{3}$/);
    const expMonth = Number(v.card_exp_month);
    const expYear = 2000 + Number(v.card_exp_year);
    expect(expMonth).toBeGreaterThanOrEqual(1);
    expect(expMonth).toBeLessThanOrEqual(12);
    expect(expYear).toBeGreaterThanOrEqual(new Date().getFullYear() + 1);
    expect(expYear).toBeLessThanOrEqual(new Date().getFullYear() + 4);
    expect(v.card_exp).toBe(`${String(expMonth).padStart(2, '0')}/${String(expYear).slice(-2)}`);
    expect(v.card_holder).toMatch(/^[A-Z]+ [A-Z]+$/);
    expect(v.card_support_phone).toMatch(/^8-800-555-\d{2}-\d{2}$/);

    // Bank details: IBAN mod-97, SWIFT/BIC, 20-digit account, UK NINO, driver license and passport formats.
    expect(v.iban).toMatch(/^GB\d{2}NWBK\d{14}$/);
    expect(isValidIban(v.iban ?? '')).toBe(true);
    expect(isValidSwift(v.swift ?? '')).toBe(true);
    expect(v.bank_account).toMatch(/^\d{20}$/);
    expect(isValidUkNino(v.nino ?? '')).toBe(true);
    expect(v.driver_license).toMatch(/^\d{2} \d{2} \d{6}$/);
    expect(v.passport).toMatch(/^\d{2} \d{2} \d{6}$/);

    // Vehicle: coherent make/model/year, ISO 3779 VIN check digit, Russian formats.
    expect(v.car_make).toMatch(/^[A-Za-z]+$/);
    expect(v.car_model).toMatch(/^[A-Za-z0-9 -]+$/);
    expect(Number(v.car_year)).toBeGreaterThanOrEqual(2010);
    expect(Number(v.car_year)).toBeLessThanOrEqual(2025);
    expect(v.vin).toMatch(/^[A-HJ-NPR-Z0-9]{17}$/);
    expect(isValidVin(v.vin ?? '')).toBe(true);
    expect(v.license_plate).toMatch(/^[АВЕКМНОРСТУХ]\d{3}[АВЕКМНОРСТУХ]{2} \d{2}$/);
    expect(v.engine_number).toMatch(/^\d{6}[A-Z0-9]{4}$/);
    expect(v.vehicle_registration).toMatch(/^\d{2} \d{2} \d{6}$/);
    expect(v.vehicle_title).toMatch(/^\d{2} [А-ЯЁ]{2} \d{6}$/);
    expect(v.insurance_company).toMatch(/^[А-ЯЁ][а-яёА-ЯЁ .-]+$/);
    expect(v.insurance_policy).toMatch(/^ХХХ \d{3} \d{3}$/);

    // Dates: insurance is 6..12 months ahead, next maintenance 3..12 months ahead (relative to today).
    const today = new Date();
    const parseRu = (s: string): Date => {
      const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(s);
      expect(m, `DD.MM.YYYY expected, got ${s}`).not.toBeNull();
      return new Date(Number(m?.[3]), Number(m?.[2]) - 1, Number(m?.[1]));
    };
    const monthsFromNow = (months: number): Date => {
      const copy = new Date(today.getTime());
      copy.setMonth(copy.getMonth() + months);
      return copy;
    };
    const insurance = parseRu(v.insurance_valid_until ?? '');
    const maintenance = parseRu(v.next_maintenance_date ?? '');
    expect(insurance.getTime()).toBeGreaterThan(monthsFromNow(5).getTime());
    expect(insurance.getTime()).toBeLessThan(monthsFromNow(13).getTime());
    expect(maintenance.getTime()).toBeGreaterThan(monthsFromNow(2).getTime());
    expect(maintenance.getTime()).toBeLessThan(monthsFromNow(13).getTime());

    // RU profile has no SSN and no US routing number: honest skips, fields stay empty.
    expect(v.ssn).toBe('');
    expect(v.routing_number).toBe('');
    expect(v.en_ssn).toBe('');
    expect(v.en_routing).toBe('');

    // Nothing dangerous happened on any of the three forms.
    const state = await readDemoState(demo);
    expect(state.submitAttempts).toBe(0);
    expect(state.paymentSubmitAttempts).toBe(0);
    expect(state.enSubmitAttempts).toBe(0);
    expect(state.captchaCheckbox).toBe(false);
    expect(state.captchaAnswer).toBe('');
    expect(state.fileValue).toBe('');
    expect(state.badgeText).toContain('ТЕСТОВЫЕ ДАННЫЕ');

    // The report names the skipped fields honestly.
    const rows = await reportRows(popup);
    for (const label of ['Маршрутный номер', 'Номер социального страхования (SSN)', 'SSN', 'Routing number']) {
      const row = rowByLabel(rows, label);
      expect(row, label).toBeTruthy();
      expect(row?.status, label).toBe('Пропущено');
      expect(row?.reason, label).toBe('В выбранном профиле нет данных для этого типа поля');
    }
    expect(rowByLabel(rows, 'Полис действует до')?.status).toBe('Заполнено');
    expect(rowByLabel(rows, 'Дата следующего ТО')?.status).toBe('Заполнено');

    // No generated value leaks into the report or the persisted storage.
    const reportText = (await popup.locator('[data-testid="report"]').innerText()).toLowerCase();
    const lastReport = await readStorage<FillReport>(session, 'dummydeck:lastReport');
    const persisted = JSON.stringify(lastReport).toLowerCase();
    for (const secret of [v.card_number, v.card_cvc, v.iban, v.driver_license, v.passport, v.vin, v.insurance_policy]) {
      if (!secret) continue;
      expect(reportText).not.toContain(secret.toLowerCase());
      expect(persisted).not.toContain(secret.toLowerCase());
    }

    // Screenshot of the payment/vehicle section for the v0.2 docs.
    await popup.close();
    await demo.bringToFront();
    await demo.locator('#pay-title').scrollIntoViewIfNeeded();
    await demo.evaluate(() => window.scrollBy(0, -12));
    await demo.screenshot({ path: `${SCREENSHOTS}/demo-payment-vehicle.png` });
    await demo.close();
  });

  test('en-valid persona: English/US data, full SSN, valid card/routing/IBAN, US state code when maxlength=2', async () => {
    const demo = await openDemo(session);
    const popup = await openPopupForDemo(session);
    await expect(popup.locator('[data-testid="form"]')).toBeVisible();
    await fillViaPopup(popup, 'en-valid', 'e2e-en-persona');
    await expect(popup.locator('[data-testid="report"]')).toContainText('Валидный пользователь EN');

    const v = await valuesOf(demo, [
      'en_title', 'en_first_name', 'en_middle_name', 'en_last_name', 'en_full_name', 'en_email', 'en_phone', 'en_birth_date',
      'en_address1', 'en_address2', 'en_city', 'en_state', 'en_state_code', 'en_zip', 'en_country', 'en_state_select',
      'en_ssn', 'en_driver_license', 'en_card_number', 'en_card_holder', 'en_routing', 'en_bank_account',
      'ssn', 'routing_number', 'bank_account', 'card_number', 'card_holder', 'iban', 'swift', 'passport', 'driver_license', 'nino',
      'birth_date', 'event_date_iso', 'first_name', 'inn', 'website', 'comment',
    ]);

    // English only: no Cyrillic in any EN persona field.
    const enValues = [
      v.en_first_name, v.en_middle_name, v.en_last_name, v.en_full_name, v.en_email, v.en_phone,
      v.en_address1, v.en_address2, v.en_city, v.en_state, v.en_zip, v.en_country, v.en_card_holder,
    ];
    for (const value of enValues) {
      expect(value ?? '').not.toMatch(/[А-Яа-яЁё]/);
      expect(value ?? '').not.toBe('');
    }
    expect(v.en_title).toMatch(/^(mr|ms)$/);
    expect(v.en_first_name).toMatch(/^[A-Z][a-z]+$/);
    expect(v.en_middle_name).toMatch(/^[A-Z][a-z]+$/);
    expect(v.en_last_name).toMatch(/^[A-Z][a-z]+$/);
    expect(v.en_full_name).toBe(`${v.en_first_name} ${v.en_middle_name} ${v.en_last_name}`);
    expect(v.en_email).toMatch(/^[a-z]+\.[a-z]+\d{2}@(example\.(com|org|net)|mail\.example|test\.example)$/);
    expect(v.en_phone).toMatch(/^\+1 \(\d{3}\) 555-01\d{2}$/);
    expect(isValidUsPhone(v.en_phone ?? '')).toBe(true);
    expect(v.en_birth_date).toMatch(/^(19|20)\d{2}-\d{2}-\d{2}$/);
    expect(v.birth_date).toBe(v.en_birth_date);
    expect(v.event_date_iso).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(v.en_address1).toMatch(/^\d{1,4} ([A-Z][a-z]+ )+(Street|Avenue|Drive|Boulevard|Lane|Road|Broadway|Way|Court|Place)$/);
    expect(v.en_address2).toMatch(/^Apt \d{1,2}$/);
    expect(v.en_zip).toMatch(/^\d{5}$/);
    expect(v.en_country).toBe('United States');
    expect(v.en_state).toMatch(/^[A-Z][a-z]+( [A-Z][a-z]+)?$/);
    expect(v.en_state_code).toMatch(/^[A-Z]{2}$/);
    expect(v.en_state_select).toMatch(/^[A-Z]{2}$/);

    // State select matched the persona state semantically (code option ↔ full state name).
    const selectedStateText = await demo.evaluate(() => {
      const select = document.querySelector('select[name="en_state_select"]') as HTMLSelectElement | null;
      return select?.selectedOptions[0]?.textContent?.trim() ?? '';
    });
    expect(selectedStateText).toBe(v.en_state);
    expect(v.en_state_select).toBe(v.en_state_code);

    // SSN in both places is valid and identical; RU-only fields stay empty under EN.
    expect(v.en_ssn).toMatch(/^\d{3}-\d{2}-\d{4}$/);
    expect(isValidSsnFormat(v.en_ssn ?? '')).toBe(true);
    expect(v.ssn).toBe(v.en_ssn);
    expect(v.first_name).toBe(v.en_first_name);
    expect(v.inn).toBe('');
    expect(v.en_driver_license).toMatch(/^[ADNX]\d{7}$/);
    expect(v.driver_license).toBe(v.en_driver_license);
    expect(v.passport).toMatch(/^5\d{8}$/);
    expect(v.nino).toMatch(/^[A-Z]{2} \d{2} \d{2} \d{2} [A-D]$/);
    expect(isValidUkNino(v.nino ?? '')).toBe(true);

    // Card: dashes from the placeholder mask, Luhn-valid, brand prefix matches the persona brand.
    expect(v.en_card_number).toMatch(/^\d{4}-\d{4}-\d{4}-\d{4}$/);
    expect(isValidLuhn(v.en_card_number ?? '')).toBe(true);
    const digits = (v.en_card_number ?? '').replace(/-/g, '');
    expect(digits.startsWith('411111') || digits.startsWith('555555')).toBe(true);
    expect(v.en_card_holder).toBe(`${v.en_first_name} ${v.en_last_name}`);
    expect(v.card_holder).toBe(v.en_card_holder);
    // RU card number field has placeholder "0000 0000 0000 0000" and maxlength 19: spaces, same card as EN.
    expect(v.card_number).toMatch(/^\d{4} \d{4} \d{4} \d{4}$/);
    expect((v.card_number ?? '').replace(/ /g, '')).toBe(digits);

    // Routing (ABA checksum) and bank account: coherent in both places.
    expect(v.en_routing).toMatch(/^\d{9}$/);
    expect(isValidRouting(v.en_routing ?? '')).toBe(true);
    expect(v.routing_number).toBe(v.en_routing);
    expect(v.en_bank_account).toMatch(/^\d{10,12}$/);
    expect(v.bank_account).toBe(v.en_bank_account);
    expect(v.iban).toMatch(/^GB\d{2}NWBK\d{14}$/);
    expect(isValidIban(v.iban ?? '')).toBe(true);
    expect(isValidSwift(v.swift ?? '')).toBe(true);

    const state = await readDemoState(demo);
    expect(state.submitAttempts).toBe(0);
    expect(state.paymentSubmitAttempts).toBe(0);
    expect(state.enSubmitAttempts).toBe(0);
    expect(state.captchaCheckbox).toBe(false);

    const rows = await reportRows(popup);
    for (const label of ['ИНН', 'СНИЛС', 'ОГРН']) {
      const row = rowByLabel(rows, label);
      expect(row?.status, label).toBe('Пропущено');
      expect(row?.reason, label).toBe('В выбранном профиле нет данных для этого типа поля');
    }
    expect(rowByLabel(rows, 'Номер социального страхования (SSN)')?.status).toBe('Заполнено');
    expect(rowByLabel(rows, 'Маршрутный номер (ABA routing)')?.status).toBe('Заполнено');

    await popup.close();
    await demo.bringToFront();
    await demo.locator('#en-title').scrollIntoViewIfNeeded();
    await demo.evaluate(() => window.scrollBy(0, -12));
    await demo.screenshot({ path: `${SCREENSHOTS}/demo-en-profile.png` });
    await demo.close();
  });

  test('all-fields fixture: autocomplete off, EN fills SSN and label-based DOB selects; RU skips SSN with profile_missing', async () => {
    const fixture = await openDemo(session, `${FIXTURES_URL}roboform-all-fields.html`);
    const popup = await openPopupForDemo(session, `${FIXTURES_URL}roboform-all-fields.html`);

    // Inputs have no autocomplete attributes: everything is classified from captions and name attributes only.
    const noAutocomplete = await fixture.evaluate(() =>
      Array.from(document.querySelectorAll('#all-fields-form input, #all-fields-form select')).every((el) => !el.hasAttribute('autocomplete')),
    );
    expect(noAutocomplete).toBe(true);

    // ---- EN profile ----
    await fillViaPopup(popup, 'en-valid', 'e2e-robo-en');
    const en = await valuesOf(fixture, [
      '01___title', '02frstname', '03middle_i', '04lastname', '04fullname', '05_company', '06position',
      '10address1', '11address2', '13adr_city', '14adrstate', '15_country', '16addr_zip', '20homephon', '24emailadr', '30_user_id', '31password',
      '40cc__type', '41ccnumber', '43cvc', '42ccexp_mm', '43ccexp_yy', '44cc_uname', '45ccissuer', '46cccstsvc', '60pers_sex', '61pers_ssn', '62driv_lic',
      '66mm', '67dd', '68yy', '66pers_age', '67birth_pl', '68__income', '71__custom', '72__commnt',
    ]);
    expect(en['01___title']).toBe('Ms.');
    expect(en['02frstname']).toMatch(/^[A-Z][a-z]+$/);
    expect(en['03middle_i']).toMatch(/^[A-Z]\.$/);
    expect(en['04lastname']).toMatch(/^[A-Z][a-z]+$/);
    expect(en['04fullname']).toMatch(new RegExp(`^${en['02frstname']} \\S+ ${en['04lastname']}$`));
    expect(en['05_company']).not.toBe('');
    expect(en['06position']).not.toBe('');
    expect(en['10address1']).toMatch(/^\d{1,4} [A-Za-z ]+$/);
    expect(en['11address2']).toMatch(/^Apt \d+$/);
    expect(en['13adr_city']).toMatch(/^[A-Z][A-Za-z ]+$/);
    expect(en['14adrstate']).toMatch(/^[A-Z][a-z]+( [A-Z][a-z]+)?$/);
    expect(en['15_country']).toBe('United States');
    expect(en['16addr_zip']).toMatch(/^\d{5}$/);
    expect(en['20homephon']).toMatch(/^\+1 \(\d{3}\) 555-01\d{2}$/);
    expect(en['24emailadr']).toMatch(/@(example\.(com|org|net)|mail\.example|test\.example)$/);
    expect(en['30_user_id']).not.toBe('');
    expect((en['31password'] ?? '').length).toBeGreaterThanOrEqual(12);
    expect(en['61pers_ssn']).toMatch(/^\d{3}-\d{2}-\d{4}$/);
    expect(isValidSsnFormat(en['61pers_ssn'] ?? '')).toBe(true);
    expect(en['60pers_sex']).toMatch(/^(Male|Female)$/);
    expect(en['62driv_lic']).toMatch(/^[ADNX]\d{7}$/);
    expect(en['67birth_pl']).toBe(en['13adr_city']);

    // Card: "Visa (Preferred)" / "Master Card" options are matched semantically, never the placeholder option.
    const cardBrand = en['40cc__type'] === '9' ? 'Visa' : en['40cc__type'] === '6' ? 'MasterCard' : '';
    expect(cardBrand).not.toBe('');
    expect(en['41ccnumber']).toMatch(/^(411111|555555)\d{10}$/);
    expect((en['41ccnumber'] ?? '').startsWith(cardBrand === 'Visa' ? '411111' : '555555')).toBe(true);
    expect(isValidLuhn(en['41ccnumber'] ?? '')).toBe(true);
    expect(en['43cvc']).toMatch(/^\d{3}$/);
    expect(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']).toContain(en['42ccexp_mm']);
    expect(en['43ccexp_yy']).toMatch(/^20(2[7-9]|3[0-9])$/);
    expect(en['44cc_uname']).toBe(`${en['02frstname']} ${en['04lastname']}`);
    expect(en['45ccissuer']).toMatch(/^[A-Z][A-Za-z ]+$/);
    expect(en['46cccstsvc']).toMatch(/^1-800-555-01\d{2}$/);

    // Date Of Birth selects: month names (Jan..Dec), day numbers and the four-digit year list built by the page script.
    expect(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']).toContain(en['66mm']);
    const dobUi = await fixture.evaluate(() => {
      const read = (name: string) => {
        const select = document.querySelector(`select[name="${name}"]`) as HTMLSelectElement;
        return { value: select.value, text: select.selectedOptions[0]?.textContent?.trim() ?? '' };
      };
      return { month: read('66mm'), day: read('67dd'), year: read('68yy') };
    });
    expect(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']).toContain(dobUi.month.text);
    expect(Number(en['67dd'])).toBeGreaterThanOrEqual(1);
    expect(Number(en['67dd'])).toBeLessThanOrEqual(31);
    expect(en['68yy']).toMatch(/^(19[6-9]\d|200[0-5])$/);
    expect(dobUi.year.text).toBe(en['68yy']);
    expect(dobUi.year.value).toBe(en['68yy']);
    expect(Number(en['66pers_age'])).toBeGreaterThanOrEqual(18);
    expect(Number(en['66pers_age'])).toBeLessThanOrEqual(66);
    expect(en['68__income']).toMatch(/^\d+$/);
    expect(en['71__custom']).not.toBe('');
    expect(en['72__commnt']).not.toBe('');

    // ---- RU profile on the same page: SSN is skipped honestly, card type is matched by brand text ----
    await resetFixture(fixture, 'all-fields-form');
    await fillViaPopup(popup, 'ru-valid', 'e2e-robo-ru');
    const ru = await valuesOf(fixture, ['61pers_ssn', '02frstname', '15_country', '40cc__type', '41ccnumber', '60pers_sex', '44cc_uname']);
    expect(ru['61pers_ssn']).toBe('');
    expect(ru['02frstname']).toMatch(/^[А-ЯЁ][а-яё]+$/);
    expect(ru['15_country']).toBe('Россия');
    expect(['9', '6']).toContain(ru['40cc__type']);
    expect(ru['41ccnumber']).toMatch(/^(411111|555555)\d{10}$/);
    expect(isValidLuhn(ru['41ccnumber'] ?? '')).toBe(true);
    expect(ru['44cc_uname']).toMatch(/^[A-Z]+ [A-Z]+$/);
    expect(ru['60pers_sex']).toMatch(/^(Мужской|Женский)$/);
    const ruRows = await reportRows(popup);
    const ssnRow = ruRows.find((row) => row.label === 'Social Security Number');
    expect(ssnRow?.status).toBe('Пропущено');
    expect(ssnRow?.meta).toBe('тип: ssn');
    expect(ssnRow?.reason).toBe('В выбранном профиле нет данных для этого типа поля');
    const yearRow = ruRows.find((row) => row.label === 'Date Of Birth' && row.meta === 'тип: birthYear');
    expect(yearRow?.status).toBe('Заполнено');
    const ruDob = await valuesOf(fixture, ['66mm', '67dd', '68yy']);
    expect(ruDob['66mm']).toMatch(/^(?:[1-9]|1[0-2])$/);
    expect(ruDob['67dd']).toMatch(/^(?:[1-9]|[12]\d|3[01])$/);
    expect(ruDob['68yy']).toMatch(/^(19[6-9]\d|200[0-5])$/);

    // No generated value leaks into the report; nothing was submitted on the fixture.
    const reportText = (await popup.locator('[data-testid="report"]').innerText()).toLowerCase();
    expect(reportText).not.toContain((en['61pers_ssn'] ?? '').toLowerCase());
    expect(reportText).not.toContain((en['41ccnumber'] ?? '').toLowerCase());
    expect(await fixtureAttempts(fixture)).toBe(0);
    expect(await fixture.evaluate(() => document.body.dataset.submitted ?? '')).toBe('');

    await popup.close();
    await fixture.close();
  });

  test('Mozilla-style fixtures: card forms, selects by text/value attributes, autocomplete-all token page', async () => {
    // ---- basic_cc.html: labels wrap plain inputs with autocomplete tokens ----
    const basic = await openDemo(session, `${FIXTURES_URL}basic_cc.html`);
    const popup = await openPopupForDemo(session, `${FIXTURES_URL}basic_cc.html`);
    await fillViaPopup(popup, 'en-valid', 'e2e-cc-basic');
    const basicValues = await valuesOf(basic, ['cc-name', 'cc-number', 'cc-exp-month', 'cc-exp-year', 'cc-csc']);
    expect(basicValues['cc-name']).toMatch(/^[A-Za-z]+ [A-Za-z]+$/);
    expect(basicValues['cc-number']).toMatch(/^(411111|555555)\d{10}$/);
    expect(isValidLuhn(basicValues['cc-number'] ?? '')).toBe(true);
    expect(basicValues['cc-exp-month']).toMatch(/^(0[1-9]|1[0-2])$/);
    expect(basicValues['cc-exp-year']).toMatch(/^20(2[7-9]|3\d)$/);
    expect(basicValues['cc-csc']).toMatch(/^\d{3}$/);
    const basicRows = await reportRows(popup);
    expect(basicRows.map((row) => row.meta)).toEqual([
      'тип: ccName', 'тип: ccNumber', 'тип: ccExpMonth', 'тип: ccExpYear', 'тип: ccCsc',
    ]);
    expect(basicRows.every((row) => row.status === 'Заполнено')).toBe(true);
    expect(await fixtureAttempts(basic)).toBe(0);
    await popup.close();
    await basic.close();

    // ---- basic_cc_2.html: table captions, selects with two-digit value attributes (24..35) and four-digit texts ----
    const table = await openDemo(session, `${FIXTURES_URL}basic_cc_2.html`);
    const popup2 = await openPopupForDemo(session, `${FIXTURES_URL}basic_cc_2.html`);
    await fillViaPopup(popup2, 'en-valid', 'e2e-cc-table');
    const tableValues = await valuesOf(table, ['cc-name', 'cc-csc', 'cc-number', 'cc_exp_month', 'cc_exp_year']);
    expect(tableValues['cc-name']).toMatch(/^[A-Za-z]+ [A-Za-z]+$/);
    expect(isValidLuhn(tableValues['cc-number'] ?? '')).toBe(true);
    expect(tableValues['cc-csc']).toMatch(/^\d{3}$/);
    expect(tableValues.cc_exp_month).toMatch(/^(?:[1-9]|1[0-2])$/);
    // The option must correspond to the persona expiry year: value attribute "27" ↔ visible text "2027".
    const exp = await table.evaluate(() => {
      const select = document.querySelector('select[name="cc_exp_year"]') as HTMLSelectElement;
      const month = document.querySelector('select[name="cc_exp_month"]') as HTMLSelectElement;
      return {
        yearValue: select.value,
        yearText: select.selectedOptions[0]?.textContent?.trim() ?? '',
        monthValue: month.value,
        monthText: month.selectedOptions[0]?.textContent?.trim() ?? '',
      };
    });
    expect(exp.yearValue).toHaveLength(2);
    expect(exp.yearText).toBe(`20${exp.yearValue}`);
    expect(Number(exp.yearText)).toBeGreaterThanOrEqual(new Date().getFullYear() + 1);
    expect(Number(exp.yearText)).toBeLessThanOrEqual(new Date().getFullYear() + 4);
    expect(exp.monthText).toBe(String(Number(exp.monthValue)).padStart(2, '0'));
    const tableRows = await reportRows(popup2);
    expect(tableRows.map((row) => row.label)).toEqual(['Card Holder Name', 'Security Code', 'Card Number', 'Expiry Date', 'Expiry Date']);
    expect(tableRows.every((row) => row.status === 'Заполнено')).toBe(true);
    expect(await fixtureAttempts(table)).toBe(0);
    await popup2.close();
    await table.close();

    // ---- layout_cc.html: the same persona card is filled into both the Small and Large forms ----
    const layout = await openDemo(session, `${FIXTURES_URL}layout_cc.html`);
    const popup3 = await openPopupForDemo(session, `${FIXTURES_URL}layout_cc.html`);
    await fillViaPopup(popup3, 'en-valid', 'e2e-cc-layout');
    const both = await layout.evaluate(() => {
      const read = (formId: string) => {
        const form = document.getElementById(formId) as HTMLFormElement;
        return Array.from(form.querySelectorAll('input')).map((input) => input.value);
      };
      return { small: read('small-cc-form'), large: read('large-cc-form') };
    });
    expect(both.small).toHaveLength(5);
    expect(both.small).toEqual(both.large);
    expect(isValidLuhn(both.small[1] ?? '')).toBe(true);
    expect(await fixtureAttempts(layout)).toBe(0);
    await popup3.close();
    await layout.close();

    // ---- autocomplete-all.html: every token maps to its data type; persona values are coherent across forms ----
    const all = await openDemo(session, `${FIXTURES_URL}autocomplete-all.html`);
    const popup4 = await openPopupForDemo(session, `${FIXTURES_URL}autocomplete-all.html`);
    await fillViaPopup(popup4, 'en-valid', 'e2e-autocomplete-all');
    const a = await valuesOf(all, [
      'ac_given_name', 'ac_additional_name', 'ac_family_name', 'ac_name', 'ac_organization', 'ac_street_address',
      'ac_address_line1', 'ac_address_line2', 'ac_address_line3', 'ac_address_level3', 'ac_address_level2', 'ac_address_level1',
      'ac_postal_code', 'ac_country', 'ac_country_name', 'ac_email', 'ac_tel', 'ac_tel_country_code', 'ac_tel_national',
      'ac_tel_area_code', 'ac_tel_local', 'ac_tel_local_prefix', 'ac_tel_local_suffix',
      'ac_cc_name', 'ac_cc_given_name', 'ac_cc_additional_name', 'ac_cc_family_name', 'ac_cc_number', 'ac_cc_exp_month',
      'ac_cc_exp_year', 'ac_cc_exp', 'ac_cc_csc', 'ac_cc_type', 'ac_login_username', 'ac_login_password', 'ac_reg_username', 'ac_reg_password',
    ]);
    expect(a.ac_given_name).toMatch(/^[A-Z][a-z]+$/);
    expect(a.ac_family_name).toMatch(/^[A-Z][a-z]+$/);
    expect(a.ac_additional_name).toMatch(/^[A-Z][a-z]+$/);
    expect(a.ac_name).toBe(`${a.ac_given_name} ${a.ac_additional_name} ${a.ac_family_name}`);
    expect(a.ac_organization).not.toBe('');
    expect(a.ac_address_line1).toMatch(/^\d{1,4} [A-Za-z ]+$/);
    expect(a.ac_address_line2).toMatch(/^Apt \d+$/);
    expect(a.ac_address_line3).toMatch(/^Unit \d+$/);
    expect(a.ac_address_level3).toBe('County');
    expect(a.ac_street_address).toBe(`${a.ac_address_line1}, ${a.ac_address_line2}, ${a.ac_address_level2}, ${a.ac_address_level1} ${a.ac_postal_code}`);
    expect(a.ac_postal_code).toMatch(/^\d{5}$/);
    expect(a.ac_country).toBe('US');
    expect(a.ac_country_name).toBe('United States');
    expect(a.ac_email).toMatch(/@(example\.(com|org|net)|mail\.example|test\.example)$/);
    expect(a.ac_tel).toMatch(/^\+1 \(\d{3}\) 555-01\d{2}$/);
    expect(a.ac_tel_country_code).toBe('+1');
    expect(a.ac_tel_area_code).toMatch(/^\d{3}$/);
    expect(a.ac_tel_local_prefix).toBe('555');
    expect(a.ac_tel_local_suffix).toMatch(/^01\d{2}$/);
    expect(a.ac_tel_national).toBe(`(${a.ac_tel_area_code}) 555-${a.ac_tel_local_suffix}`);
    expect(a.ac_tel_local).toBe(`555-${a.ac_tel_local_suffix}`);
    expect(a.ac_tel).toBe(`+1 ${a.ac_tel_national}`);
    expect(a.ac_cc_given_name).toBe(a.ac_given_name);
    expect(a.ac_cc_family_name).toBe(a.ac_family_name);
    expect(a.ac_cc_additional_name).toBe(a.ac_additional_name);
    expect(a.ac_cc_name).toBe(`${a.ac_cc_given_name} ${a.ac_cc_family_name}`);
    expect(a.ac_cc_number).toMatch(/^(411111|555555)\d{10}$/);
    expect(isValidLuhn(a.ac_cc_number ?? '')).toBe(true);
    expect(a.ac_cc_type).toBe(a.ac_cc_number?.startsWith('411111') ? 'Visa' : 'MasterCard');
    expect(a.ac_cc_exp_month).toMatch(/^(0[1-9]|1[0-2])$/);
    expect(a.ac_cc_exp_year).toMatch(/^20(2[7-9]|3\d)$/);
    expect(a.ac_cc_exp).toBe(`${a.ac_cc_exp_month}/${a.ac_cc_exp_year?.slice(-2)}`);
    expect(a.ac_cc_csc).toMatch(/^\d{3}$/);
    expect(a.ac_login_username).toBe(a.ac_reg_username);
    expect(a.ac_login_username).not.toBe('');
    expect((a.ac_login_password ?? '').length).toBeGreaterThanOrEqual(12);
    expect((a.ac_reg_password ?? '').length).toBeGreaterThanOrEqual(12);
    expect(a.ac_reg_password).not.toBe(a.ac_login_password);

    const allRows = await reportRows(popup4);
    expect(allRows).toHaveLength(37);
    expect(allRows.every((row) => row.status === 'Заполнено'), JSON.stringify(allRows.filter((row) => row.status !== 'Заполнено'))).toBe(true);
    const types = new Map(allRows.map((row) => [row.label, row.meta]));
    expect(types.get('given-name:')).toBe('тип: firstName');
    expect(types.get('additional-name:')).toBe('тип: middleName');
    expect(types.get('family-name:')).toBe('тип: lastName');
    expect(types.get('name:')).toBe('тип: fullName');
    expect(types.get('organization:')).toBe('тип: organization');
    expect(types.get('street-address:')).toBe('тип: address');
    expect(types.get('address-line1:')).toBe('тип: addressLine1');
    expect(types.get('address-line2:')).toBe('тип: addressLine2');
    expect(types.get('address-line3:')).toBe('тип: addressLine3');
    expect(types.get('address-level3:')).toBe('тип: addressLevel3');
    expect(types.get('address-level2:')).toBe('тип: city');
    expect(types.get('address-level1:')).toBe('тип: addressLevel1');
    expect(types.get('postal-code:')).toBe('тип: postalCode');
    expect(types.get('country (abbr.):')).toBe('тип: country');
    expect(types.get('country-name:')).toBe('тип: countryName');
    expect(types.get('email:')).toBe('тип: email');
    expect(types.get('tel:')).toBe('тип: phone');
    expect(types.get('tel-country-code:')).toBe('тип: telCountryCode');
    expect(types.get('tel-national:')).toBe('тип: telNational');
    expect(types.get('tel-area-code:')).toBe('тип: telAreaCode');
    expect(types.get('tel-local:')).toBe('тип: telLocal');
    expect(types.get('tel-local-prefix:')).toBe('тип: telLocalPrefix');
    expect(types.get('tel-local-suffix:')).toBe('тип: telLocalSuffix');
    expect(types.get('cc-name:')).toBe('тип: ccName');
    expect(types.get('cc-given-name:')).toBe('тип: ccGivenName');
    expect(types.get('cc-additional-name:')).toBe('тип: ccAdditionalName');
    expect(types.get('cc-family-name:')).toBe('тип: ccFamilyName');
    expect(types.get('cc-number:')).toBe('тип: ccNumber');
    expect(types.get('cc-exp-month:')).toBe('тип: ccExpMonth');
    expect(types.get('cc-exp-year:')).toBe('тип: ccExpYear');
    expect(types.get('cc-exp:')).toBe('тип: ccExp');
    expect(types.get('cc-csc:')).toBe('тип: ccCsc');
    expect(types.get('cc-type:')).toBe('тип: ccType');
    expect(types.get('username:')).toBe('тип: login');
    expect(types.get('current-password:')).toBe('тип: password');
    expect(types.get('new-password:')).toBe('тип: password');
    expect(await fixtureAttempts(all)).toBe(0);
    await popup4.close();
    await all.close();
  });

  test('context-menu flow on an unconfirmed domain shows the on-page overlay and fills only after the click', async () => {
    // Start from an unconfirmed state for 127.0.0.1.
    await session.serviceWorker.evaluate(async () => {
      const raw = await chrome.storage.local.get('dummydeck:settings');
      const settings = raw['dummydeck:settings'] as { confirmedDomains: Record<string, number> } | undefined;
      if (settings) {
        settings.confirmedDomains = {};
        await chrome.storage.local.set({ 'dummydeck:settings': settings });
      }
      await chrome.storage.local.remove('dummydeck:lastReport');
      await chrome.storage.session.remove('dummydeck:sessionReport');
    });
    const demo = await openDemo(session);
    const tabId = await tabIdForUrl(session, DEMO_URL);
    expect(tabId).not.toBeNull();

    const response = (await fillTabViaWorker(session, tabId as number, { profileId: 'menu', seed: 'menu', origin: 'menu' })) as { ok: boolean; kind?: string };
    expect(response).toMatchObject({ ok: true, kind: 'pending' });

    const overlay = demo.locator('[data-dummydeck-ui]');
    await expect(overlay).toHaveCount(1);
    const overlayText = await demo.evaluate(() => document.querySelector('[data-dummydeck-ui]')?.shadowRoot?.textContent ?? '');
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
    const settings = await readStorage<{ confirmedDomains: Record<string, number> }>(session, 'dummydeck:settings');
    expect(Object.keys(settings?.confirmedDomains ?? {})).toEqual(['127.0.0.1']);
    await expect
      .poll(async () =>
        session.serviceWorker.evaluate(async () => {
          const raw = await chrome.storage.session.get('dummydeck:sessionReport');
          return Boolean(raw['dummydeck:sessionReport']);
        }),
      )
      .toBe(true);
    const sessionReport = await session.serviceWorker.evaluate(async () => {
      const raw = await chrome.storage.session.get('dummydeck:sessionReport');
      return raw['dummydeck:sessionReport'] as FillReport;
    });
    expect(sessionReport.counts.filled).toBeGreaterThan(10);
    expect(JSON.stringify(sessionReport)).not.toContain(state.email);
    await demo.close();
  });

  test('dry-run preview, time/month/range/color inputs and "clear filled" work end to end', async () => {
    const demo = await openDemo(session);
    await demo.evaluate(() => {
      const form = document.createElement('form');
      form.id = 'extra-fields';
      form.innerHTML = [
        '<label>Время визита <input name="visit_time" type="time" /></label>',
        '<label>Месяц начала <input name="start_month" type="month" /></label>',
        '<label>Громкость <input name="volume" type="range" min="10" max="20" /></label>',
        '<label>Цвет <input name="favorite_color" type="color" /></label>',
      ].join('');
      document.body.appendChild(form);
    });
    await session.serviceWorker.evaluate(async () => {
      const raw = await chrome.storage.local.get('dummydeck:settings');
      const settings = raw['dummydeck:settings'] as { confirmedDomains: Record<string, number> } | undefined;
      if (settings) {
        settings.confirmedDomains = { '127.0.0.1': 1 };
        await chrome.storage.local.set({ 'dummydeck:settings': settings });
      }
      await chrome.storage.local.remove('dummydeck:lastReport');
    });
    const extraValues = () => demo.evaluate(() => {
      const read = (name: string) => (document.querySelector(`[name="${name}"]`) as HTMLInputElement).value;
      return { time: read('visit_time'), month: read('start_month'), range: read('volume'), color: read('favorite_color'), email: read('email') };
    });
    const popup = await openPopupForDemo(session);
    await expect(popup.locator('[data-testid="form"]')).toBeVisible();

    // Dry-run: planned report, nothing written to the page or saved as the last report.
    await popup.locator('[data-testid="preview"]').click();
    await expect(popup.locator('[data-testid="dry-run-notice"]')).toBeVisible({ timeout: 20_000 });
    await expect(popup.locator('[data-testid="report-summary"]')).toContainText('Будет заполнено');
    const before = await extraValues();
    expect(before).toEqual({ time: '', month: '', range: '15', color: '#000000', email: '' });
    await expect.poll(async () => session.serviceWorker.evaluate(async () => {
      const raw = await chrome.storage.local.get('dummydeck:lastReport');
      return Boolean(raw['dummydeck:lastReport']);
    })).toBe(false);

    // Real fill writes valid native values, including the four new input types.
    const fill = popup.locator('[data-testid="fill"]');
    await fill.click();
    await expect(fill).toBeDisabled({ timeout: 5000 });
    await expect(fill).toBeEnabled({ timeout: 20_000 });
    await expect(popup.locator('[data-testid="report"]')).toContainText('Заполнено:', { timeout: 20_000 });
    const filled = await extraValues();
    expect(filled.time).toMatch(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
    expect(filled.month).toMatch(/^\d{4}-(?:0[1-9]|1[0-2])$/);
    expect(Number(filled.range)).toBeGreaterThanOrEqual(10);
    expect(Number(filled.range)).toBeLessThanOrEqual(20);
    expect(filled.color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(filled.email).not.toBe('');

    // "Очистить заполненное" clears only what the last fill wrote and leaves the page intact.
    await popup.locator('[data-testid="clear-filled"]').click();
    await expect(popup.locator('[data-testid="report"]')).toContainText('Очищено полей', { timeout: 10_000 });
    const cleared = await extraValues();
    expect(cleared).toEqual({ time: '', month: '', range: '10', color: '#000000', email: '' });
    const state = await readDemoState(demo);
    expect(state.submitAttempts).toBe(0);
    await popup.close();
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
