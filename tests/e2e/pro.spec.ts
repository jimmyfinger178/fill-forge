// Pro and rules e2e scenarios: field picker, user rules, license/trial, rule sets,
// import/export and report export. Runs against the same unpacked build as fill.spec.ts.
import { test, expect, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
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

const STORE_SCREENSHOTS = 'store-assets/screenshots';
const PICKER_HOST = '[data-dummydeck-ui="picker"]';
const RULE_VALUE = 'Значение для теста <b>1</b>';
const DEMO_KEY =
  'DD1-eyJ2IjoxLCJpZCI6ImRlbW8tMjAyNi1wdWJsaWMiLCJlZGl0aW9uIjoiZGVtbyIsIm5hbWUiOiJEdW1teSBEZWNrIERlbW8iLCJzZWF0cyI6MSwiaWF0IjoxNzk3NzA4Mjc1LCJleHAiOjE5MjQ5OTE5OTl9.F8X-g_MqTCkkD-RLd5pVJjU8n6MzY1lhe-r3GnvHOoteShrJez2772nDjyUHYe44_yHN_dRg_7kklREP4mQtqg';
const PRO_GATE = 'Доступно в Pro — активируйте ключ или начните пробный период.';

interface StoredRule {
  fieldKey: string;
  selector?: string;
  label: string;
  mode: string;
  generatorId?: string;
  value?: string;
  enabled: boolean;
}

interface StoredSettings {
  confirmedDomains?: Record<string, number>;
  rules?: Record<string, StoredRule[]>;
  ruleSets?: Record<string, Array<{ id: string; name: string; rules: StoredRule[] }>>;
  activeSetId?: Record<string, string>;
  license?: { edition?: string; exp?: number; payload?: { id?: string; exp?: number; seats?: number } } | null;
  trialStartedAt?: number | null;
}

function picker(demo: Page) {
  return demo.locator(PICKER_HOST);
}

/** Reads picker shadow DOM state: hint text, toast, guard note and save button state. */
async function pickerState(
  demo: Page,
): Promise<{ hint: string; hintShown: boolean; toast: string; guard: string; guardShown: boolean; saveDisabled: boolean | null }> {
  return demo.evaluate(() => {
    const host = document.querySelector('[data-dummydeck-ui="picker"]') as HTMLElement | null;
    const root = host?.shadowRoot ?? null;
    const hintBar = root?.querySelector('div[role="status"]') as HTMLElement | null;
    const hint = hintBar?.querySelector('span')?.textContent ?? '';
    const statuses = Array.from(root?.querySelectorAll('div[role="status"]') ?? []).map((node) => (node.textContent ?? '').trim());
    const guard = root?.querySelector('form div[role="status"]') as HTMLElement | null;
    const save = root?.querySelector('form button[type="submit"]') as HTMLButtonElement | null;
    return {
      hint,
      hintShown: Boolean(hintBar && hintBar.style.display !== 'none'),
      toast: statuses.find((text) => text.startsWith('Правило для поля')) ?? '',
      guard: guard?.textContent ?? '',
      guardShown: Boolean(guard && guard.style.display !== 'none'),
      saveDisabled: save ? save.disabled : null,
    };
  });
}

/** Current DOM values (assertions only) of the named form controls. */
async function valuesOf(page: Page, names: readonly string[]): Promise<Record<string, string>> {
  return page.evaluate((list) => {
    const out: Record<string, string> = {};
    for (const name of list) {
      const el = document.querySelector(`[name="${name}"]`) as HTMLInputElement | HTMLSelectElement | null;
      out[name] = el ? el.value : '';
    }
    return out;
  }, names);
}

/** Selects the profile, types the seed, clicks fill and waits for THIS run's report. */
async function fillViaPopup(popup: Page, profileId: string, seed: string): Promise<void> {
  await popup.bringToFront();
  const confirm = popup.locator('[data-testid="confirm-fill"]');
  const profileSelect = popup.locator('[data-testid="profile-select"]');
  await expect(popup.locator('[data-testid="form"], [data-testid="confirm-card"]').first()).toBeVisible({ timeout: 15_000 });
  await popup.locator('[data-testid="seed-input"], [data-testid="confirm-fill"]').first().waitFor({ state: 'visible' });
  if (await confirm.isVisible()) {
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
  await expect(popup.locator('[data-testid="report"]')).toContainText(`Seed: ${seed} ·`);
  await expect(popup.locator('[data-testid="error"]')).toHaveCount(0);
}

interface ReportRow {
  label: string;
  meta: string;
  reason: string;
  status: string;
}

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

/** Replaces URL.createObjectURL and anchor clicks so exports stay in memory. */
async function patchDownloads(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __ffBlobs: Blob[]; __ffNames: string[] };
    w.__ffBlobs = [];
    w.__ffNames = [];
    (URL as unknown as { createObjectURL: (obj: Blob) => string }).createObjectURL = (obj: Blob) => {
      w.__ffBlobs.push(obj);
      return `blob:ff-${w.__ffBlobs.length}`;
    };
    (URL as unknown as { revokeObjectURL: (url: string) => void }).revokeObjectURL = () => undefined;
    (HTMLAnchorElement.prototype as unknown as { click: () => void }).click = function (this: HTMLAnchorElement) {
      w.__ffNames.push(this.download);
    };
  });
}

async function readDownload(page: Page, index: number): Promise<{ name: string; text: string; bom: boolean } | null> {
  return page.evaluate(async (i) => {
    const w = window as unknown as { __ffBlobs: Blob[]; __ffNames: string[] };
    const blob = w.__ffBlobs[i];
    if (!blob) return null;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return {
      name: w.__ffNames[i] ?? '',
      // Blob.text() strips the BOM, so inspect the raw bytes for the UTF-8 signature.
      bom: bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf,
      text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes),
    };
  }, index);
}

async function readSessionReport(session: ExtensionSession): Promise<unknown> {
  return session.serviceWorker.evaluate(async () => {
    const raw = await chrome.storage.session.get('dummydeck:sessionReport');
    return raw['dummydeck:sessionReport'] ?? null;
  });
}

/** Starts the picker from the popup and waits until the popup tab is closed. */
async function startPicker(session: ExtensionSession, demo: Page): Promise<Page> {
  const popup = await openPopupForDemo(session);
  await popup.locator('[data-testid="pick-field"]').click();
  await expect.poll(() => popup.isClosed(), { timeout: 10_000 }).toBe(true);
  await demo.bringToFront();
  await expect(picker(demo)).toHaveCount(1, { timeout: 10_000 });
  return popup;
}

/** Opens the rule panel for the demo edge-case field (label «Поле без подсказок»). */
async function openMysteryField(demo: Page): Promise<void> {
  const field = demo.locator('[name="mystery_field"]');
  await field.scrollIntoViewIfNeeded();
  await field.click();
  await expect(picker(demo).locator('[role="dialog"]')).toBeVisible();
}

async function pageShot(page: Page, name: string): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${STORE_SCREENSHOTS}/${name}.png` });
}

/** Renders the popup page into a 1280x800 canvas (centered 392px column) for the store listing. */
async function popupCanvasShot(popup: Page, name: string, scrollTo?: string): Promise<void> {
  await popup.bringToFront();
  await popup.setViewportSize({ width: 1280, height: 800 });
  await popup.addStyleTag({
    content:
      'html{background:#e3e8f1} body{width:392px !important;margin:0 auto !important;max-height:none !important;min-height:800px !important;box-shadow:0 12px 48px rgba(15,23,42,.18)}',
  });
  if (scrollTo) {
    await popup.evaluate((selector) => document.querySelector(selector)?.scrollIntoView({ block: 'start' }), scrollTo);
  } else {
    await popup.evaluate(() => window.scrollTo(0, 0));
  }
  await popup.screenshot({ path: `${STORE_SCREENSHOTS}/${name}.png` });
}

test.describe.configure({ mode: 'serial' });

test.describe('Dummy Deck Pro: picker, rules, license and paid features', () => {
  let session: ExtensionSession;

  test.beforeAll(async () => {
    await mkdir(STORE_SCREENSHOTS, { recursive: true });
    session = await launchWithExtension();
  });

  test.afterAll(async () => {
    await session.close();
  });

  test('picker: works before domain confirmation, hints, guards, Esc and cancel', async () => {
    const demo = await openDemo(session);
    await pageShot(demo, '01-demo-before');
    const popup = await openPopupForDemo(session);

    // The picker is available before the domain is confirmed; fill is not.
    await expect(popup.locator('[data-testid="confirm-card"]')).toBeVisible();
    await expect(popup.locator('[data-testid="fill"]')).toHaveCount(0);
    await expect(popup.locator('[data-testid="pick-field"]')).toBeVisible();

    await popup.locator('[data-testid="pick-field"]').click();
    await expect.poll(() => popup.isClosed(), { timeout: 10_000 }).toBe(true);

    await demo.bringToFront();
    await expect(picker(demo)).toHaveCount(1, { timeout: 10_000 });
    await expect.poll(async () => (await pickerState(demo)).hint).toContain('Кликните по полю на странице, чтобы создать правило. Esc — отмена.');

    // A click on a non-field element only explains what to do.
    await demo.locator('#edge-title').click();
    await expect.poll(async () => (await pickerState(demo)).hint).toContain('Это не поле формы.');

    // Page buttons are intercepted while picking: nothing is submitted.
    const before = await demo.evaluate(() => ({
      attempts: (window as unknown as { __dummyDeckDemo?: { submitAttempts: number } }).__dummyDeckDemo?.submitAttempts ?? -1,
      clicked: document.body.dataset.submitClicked ?? '',
    }));
    const submit = demo.locator('#submit-button');
    await submit.scrollIntoViewIfNeeded();
    await submit.click();
    const after = await demo.evaluate(() => ({
      attempts: (window as unknown as { __dummyDeckDemo?: { submitAttempts: number } }).__dummyDeckDemo?.submitAttempts ?? -1,
      clicked: document.body.dataset.submitClicked ?? '',
    }));
    expect(after.attempts).toBe(before.attempts);
    expect(after.clicked).toBe(before.clicked);

    // A real field opens the rule panel with its label, stable key and defaults.
    await openMysteryField(demo);
    await expect(picker(demo).locator('#ff-pick-label')).toHaveValue('Поле без подсказок');
    await expect(picker(demo).locator('#ff-pick-mode')).toHaveValue('generator');
    await expect(picker(demo).locator('#ff-pick-value')).toBeDisabled();
    const panelText = await picker(demo).locator('[role="dialog"]').innerText();
    expect(panelText).toContain('127.0.0.1 · d:mystery-field');
    expect(panelText).toContain('Правило для поля');
    const firstGenerator = await picker(demo)
      .locator('#ff-pick-generator')
      .evaluate((select) => (select as HTMLSelectElement).options[0]?.getAttribute('value') ?? '');
    expect(firstGenerator).toBe('ru:firstName');

    await demo.setViewportSize({ width: 1280, height: 800 });
    await demo.screenshot({ path: `${STORE_SCREENSHOTS}/08-picker.png` });

    // Esc closes the panel and returns to picking with the original hint.
    await demo.keyboard.press('Escape');
    await expect(picker(demo).locator('[role="dialog"]')).toBeHidden();
    await expect.poll(async () => (await pickerState(demo)).hintShown).toBe(true);
    await demo.keyboard.press('Escape');
    await expect(picker(demo)).toHaveCount(0);

    // Guarded fields cannot get a rule: the note explains why and saving is blocked.
    await startPicker(session, demo);
    const readonly = demo.locator('[name="email_readonly"]');
    await readonly.scrollIntoViewIfNeeded();
    await readonly.click();
    await expect(picker(demo).locator('[role="dialog"]')).toBeVisible();
    const guarded = await pickerState(demo);
    expect(guarded.guardShown).toBe(true);
    expect(guarded.guard).toContain('Правило не сможет заполнить это поле: Поле доступно только для чтения.');
    expect(guarded.saveDisabled).toBe(true);
    await demo.keyboard.press('Escape');
    await expect(picker(demo).locator('[role="dialog"]')).toBeHidden();
    await demo.keyboard.press('Escape');
    await expect(picker(demo)).toHaveCount(0);

    // Cancel in the hint bar disposes the picker completely.
    await startPicker(session, demo);
    await picker(demo).locator('button', { hasText: 'Отмена' }).first().click();
    await expect(picker(demo)).toHaveCount(0);
    await demo.close();
  });

  test('rules: picker saves generator and fixed rules, popup hides values, fill applies them', async () => {
    // Store screenshot: the on-page confirmation overlay while 127.0.0.1 is still unconfirmed.
    const menuDemo = await openDemo(session);
    const menuTab = await tabIdForUrl(session, DEMO_URL);
    expect(menuTab).not.toBeNull();
    await fillTabViaWorker(session, menuTab as number, { profileId: 'ru-valid', seed: 'menu', origin: 'menu' });
    await expect(menuDemo.locator('[data-dummydeck-ui]')).toHaveCount(1, { timeout: 10_000 });
    const overlayText = await menuDemo.evaluate(() => document.querySelector('[data-dummydeck-ui]')?.shadowRoot?.textContent ?? '');
    expect(overlayText).toContain('ещё не подтверждён');
    expect(overlayText).toContain('Подтвердить и заполнить');
    await pageShot(menuDemo, '05-on-page-confirm');
    await menuDemo.close();

    const demo = await openDemo(session);

    // Generator rule for the unclassified edge-case field.
    await startPicker(session, demo);
    await openMysteryField(demo);
    await picker(demo).locator('#ff-pick-generator').selectOption('ru:email');
    await picker(demo).locator('button', { hasText: 'Сохранить' }).click();
    await expect.poll(async () => (await pickerState(demo)).toast).toContain('Правило для поля «Поле без подсказок» сохранено.');
    await expect(picker(demo)).toHaveCount(0, { timeout: 8000 });

    const afterGenerator = await readStorage<StoredSettings>(session, 'dummydeck:settings');
    const generatorRules = afterGenerator?.rules?.['127.0.0.1'] ?? [];
    expect(generatorRules).toHaveLength(1);
    expect(generatorRules[0]).toMatchObject({
      fieldKey: 'd:mystery-field',
      label: 'Поле без подсказок',
      mode: 'generator',
      generatorId: 'ru:email',
      enabled: true,
      selector: 'input[name="mystery_field"]',
    });

    // The same field can be re-picked: the fixed rule replaces the previous one.
    await startPicker(session, demo);
    await openMysteryField(demo);
    await picker(demo).locator('#ff-pick-mode').selectOption('fixed');
    await picker(demo).locator('#ff-pick-value').fill(RULE_VALUE);
    await picker(demo).locator('button', { hasText: 'Сохранить' }).click();
    await expect(picker(demo)).toHaveCount(0, { timeout: 8000 });

    const afterFixed = await readStorage<StoredSettings>(session, 'dummydeck:settings');
    const fixedRules = afterFixed?.rules?.['127.0.0.1'] ?? [];
    expect(fixedRules).toHaveLength(1);
    expect(fixedRules[0]).toMatchObject({ fieldKey: 'd:mystery-field', mode: 'fixed', value: RULE_VALUE, enabled: true });

    // The popup lists the rule without ever showing the value.
    const popup = await openPopupForDemo(session);
    await popup.locator('[data-testid="toggle-rules"]').click();
    await expect(popup.locator('[data-testid="rule-item"]')).toHaveCount(1);
    const ruleText = await popup.locator('[data-testid="rule-item"]').innerText();
    expect(ruleText).toContain('Поле без подсказок');
    expect(ruleText).toContain('d:mystery-field');
    expect(ruleText).toContain('фиксированное значение');
    expect(ruleText).not.toContain(RULE_VALUE);

    // Filling applies the rule and reports the source without the value.
    await fillViaPopup(popup, 'ru-valid', 'e2e-rules');
    expect((await valuesOf(demo, ['mystery_field'])).mystery_field).toBe(RULE_VALUE);

    const rows = await reportRows(popup);
    const mysteryRow = rowByLabel(rows, 'Поле без подсказок');
    expect(mysteryRow).toBeDefined();
    expect(mysteryRow?.status).toBe('Заполнено');
    expect(mysteryRow?.meta).toBe('источник: правило');
    expect(mysteryRow?.reason).toBe('Значение записано');

    const report = await readStorage<FillReport>(session, 'dummydeck:lastReport');
    const sessionReport = await readSessionReport(session);
    expect(JSON.stringify(report)).not.toContain(RULE_VALUE);
    expect(JSON.stringify(sessionReport)).not.toContain(RULE_VALUE);
    expect(await demo.evaluate(() => (window as unknown as { __dummyDeckDemo?: { submitAttempts: number } }).__dummyDeckDemo?.submitAttempts ?? -1)).toBe(0);

    // Store screenshots: the filled page, the payment section, the report popup.
    await demo.bringToFront();
    await pageShot(demo, '02-ru-filled');
    await demo.locator('#payment-form').scrollIntoViewIfNeeded();
    await demo.screenshot({ path: `${STORE_SCREENSHOTS}/03-ru-payment-vehicle.png` });
    await popupCanvasShot(popup, '06-popup-report', '[data-testid="report"]');

    // The English persona fills the English form; capture it for the store listing.
    await fillViaPopup(popup, 'en-valid', 'e2e-en');
    await demo.bringToFront();
    await demo.locator('#en-form').scrollIntoViewIfNeeded();
    await demo.screenshot({ path: `${STORE_SCREENSHOTS}/04-en-profile.png` });
    await demo.close();
    await popup.close();
  });

  test('pro gates: free rule sets, locked export and import, report export lock', async () => {
    const demo = await openDemo(session);
    const popup = await openPopupForDemo(session);
    await popup.locator('[data-testid="toggle-rules"]').click();
    await expect(popup.locator('[data-testid="sets-chip"]')).toHaveText('Бесплатно: 1 набор');
    await expect(popup.locator('[data-testid="sets-free-note"]')).toContainText('Pro');
    await expect(popup.locator('[data-testid="export-rules"]')).toHaveText('Экспорт набора · Pro');
    await expect(popup.locator('[data-testid="toggle-import"]')).toHaveText('Импорт набора · Pro');
    await expect(popup.locator('[data-testid="set-create"]')).toHaveCount(0);
    await expect(popup.locator('[data-testid="set-name-input"]')).toHaveCount(0);

    await popup.locator('[data-testid="export-rules"]').click();
    await expect(popup.locator('[data-testid="rules-message"]')).toHaveText(PRO_GATE);

    await popup.locator('[data-testid="toggle-import"]').click();
    await expect(popup.locator('[data-testid="import-input"]')).toBeVisible();
    await expect(popup.locator('[data-testid="import-mode-merge"]')).toBeChecked();
    await popup.locator('[data-testid="import-rules"]').click();
    await expect(popup.locator('[data-testid="rules-message"]')).toHaveText(PRO_GATE);

    // Report export is locked too, but the buttons still explain why.
    await expect(popup.locator('[data-testid="export-report-json"]')).toHaveText('Экспорт JSON · Pro');
    await expect(popup.locator('[data-testid="export-report-csv"]')).toHaveText('Экспорт CSV · Pro');
    await popup.locator('[data-testid="export-report-json"]').click();
    await expect(popup.locator('[data-testid="report-message"]')).toHaveText(PRO_GATE);

    // A named set already in storage is visible but switching to it is gated.
    await session.serviceWorker.evaluate(async () => {
      const raw = await chrome.storage.local.get('dummydeck:settings');
      const current = raw['dummydeck:settings'] as Record<string, unknown>;
      current['ruleSets'] = { '127.0.0.1': [{ id: 'named-set', name: 'Рабочий', rules: [] }] };
      await chrome.storage.local.set({ 'dummydeck:settings': current });
    });
    const namedPopup = await openPopupForDemo(session);
    await namedPopup.locator('[data-testid="toggle-rules"]').click();
    await expect(namedPopup.locator('[data-testid="sets-pro-hint"]')).toBeVisible();
    const namedItem = namedPopup.locator('[data-testid="set-item"][data-set-id="named-set"]');
    await expect(namedItem).toHaveCount(1);
    await expect(namedItem).toContainText('Рабочий');
    await namedItem.locator('[data-testid="set-select"]').click();
    await expect(namedPopup.locator('[data-testid="rules-message"]')).toHaveText(PRO_GATE);
    const unchanged = await readStorage<StoredSettings>(session, 'dummydeck:settings');
    expect(unchanged?.activeSetId?.['127.0.0.1']).toBeUndefined();
    await namedItem.locator('[data-testid="set-rename"]').click();
    await expect(namedPopup.locator('[data-testid="rules-message"]')).toHaveText(PRO_GATE);
    await namedItem.locator('[data-testid="set-duplicate"]').click();
    await expect(namedPopup.locator('[data-testid="rules-message"]')).toHaveText(PRO_GATE);
    await namedItem.locator('[data-testid="set-delete"]').click();
    await expect(namedPopup.locator('[data-testid="rules-message"]')).toHaveText(PRO_GATE);

    // Remove the injected named set so later Pro tests start from a clean list.
    await session.serviceWorker.evaluate(async () => {
      const raw = await chrome.storage.local.get('dummydeck:settings');
      const current = raw['dummydeck:settings'] as Record<string, unknown>;
      delete current['ruleSets'];
      await chrome.storage.local.set({ 'dummydeck:settings': current });
    });
    await popup.close();
    await namedPopup.close();
    await demo.close();
  });

  test('license: demo key, honest trial, removal and invalid keys', async () => {
    const demo = await openDemo(session);
    expect(demo.url()).toContain('127.0.0.1:4173');
    const popup = await openPopupForDemo(session);
    await expect(popup.locator('[data-testid="license-chip"]')).toHaveText('Бесплатно');
    await expect(popup.locator('[data-testid="trial-start"]')).toBeVisible();

    // Empty key.
    await popup.locator('[data-testid="license-activate"]').click();
    await expect(popup.locator('[data-testid="license-message"]')).toHaveText('Введите лицензионный ключ вида DD1-…');

    // A key with a corrupted signature is rejected offline.
    // Flip a character well inside the signature (the last base64url char is padding-heavy).
    const brokenKey = `${DEMO_KEY.slice(0, -2)}${DEMO_KEY.slice(-2, -1) === 'A' ? 'B' : 'A'}${DEMO_KEY.slice(-1)}`;
    await popup.locator('[data-testid="license-key"]').fill(brokenKey);
    await popup.locator('[data-testid="license-activate"]').click();
    await expect(popup.locator('[data-testid="license-message"]')).toHaveText(
      'Ключ недействителен: Подпись ключа не совпадает с ключом Dummy Deck.',
    );
    await expect(popup.locator('[data-testid="license-chip"]')).toHaveText('Бесплатно');

    // The public demo key unlocks Pro.
    await popup.locator('[data-testid="license-key"]').fill(DEMO_KEY);
    await popup.locator('[data-testid="license-activate"]').click();
    await expect(popup.locator('[data-testid="license-chip"]')).toHaveText('DEMO-лицензия', { timeout: 15_000 });
    await expect(popup.locator('[data-testid="license-status"]')).toContainText('Демо-доступ Pro до 31.12.2030');
    await expect(popup.locator('[data-testid="license-message"]')).toHaveText(
      'DEMO-лицензия активирована. Pro-функции доступны для знакомства.',
    );
    await expect(popup.locator('[data-testid="license-key"]')).toHaveValue('');
    await expect(popup.locator('[data-testid="license-remove"]')).toBeVisible();

    const stored = await readStorage<StoredSettings>(session, 'dummydeck:settings');
    expect(stored?.license?.edition).toBe('demo');
    expect(stored?.license?.payload).toMatchObject({ id: 'demo-2026-public', exp: 1924991999, seats: 1 });

    // Store screenshot: active Pro license with the rules section open.
    await popup.locator('[data-testid="toggle-rules"]').click();
    await expect(popup.locator('[data-testid="sets-chip"]')).toHaveText('Pro');
    await popupCanvasShot(popup, '07-popup-pro');

    // One honest local trial, counted from the actual start.
    await popup.locator('[data-testid="trial-start"]').click();
    await expect(popup.locator('[data-testid="license-message"]')).toHaveText('Пробный период Pro начался: 14 дней.');
    await expect(popup.locator('[data-testid="trial-start"]')).toHaveCount(0);
    await expect(popup.locator('[data-testid="license-status"]')).toContainText('Пробный период Pro: осталось 14 дней');
    await expect(popup.locator('[data-testid="license-chip"]')).toHaveText('DEMO-лицензия');
    const trialSettings = await readStorage<StoredSettings>(session, 'dummydeck:settings');
    expect(typeof trialSettings?.trialStartedAt).toBe('number');

    // Removing the key keeps the trial running but drops the stored license.
    await popup.locator('[data-testid="license-remove"]').click();
    await expect(popup.locator('[data-testid="license-message"]')).toHaveText('Лицензия удалена с этого устройства.');
    // The started trial keeps Pro active without a stored key.
    await expect(popup.locator('[data-testid="license-chip"]')).toHaveText('Pro активен');
    await expect(popup.locator('[data-testid="license-status"]')).toContainText('Пробный период Pro');
    await expect(popup.locator('[data-testid="trial-start"]')).toHaveCount(0);
    const afterRemove = await readStorage<StoredSettings>(session, 'dummydeck:settings');
    expect(afterRemove?.license ?? null).toBeNull();
    expect(afterRemove?.trialStartedAt).toBe(trialSettings?.trialStartedAt);
    await demo.close();
    await popup.close();
  });

  test('pro rule sets: create, switch, duplicate, rename, delete, export and import', async () => {
    const demo = await openDemo(session);
    const popup = await openPopupForDemo(session);
    await popup.locator('[data-testid="toggle-rules"]').click();
    await expect(popup.locator('[data-testid="sets-chip"]')).toHaveText('Pro');

    // Create a named set: it becomes active.
    await popup.locator('[data-testid="set-name-input"]').fill('Рабочий');
    await popup.locator('[data-testid="set-create"]').click();
    await expect(popup.locator('[data-testid="rules-message"]')).toHaveText('Набор «Рабочий» создан и выбран активным.');
    const createdItem = popup.locator('[data-testid="set-item"][data-set-id]');
    await expect(createdItem).toHaveCount(1);
    await expect(createdItem).toContainText('Рабочий');
    const createdSettings = await readStorage<StoredSettings>(session, 'dummydeck:settings');
    const createdId = createdSettings?.ruleSets?.['127.0.0.1']?.[0]?.id ?? '';
    expect(createdId).not.toBe('');
    expect(createdSettings?.activeSetId?.['127.0.0.1']).toBe(createdId);

    // Switch to the default set and back.
    await popup.locator('[data-testid="set-item"]').first().locator('[data-testid="set-select"]').check();
    await expect.poll(async () => (await readStorage<StoredSettings>(session, 'dummydeck:settings'))?.activeSetId?.['127.0.0.1']).toBeUndefined();
    await createdItem.locator('[data-testid="set-select"]').check();
    await expect.poll(async () => (await readStorage<StoredSettings>(session, 'dummydeck:settings'))?.activeSetId?.['127.0.0.1']).toBe(createdId);

    // Duplicate, rename and delete a named set.
    await createdItem.locator('[data-testid="set-duplicate"]').click();
    await expect(popup.locator('[data-testid="rules-message"]')).toHaveText('Создан набор «Рабочий — копия».');
    const copyItem = popup.locator('[data-testid="set-item"][data-set-id]').filter({ hasText: 'копия' });
    await expect(copyItem).toHaveCount(1);
    await copyItem.locator('[data-testid="set-rename"]').click();
    await popup.locator('[data-testid="set-rename-input"]').fill('Новый');
    await popup.locator('[data-testid="set-rename-save"]').click();
    await expect(popup.locator('[data-testid="rules-message"]')).toHaveText('Набор переименован в «Новый».');
    const renamedItem = popup.locator('[data-testid="set-item"][data-set-id]').filter({ hasText: 'Новый' });
    await renamedItem.locator('[data-testid="set-delete"]').click();
    await expect(popup.locator('[data-testid="rules-message"]')).toHaveText('Набор «Новый» удалён.');
    await expect(popup.locator('[data-testid="set-item"][data-set-id]')).toHaveCount(1);

    // Export the default set (it holds the fixed rule) and check the file body.
    await popup.locator('[data-testid="set-item"]').first().locator('[data-testid="set-select"]').check();
    await patchDownloads(popup);
    await popup.locator('[data-testid="export-rules"]').click();
    await expect(popup.locator('[data-testid="rules-message"]')).toContainText('Файл набора «Набор по умолчанию» сохранён: dummydeck-rules-127.0.0.1-default-');
    const exported = await readDownload(popup, 0);
    expect(exported).not.toBeNull();
    const exportedFile = JSON.parse(exported?.text ?? '{}') as {
      format?: string;
      exportedAt?: unknown;
      hostname?: string;
      ruleSet?: { id?: string; name?: string; rules?: Array<{ value?: string }> };
    };
    expect(exportedFile.format).toBe('dummydeck.rules/v1');
    expect(typeof exportedFile.exportedAt).toBe('number');
    expect(exportedFile.hostname).toBe('127.0.0.1');
    expect(exportedFile.ruleSet?.id).toBe('default');
    expect(exportedFile.ruleSet?.rules?.[0]?.value).toBe(RULE_VALUE);

    // Import a new set: it becomes active and the textarea is cleared.
    const importFile = JSON.stringify({
      format: 'dummydeck.rules/v1',
      exportedAt: 1797708275000,
      hostname: '127.0.0.1',
      ruleSet: {
        id: 'imported-set',
        name: 'Импорт',
        rules: [
          { fieldKey: 'd:mystery-field', label: 'Поле без подсказок', mode: 'generator', generatorId: 'ru:email', enabled: true },
          { fieldKey: 'd:imported-field', label: 'Импортированное', mode: 'fixed', value: 'Импорт-значение', enabled: true },
        ],
      },
    });
    await popup.locator('[data-testid="toggle-import"]').click();
    await popup.locator('[data-testid="import-input"]').fill(importFile);
    await popup.locator('[data-testid="import-rules"]').click();
    await expect(popup.locator('[data-testid="rules-message"]')).toHaveText('Импорт выполнен: создан новый набор «Импорт», правил в файле: 2.');
    await expect(popup.locator('[data-testid="import-input"]')).toHaveValue('');
    await expect.poll(async () => {
      const settings = await readStorage<StoredSettings>(session, 'dummydeck:settings');
      return settings?.activeSetId?.['127.0.0.1'] ?? '';
    }).toBe('imported-set');

    // The same file again: merge by default, then replace on request.
    await popup.locator('[data-testid="import-input"]').fill(importFile);
    await popup.locator('[data-testid="import-rules"]').click();
    await expect(popup.locator('[data-testid="rules-message"]')).toHaveText('Импорт выполнен: правила объединены «Импорт», правил в файле: 2.');
    await popup.locator('[data-testid="import-mode-replace"]').check();
    await popup.locator('[data-testid="import-input"]').fill(importFile);
    await popup.locator('[data-testid="import-rules"]').click();
    await expect(popup.locator('[data-testid="rules-message"]')).toHaveText('Импорт выполнен: набор заменён «Импорт», правил в файле: 2.');

    // Invalid files explain the problem and keep the text for editing.
    await popup.locator('[data-testid="import-input"]').fill('{"format":"nope"}');
    await popup.locator('[data-testid="import-rules"]').click();
    await expect(popup.locator('[data-testid="rules-message"]')).toHaveText('Неизвестный формат файла. Ожидается «dummydeck.rules/v1».');
    await expect(popup.locator('[data-testid="import-input"]')).toHaveValue('{"format":"nope"}');
    const duplicateFile = JSON.stringify({
      format: 'dummydeck.rules/v1',
      ruleSet: {
        id: 'dup-set',
        name: 'Дубли',
        rules: [
          { fieldKey: 'd:same', label: 'Один', mode: 'generator', generatorId: 'ru:email', enabled: true },
          { fieldKey: 'd:same', label: 'Два', mode: 'generator', generatorId: 'ru:email', enabled: true },
        ],
      },
    });
    await popup.locator('[data-testid="import-input"]').fill(duplicateFile);
    await popup.locator('[data-testid="import-rules"]').click();
    await expect(popup.locator('[data-testid="rules-message"]')).toHaveText('Правило №2: повторяющийся fieldKey.');
    await popup.close();
    await demo.close();
  });

  test('pro report export: JSON and CSV keep metadata only and defuse formulas', async () => {
    const demo = await openDemo(session);
    const popup = await openPopupForDemo(session);
    await expect(popup.locator('[data-testid="report"]')).toBeVisible();
    await expect(popup.locator('[data-testid="export-report-json"]')).toHaveText('Экспорт JSON');

    await patchDownloads(popup);
    await popup.locator('[data-testid="export-report-json"]').click();
    await expect(popup.locator('[data-testid="report-message"]')).toContainText('Отчёт сохранён: dummydeck-report-127.0.0.1-');
    const jsonDownload = await readDownload(popup, 0);
    expect(jsonDownload).not.toBeNull();
    expect(jsonDownload?.name).toMatch(/^dummydeck-report-127\.0\.0\.1-\d{8}-\d{6}\.json$/);
    const exportedReport = JSON.parse(jsonDownload?.text ?? '{}') as {
      format?: string;
      exportedAt?: unknown;
      report?: { fields?: Array<{ source?: string }> };
    };
    expect(exportedReport.format).toBe('dummydeck.report/v1');
    expect(typeof exportedReport.exportedAt).toBe('string');
    expect(JSON.stringify(exportedReport)).not.toContain(RULE_VALUE);
    expect(exportedReport.report?.fields?.some((field) => field.source === 'rule')).toBe(true);

    await popup.locator('[data-testid="export-report-csv"]').click();
    await expect(popup.locator('[data-testid="report-message"]')).toContainText('Отчёт сохранён: dummydeck-report-127.0.0.1-');
    const csvDownload = await readDownload(popup, 1);
    expect(csvDownload).not.toBeNull();
    const csv = csvDownload?.text ?? '';
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const lines = csv.slice(1).split('\r\n');
    expect(lines[0]).toBe('fieldKey,label,dataType,status,reason,detail,frame,source');
    expect(csv).not.toContain(RULE_VALUE);
    expect(csv).toContain('"d:mystery-field"');

    // Formula injection is defused with a leading apostrophe.
    await session.serviceWorker.evaluate(async () => {
      const report = {
        version: 1,
        hostname: '127.0.0.1',
        profileId: 'ru-valid',
        profileTitle: 'Валидный пользователь RU',
        seed: 'formula',
        startedAt: Date.now(),
        durationMs: 1,
        counts: { filled: 1, skipped: 0, unknown: 0 },
        fields: [
          { fieldKey: 'd:evil', label: '=1+1', dataType: 'text', status: 'filled', reason: 'ok', detail: '+cmd', frame: 'top' },
        ],
        indicatorShown: false,
      };
      await chrome.storage.local.set({ 'dummydeck:lastReport': report });
    });
    const formulaPopup = await openPopupForDemo(session);
    await patchDownloads(formulaPopup);
    await formulaPopup.locator('[data-testid="export-report-csv"]').click();
    await expect(formulaPopup.locator('[data-testid="report-message"]')).toContainText('Отчёт сохранён:');
    const formulaCsv = (await readDownload(formulaPopup, 0))?.text ?? '';
    expect(formulaCsv).toContain('"\'=1+1"');
    expect(formulaCsv).toContain('"\'+cmd"');
    await popup.close();
    await formulaPopup.close();
    await demo.close();
  });
});
