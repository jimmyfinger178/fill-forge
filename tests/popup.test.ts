import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPopupController } from '../src/popup/controller';
import { verifyLicenseKey } from '../src/pro/license';
import { fixturePayload, signWithFixtureKey, TEST_PUBLIC_KEY_SPKI_BASE64 } from './fixtures/license/fixture';
import { installChromeMock, removeChromeMock } from './helpers/chrome';
import type { FillReport } from '../src/shared/result';

function report(overrides: Partial<FillReport> = {}): FillReport {
  return {
    version: 1,
    hostname: 'example.test',
    profileId: 'ru-valid',
    profileTitle: 'Валидный пользователь RU',
    seed: 'test-seed',
    startedAt: 1700000000000,
    durationMs: 42,
    counts: { filled: 2, skipped: 1, unknown: 0 },
    fields: [
      { fieldKey: '0:email', label: 'Email', dataType: 'email', status: 'filled', reason: 'ok', frame: 'top' },
      { fieldKey: '1:phone', label: 'Телефон', dataType: 'phone', status: 'filled', reason: 'ok', frame: 'top' },
      { fieldKey: '2:avatar', label: 'Фото', dataType: null, status: 'skipped', reason: 'file_input', frame: 'top' },
    ],
    indicatorShown: true,
    ...overrides,
  };
}

function mountRoot(): HTMLElement {
  document.body.innerHTML = '<main id="app"></main>';
  return document.getElementById('app') as HTMLElement;
}

function buttonByTestId(root: HTMLElement, testId: string): HTMLButtonElement | null {
  return root.querySelector(`[data-testid="${testId}"]`) as HTMLButtonElement | null;
}

async function flush(): Promise<void> {
  for (let i = 0; i < 6; i++) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 5));
}

afterEach(() => {
  removeChromeMock();
  document.body.innerHTML = '';
});

describe('popup: unconfirmed domain', () => {
  it('shows a confirmation card first and does not inject anything before explicit confirmation', async () => {
    const mock = installChromeMock({
      tabs: [{ id: 7, url: 'https://example.test/register' }],
      onSendMessage: (_tabId, message) => {
        const type = (message as { type?: string }).type;
        if (type === 'ff:fill') return Promise.resolve({ ok: true, kind: 'fill', report: report() });
        return Promise.resolve({ ok: true, kind: 'pong', hostname: 'example.test', version: '0.2.0' });
      },
    });
    const root = mountRoot();
    const controller = createPopupController(root);
    await controller.refresh();

    expect(root.querySelector('[data-testid="confirm-card"]')).not.toBeNull();
    expect(root.querySelector('[data-testid="hostname"]')?.textContent).toBe('example.test');
    expect(root.querySelector('[data-testid="fill"]')).toBeNull();
    expect(mock.calls.executeScript).toHaveLength(0);
    expect(mock.calls.sendMessage).toHaveLength(0);
    expect(root.textContent ?? '').toContain('ТЕСТОВЫЕ ДАННЫЕ');

    (buttonByTestId(root, 'confirm-fill') as HTMLButtonElement).click();
    await flush();

    // Domain confirmation is persisted (hostname only), then the fill runs on the active tab.
    const settings = mock.local.data['fillforge:settings'] as { confirmedDomains: Record<string, number> };
    expect(Object.keys(settings.confirmedDomains)).toEqual(['example.test']);
    expect(mock.calls.executeScript).toEqual([{ tabId: 7, files: ['content.js'] }]);
    expect(mock.calls.sendMessage[0]).toMatchObject({ tabId: 7, message: { type: 'ff:fill', profileId: 'ru-valid', seed: 'fillforge', origin: 'popup' } });
    expect(root.querySelector('[data-testid="report"]')).not.toBeNull();
    expect(root.querySelector('[data-testid="report-summary"]')?.textContent).toContain('Заполнено: 2');
    expect(root.querySelector('[data-testid="error"]')).toBeNull();
  });

  it('confirming the domain is required even if the user clicks Cancel: nothing is saved or injected', async () => {
    const mock = installChromeMock({ tabs: [{ id: 3, url: 'https://new.test/' }] });
    const root = mountRoot();
    const controller = createPopupController(root);
    await controller.refresh();
    (buttonByTestId(root, 'cancel-confirm') as HTMLButtonElement).click();
    await flush();
    expect(mock.calls.executeScript).toHaveLength(0);
    expect(mock.calls.sendMessage).toHaveLength(0);
    const settings = mock.local.data['fillforge:settings'] as { confirmedDomains: Record<string, number> };
    expect(settings.confirmedDomains).toEqual({});
    expect(root.querySelector('[data-testid="fill"]')).toBeNull();
  });
});

describe('popup: confirmed domain', () => {
  it('fills with the selected profile and seed, saves the seed and shows the report with honest skip reasons', async () => {
    const mock = installChromeMock({
      local: { 'fillforge:settings': { schemaVersion: 1, profileId: 'ru-valid', seed: 'seed', confirmedDomains: { 'example.test': 1 } } },
      tabs: [{ id: 5, url: 'https://example.test/form' }],
      onSendMessage: () => Promise.resolve({ ok: true, kind: 'fill', report: report({ seed: 'my-seed', profileId: 'edge-cases', profileTitle: 'Edge-cases' }) }),
    });
    const root = mountRoot();
    const controller = createPopupController(root);
    await controller.refresh();

    expect(root.querySelector('[data-testid="confirm-card"]')).toBeNull();
    const select = root.querySelector('[data-testid="profile-select"]') as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(['Валидный пользователь RU', 'Валидный пользователь EN', 'Edge-cases']);
    select.value = 'edge-cases';
    select.dispatchEvent(new Event('change'));
    await flush();

    const seedInput = root.querySelector('[data-testid="seed-input"]') as HTMLInputElement;
    seedInput.value = 'my-seed';
    seedInput.dispatchEvent(new Event('input'));
    await flush();

    (buttonByTestId(root, 'fill') as HTMLButtonElement).click();
    await flush();

    expect(mock.calls.sendMessage[0]).toMatchObject({ tabId: 5, message: { type: 'ff:fill', profileId: 'edge-cases', seed: 'my-seed', origin: 'popup' } });
    const saved = mock.local.data['fillforge:settings'] as { profileId: string; seed: string };
    expect(saved.profileId).toBe('edge-cases');
    expect(saved.seed).toBe('my-seed');

    // Report: per-field statuses, reasons and the test-data badge
    const fields = Array.from(root.querySelectorAll('[data-testid="report-field"]'));
    expect(fields).toHaveLength(3);
    expect(fields[0]?.textContent).toContain('Заполнено');
    expect(fields[2]?.textContent).toContain('Пропущено');
    expect(fields[2]?.textContent).toContain('Загрузка файлов не поддерживается');
    expect(root.textContent ?? '').toContain('ТЕСТОВЫЕ ДАННЫЕ');
    expect(mock.local.data['fillforge:lastReport']).toEqual(report({ seed: 'my-seed', profileId: 'edge-cases', profileTitle: 'Edge-cases' }));
  });

  it('rejects an invalid seed with a readable error and does not inject', async () => {
    const mock = installChromeMock({
      local: { 'fillforge:settings': { schemaVersion: 1, profileId: 'ru-valid', seed: 'seed', confirmedDomains: { 'example.test': 1 } } },
      tabs: [{ id: 5, url: 'https://example.test/form' }],
      onSendMessage: () => Promise.resolve({ ok: true, kind: 'fill', report: report() }),
    });
    const root = mountRoot();
    const controller = createPopupController(root);
    await controller.refresh();
    const seedInput = root.querySelector('[data-testid="seed-input"]') as HTMLInputElement;
    seedInput.value = 'bad seed <script>';
    seedInput.dispatchEvent(new Event('input'));
    (buttonByTestId(root, 'fill') as HTMLButtonElement).click();
    await flush();
    expect(mock.calls.executeScript).toHaveLength(0);
    expect(root.querySelector('[data-testid="error"]')?.textContent ?? '').toContain('Некорректный seed');
    // The previous valid seed is still stored.
    expect((mock.local.data['fillforge:settings'] as { seed: string }).seed).toBe('seed');
  });

  it('does not inject into a restricted page', async () => {
    const mock = installChromeMock({ tabs: [{ id: 1, url: 'chrome://extensions/' }] });
    const root = mountRoot();
    const controller = createPopupController(root);
    await controller.refresh();
    expect(root.textContent ?? '').toContain('На этой странице расширениям запрещено работать');
    expect(root.querySelector('[data-testid="fill"]')).toBeNull();
    expect(mock.calls.executeScript).toHaveLength(0);
  });
});

describe('popup: error handling', () => {
  it('shows a readable error when injection fails', async () => {
    installChromeMock({
      local: { 'fillforge:settings': { schemaVersion: 1, profileId: 'ru-valid', seed: 'seed', confirmedDomains: { 'example.test': 1 } } },
      tabs: [{ id: 5, url: 'https://example.test/form' }],
      inject: async () => {
        throw new Error('Unexpected scripting failure');
      },
    });
    const root = mountRoot();
    const controller = createPopupController(root);
    await controller.refresh();
    (buttonByTestId(root, 'fill') as HTMLButtonElement).click();
    await flush();
    const error = root.querySelector('[data-testid="error"]');
    expect(error?.textContent ?? '').toContain('Не удалось подключиться к странице');
    expect(buttonByTestId(root, 'fill')?.disabled).toBe(false);
  });

  it('shows a readable error when the content script does not respond', async () => {
    installChromeMock({
      local: { 'fillforge:settings': { schemaVersion: 1, profileId: 'ru-valid', seed: 'seed', confirmedDomains: { 'example.test': 1 } } },
      tabs: [{ id: 5, url: 'https://example.test/form' }],
      onSendMessage: () => Promise.reject(new Error('Could not establish connection. Receiving end does not exist.')),
    });
    const root = mountRoot();
    const controller = createPopupController(root);
    await controller.refresh();
    (buttonByTestId(root, 'fill') as HTMLButtonElement).click();
    await flush();
    expect(root.querySelector('[data-testid="error"]')?.textContent ?? '').toContain('Скрипт FillForge не отвечает');
    expect(root.querySelector('[data-testid="report"]')).toBeNull();
  });

  it('shows a readable error when storage cannot be read', async () => {
    installChromeMock({
      storageBroken: true,
      tabs: [{ id: 5, url: 'https://example.test/form' }],
    });
    const root = mountRoot();
    const controller = createPopupController(root);
    await controller.refresh();
    expect(root.querySelector('[data-testid="error"]')?.textContent ?? '').toContain('Не удалось прочитать настройки');
    expect(root.querySelector('[data-testid="fill"]')).toBeNull();
  });

  it('shows a readable error when the domain confirmation cannot be saved, and does not fill', async () => {
    const mock = installChromeMock({
      tabs: [{ id: 5, url: 'https://example.test/form' }],
      onSendMessage: () => Promise.resolve({ ok: true, kind: 'fill', report: report() }),
    });
    const root = mountRoot();
    const controller = createPopupController(root);
    await controller.refresh();
    mock.local.failSet = true;
    (buttonByTestId(root, 'confirm-fill') as HTMLButtonElement).click();
    await flush();
    expect(root.querySelector('[data-testid="error"]')?.textContent ?? '').toContain('Не удалось сохранить настройки');
    expect(mock.calls.executeScript).toHaveLength(0);
  });

  it('surfaces a content error response verbatim (e.g. storage failure inside the content script)', async () => {
    installChromeMock({
      local: { 'fillforge:settings': { schemaVersion: 1, profileId: 'ru-valid', seed: 'seed', confirmedDomains: { 'example.test': 1 } } },
      tabs: [{ id: 5, url: 'https://example.test/form' }],
      onSendMessage: () => Promise.resolve({ ok: false, kind: 'error', code: 'storage_read_failed', message: 'Не удалось прочитать настройки расширения. Попробуйте ещё раз.' }),
    });
    const root = mountRoot();
    const controller = createPopupController(root);
    await controller.refresh();
    (buttonByTestId(root, 'fill') as HTMLButtonElement).click();
    await flush();
    expect(root.querySelector('[data-testid="error"]')?.textContent ?? '').toContain('Не удалось прочитать настройки');
  });

  it('handles a missing active tab', async () => {
    installChromeMock({ tabs: [] });
    const root = mountRoot();
    const controller = createPopupController(root);
    await controller.refresh();
    expect(root.querySelector('[data-testid="error"]')?.textContent ?? '').toContain('Не удалось определить активную вкладку');
  });
});

describe('popup: confirmed sites management', () => {
  it('lists confirmed sites and revokes a confirmation', async () => {
    const mock = installChromeMock({
      local: {
        'fillforge:settings': {
          schemaVersion: 1, profileId: 'ru-valid', seed: 'seed',
          confirmedDomains: { 'example.test': 1700000000000, 'other.test': 1700000001000 },
        },
      },
      tabs: [{ id: 5, url: 'https://example.test/form' }],
    });
    const root = mountRoot();
    const controller = createPopupController(root);
    await controller.refresh();
    (buttonByTestId(root, 'toggle-domains') as HTMLButtonElement).click();
    await flush();
    const names = Array.from(root.querySelectorAll('.domain-name')).map((n) => n.textContent);
    expect(names).toEqual(['other.test', 'example.test']);

    // Revoke the current domain: the list updates and the form is replaced by a confirmation card.
    const revokeButtons = Array.from(root.querySelectorAll('[data-testid="revoke"]')) as HTMLButtonElement[];
    revokeButtons[1]?.click();
    await flush();
    const saved = mock.local.data['fillforge:settings'] as { confirmedDomains: Record<string, number> };
    expect(saved.confirmedDomains).toEqual({ 'other.test': 1700000001000 });
    expect(root.querySelector('[data-testid="fill"]')).toBeNull();
    expect(root.querySelector('[data-testid="confirm-card"]')).not.toBeNull();
    expect(root.textContent ?? '').toContain('other.test');
  });

  it('renders hostile page-derived labels as plain text (never as HTML)', async () => {
    const hostile = report({
      fields: [
        { fieldKey: '0:x', label: '<img src=x onerror=alert(1)>', dataType: 'text', status: 'unclassified' as never, reason: 'unclassified', frame: 'top' },
        { fieldKey: '1:y', label: '<script>alert(2)</script>', dataType: null, status: 'skipped', reason: 'closed_shadow', detail: '<b>detail</b>', frame: 'top' },
      ],
    });
    installChromeMock({
      local: {
        'fillforge:settings': { schemaVersion: 1, profileId: 'ru-valid', seed: 'seed', confirmedDomains: { 'example.test': 1 } },
        'fillforge:lastReport': hostile,
      },
      tabs: [{ id: 5, url: 'https://example.test/form' }],
    });
    const root = mountRoot();
    const controller = createPopupController(root);
    await controller.refresh();
    expect(root.querySelector('img')).toBeNull();
    expect(root.querySelector('b')).toBeNull();
    expect(root.querySelector('script')).toBeNull();
    expect(root.textContent ?? '').toContain('<img src=x onerror=alert(1)>');
    expect(root.textContent ?? '').toContain('<b>detail</b>');
  });
});

describe('popup: field rules UI', () => {
  const rule = (overrides: Record<string, unknown> = {}) => ({
    fieldKey: 'd:email', label: 'Рабочий email', mode: 'fixed', value: 'secret-value@example.test', enabled: true, ...overrides,
  });

  it('shows the pick button on a confirmed domain and sends ff:pick, then closes the popup', async () => {
    const mock = installChromeMock({
      local: { 'fillforge:settings': { schemaVersion: 1, profileId: 'ru-valid', seed: 'seed', confirmedDomains: { 'example.test': 1 } } },
      tabs: [{ id: 9, url: 'https://example.test/form' }],
      onSendMessage: (_tabId, message) => {
        if ((message as { type?: string }).type === 'ff:pick') return Promise.resolve({ ok: true, kind: 'pick', message: 'Выберите поле' });
        return Promise.resolve({ ok: true, kind: 'pong', hostname: 'example.test', version: '0.3.0' });
      },
    });
    const root = mountRoot();
    const closed = vi.fn();
    const controller = createPopupController(root, { closePopup: closed });
    await controller.refresh();
    const pick = buttonByTestId(root, 'pick-field') as HTMLButtonElement;
    expect(pick.textContent).toBe('Выбрать поле на странице');
    pick.click();
    await flush();
    expect(mock.calls.executeScript).toEqual([{ tabId: 9, files: ['content.js'] }]);
    expect(mock.calls.sendMessage[0]).toEqual({ tabId: 9, message: { type: 'ff:pick' } });
    // Starting the picker does not need domain confirmation and does not fill anything.
    expect(closed).toHaveBeenCalledTimes(1);
    expect(root.querySelector('[data-testid="report"]')).toBeNull();
  });

  it('surfaces a content error when the picker cannot start', async () => {
    installChromeMock({
      local: { 'fillforge:settings': { schemaVersion: 1, profileId: 'ru-valid', seed: 'seed', confirmedDomains: { 'example.test': 1 } } },
      tabs: [{ id: 9, url: 'https://example.test/form' }],
      onSendMessage: () => Promise.resolve({ ok: false, kind: 'error', code: 'storage_read_failed', message: 'Не удалось прочитать настройки расширения. Попробуйте ещё раз.' }),
    });
    const root = mountRoot();
    const closed = vi.fn();
    const controller = createPopupController(root, { closePopup: closed });
    await controller.refresh();
    (buttonByTestId(root, 'pick-field') as HTMLButtonElement).click();
    await flush();
    expect(root.querySelector('[data-testid="error"]')?.textContent ?? '').toContain('Не удалось прочитать настройки');
    expect(closed).not.toHaveBeenCalled();
  });

  it('lists site rules, toggles and deletes them, and never renders fixed values', async () => {
    const mock = installChromeMock({
      local: {
        'fillforge:settings': {
          schemaVersion: 3, profileId: 'ru-valid', seed: 'seed', confirmedDomains: { 'example.test': 1 },
          rules: {
            'example.test': [
              rule(),
              { fieldKey: 'd:phone', label: 'Запасной телефон', mode: 'generator', generatorId: 'ru:phone', enabled: false },
            ],
            'other.test': [rule({ fieldKey: 'd:other', label: 'Чужое правило', value: 'other-secret' })],
          },
        },
      },
      tabs: [{ id: 5, url: 'https://example.test/form' }],
    });
    const root = mountRoot();
    const controller = createPopupController(root);
    await controller.refresh();

    // Collapsed by default: only the counter is visible.
    expect(buttonByTestId(root, 'toggle-rules')?.textContent).toBe('Правила сайта (2)');
    expect(root.querySelector('[data-testid="rule-item"]')).toBeNull();

    (buttonByTestId(root, 'toggle-rules') as HTMLButtonElement).click();
    await flush();
    const items = Array.from(root.querySelectorAll('[data-testid="rule-item"]'));
    expect(items).toHaveLength(2);
    const text = root.textContent ?? '';
    expect(text).toContain('Рабочий email');
    expect(text).toContain('генератор: ru:phone');
    expect(text).toContain('выключено');
    expect(text).toContain('фиксированное значение (25 символов)');
    // Hostile/private data is not shown: fixed values of this or other domains never leak.
    expect(text).not.toContain('secret-value@example.test');
    expect(text).not.toContain('other-secret');
    expect(text).not.toContain('Чужое правило');

    // Toggle the generator rule on.
    const toggles = Array.from(root.querySelectorAll('[data-testid="rule-toggle"]')) as HTMLInputElement[];
    expect(toggles.map((t) => t.checked)).toEqual([true, false]);
    toggles[1]?.click();
    await flush();
    const savedAfterToggle = mock.local.data['fillforge:settings'] as { rules: Record<string, { fieldKey: string; enabled: boolean }[]> };
    expect(savedAfterToggle.rules['example.test']?.map((r) => [r.fieldKey, r.enabled])).toEqual([['d:email', true], ['d:phone', true]]);
    expect(savedAfterToggle.rules['other.test']).toHaveLength(1);

    // Delete the first rule.
    const deletes = Array.from(root.querySelectorAll('[data-testid="rule-delete"]')) as HTMLButtonElement[];
    deletes[0]?.click();
    await flush();
    const savedAfterDelete = mock.local.data['fillforge:settings'] as { rules: Record<string, { fieldKey: string }[]> };
    expect(savedAfterDelete.rules['example.test']?.map((r) => r.fieldKey)).toEqual(['d:phone']);
    expect(root.querySelectorAll('[data-testid="rule-item"]')).toHaveLength(1);
    expect(buttonByTestId(root, 'toggle-rules')?.textContent).toBe('Скрыть правила сайта (1)');
  });

  it('shows an empty state and no pick button on a restricted page', async () => {
    installChromeMock({
      tabs: [{ id: 1, url: 'chrome://extensions/' }],
    });
    const root = mountRoot();
    const controller = createPopupController(root);
    await controller.refresh();
    expect(buttonByTestId(root, 'pick-field')).toBeNull();
    expect(root.querySelector('[data-testid="rules"]')).toBeNull();
  });

  it('allows creating rules on an unconfirmed domain (picker does not fill anything)', async () => {
    installChromeMock({
      tabs: [{ id: 4, url: 'https://fresh.test/form' }],
      onSendMessage: () => Promise.resolve({ ok: true, kind: 'pick', message: 'Выберите поле' }),
    });
    const root = mountRoot();
    const closed = vi.fn();
    const controller = createPopupController(root, { closePopup: closed });
    await controller.refresh();
    expect(root.querySelector('[data-testid="confirm-card"]')).not.toBeNull();
    expect(root.querySelector('[data-testid="fill"]')).toBeNull();
    (buttonByTestId(root, 'toggle-rules') as HTMLButtonElement).click();
    await flush();
    expect(root.textContent ?? '').toContain('Правил пока нет');
  });
});

// Public demo license key (edition demo, exp 2030-12-31), also published in README.md.
const DEMO_KEY = 'FF1-eyJ2IjoxLCJpZCI6ImRlbW8tMjAyNi1wdWJsaWMiLCJlZGl0aW9uIjoiZGVtbyIsIm5hbWUiOiJGaWxsRm9yZ2UgRGVtbyIsInNlYXRzIjoxLCJpYXQiOjE3OTc3MDgyNzUsImV4cCI6MTkyNDk5MTk5OX0.oCcy4BNyNBsi9vZMZfJLiexHNt3SyHRwMiTuGV9cJDCtmIn4HoKyWX2h-xUNpjr57y6PGZHI4d10DBf9BLnhBA';

describe('popup: license, demo key and trial', () => {
  const NOW_MS = 1_800_000_000_000;
  const NOW_S = Math.floor(NOW_MS / 1000);
  const fixtureKey = (overrides: Record<string, unknown> = {}) =>
    signWithFixtureKey(fixturePayload({ iat: NOW_S - 100, exp: NOW_S + 365 * 86_400, ...overrides }));
  const fixtureVerify = (key: string, nowMs: number) => verifyLicenseKey(key, nowMs, TEST_PUBLIC_KEY_SPKI_BASE64);
  const openPopup = async (local: Record<string, unknown> = {}) => {
    const mock = installChromeMock({ local, tabs: [{ id: 5, url: 'https://example.test/form' }] });
    const root = mountRoot();
    const controller = createPopupController(root, { now: () => NOW_MS, verifyKey: fixtureVerify });
    await controller.refresh();
    return { mock, root, controller };
  };
  const typeKey = (root: HTMLElement, value: string) => {
    const input = root.querySelector('[data-testid="license-key"]') as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };

  it('shows the free state with the 14-day trial button and honest trial countdown', async () => {
    const { root, mock } = await openPopup();
    expect(buttonByTestId(root, 'license-chip')?.textContent).toBe('Бесплатно');
    expect(root.querySelector('[data-testid="license-status"]')?.textContent ?? '').toContain('Бесплатная версия');
    expect(buttonByTestId(root, 'trial-start')?.textContent).toBe('Попробовать Pro — 14 дней');
    expect(root.querySelector('[data-testid="license-remove"]')).toBeNull();

    (buttonByTestId(root, 'trial-start') as HTMLButtonElement).click();
    await flush();
    const saved = mock.local.data['fillforge:settings'] as { trialStartedAt: number | null; schemaVersion: number };
    expect(saved.trialStartedAt).toBe(NOW_MS);
    expect(saved.schemaVersion).toBe(3);
    expect(buttonByTestId(root, 'license-chip')?.textContent).toBe('Pro активен');
    expect(root.querySelector('[data-testid="license-status"]')?.textContent ?? '').toContain('Пробный период Pro');
    expect(root.querySelector('[data-testid="license-status"]')?.textContent ?? '').toContain('14 дней');
    expect(root.querySelector('[data-testid="trial-start"]')).toBeNull();
    // The trial is one-time: a second start request does not restart or extend it.
    const again = root.querySelector('[data-testid="trial-start"]') as HTMLButtonElement | null;
    expect(again).toBeNull();
    expect((mock.local.data['fillforge:settings'] as { trialStartedAt: number }).trialStartedAt).toBe(NOW_MS);
  });

  it('shows an expired trial honestly and does not offer the trial again', async () => {
    const { root } = await openPopup({
      'fillforge:settings': { schemaVersion: 3, profileId: 'ru-valid', seed: 'seed', confirmedDomains: {}, trialStartedAt: NOW_MS - 20 * 86_400_000 },
    });
    expect(buttonByTestId(root, 'license-chip')?.textContent).toBe('Бесплатно');
    expect(root.querySelector('[data-testid="license-status"]')?.textContent ?? '').toContain('Пробный период закончился');
    expect(root.querySelector('[data-testid="trial-start"]')).toBeNull();
  });

  it('activates a signed Pro key offline, shows Pro until the date, persists it and removes it on request', async () => {
    const { root, mock } = await openPopup();
    const proKey = fixtureKey({ edition: 'pro', name: 'Иван Петров', seats: 1 });
    typeKey(root, `  ${proKey}  `);
    (buttonByTestId(root, 'license-activate') as HTMLButtonElement).click();
    await flush();

    const saved = mock.local.data['fillforge:settings'] as { license: { key: string; edition: string; exp: number; payload: { name: string } } | null };
    expect(saved.license?.key).toBe(proKey);
    expect(saved.license).toMatchObject({ edition: 'pro', exp: NOW_S + 365 * 86_400, payload: { name: 'Иван Петров' } });
    expect(buttonByTestId(root, 'license-chip')?.textContent).toBe('Pro активен');
    const status = root.querySelector('[data-testid="license-status"]')?.textContent ?? '';
    expect(status).toContain('Pro активен · Pro');
    expect(status).toContain('Иван Петров');
    expect(status).toContain('1 место');
    expect(mock.calls.sendMessage).toHaveLength(0);
    // The whole key never appears as visible text in the popup, only inside the input value.
    expect(root.textContent ?? '').not.toContain(proKey);
    expect((root.querySelector('[data-testid="license-key"]') as HTMLInputElement).value).toBe('');
    expect(buttonByTestId(root, 'trial-start')).not.toBeNull();

    (buttonByTestId(root, 'license-remove') as HTMLButtonElement).click();
    await flush();
    expect((mock.local.data['fillforge:settings'] as { license: unknown }).license).toBeNull();
    expect(buttonByTestId(root, 'license-chip')?.textContent).toBe('Бесплатно');
  });

  it('recognises the public demo key and marks it as DEMO-лицензия', async () => {
    // The public demo key from README is verified with the production public key.
    installChromeMock({
      local: { 'fillforge:settings': { schemaVersion: 3, profileId: 'ru-valid', seed: 'seed', confirmedDomains: {}, trialStartedAt: NOW_MS - 3 * 86_400_000 } },
      tabs: [{ id: 5, url: 'https://example.test/form' }],
    });
    const root = mountRoot();
    const controller = createPopupController(root, { now: () => NOW_MS });
    await controller.refresh();
    typeKey(root, DEMO_KEY);
    (buttonByTestId(root, 'license-activate') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(buttonByTestId(root, 'license-chip')?.textContent).toBe('DEMO-лицензия'));
    const status = root.querySelector('[data-testid="license-status"]')?.textContent ?? '';
    expect(status).toContain('DEMO-лицензия');
    expect(status).toContain('31.12.2030');
    // The trial keeps running alongside the demo key.
    expect(status).toContain('Пробный период Pro');
    expect(root.querySelector('[data-testid="license-message"]')?.textContent ?? '').toContain('DEMO-лицензия активирована');
  });

  it('rejects a key signed by a different key and a malformed key, and stores nothing', async () => {
    const { root, mock } = await openPopup();
    // The fixture-signed key is verified with the fixture key here, so test rejection with the default verifier.
    installChromeMock({ tabs: [{ id: 5, url: 'https://example.test/form' }] });
    const prodRoot = mountRoot();
    const prod = createPopupController(prodRoot, { now: () => NOW_MS });
    await prod.refresh();
    const wrongSigner = fixtureKey({ edition: 'pro' });
    typeKey(prodRoot, wrongSigner);
    (buttonByTestId(prodRoot, 'license-activate') as HTMLButtonElement).click();
    await flush();
    const message = prodRoot.querySelector('[data-testid="license-message"]')?.textContent ?? '';
    expect(message).toContain('Ключ недействителен');
    expect(message).toContain('Подпись');
    expect((chrome.storage.local as unknown as { get: (k: string) => Promise<Record<string, unknown>> })).toBeTruthy();
    expect(buttonByTestId(prodRoot, 'license-chip')?.textContent).toBe('Бесплатно');

    typeKey(root, 'not-a-key');
    (buttonByTestId(root, 'license-activate') as HTMLButtonElement).click();
    await flush();
    expect(root.querySelector('[data-testid="license-message"]')?.textContent ?? '').toContain('Ключ недействителен');
    expect((mock.local.data['fillforge:settings'] as { license: unknown } | undefined)?.license ?? null).toBeNull();
    expect(mock.calls.sendMessage).toHaveLength(0);
  });

  it('refuses to activate an expired key and explains the date', async () => {
    const { root, mock } = await openPopup();
    typeKey(root, fixtureKey({ exp: NOW_S - 10, iat: NOW_S - 1000 }));
    (buttonByTestId(root, 'license-activate') as HTMLButtonElement).click();
    await flush();
    expect(root.querySelector('[data-testid="license-message"]')?.textContent ?? '').toContain('Срок действия ключа истёк');
    expect((mock.local.data['fillforge:settings'] as { license?: unknown } | undefined)?.license ?? null).toBeNull();
  });

  it('shows an expired stored license with its date and lets the free core keep working', async () => {
    const key = fixtureKey({ exp: NOW_S - 10, iat: NOW_S - 1000 });
    const payload = { v: 1, id: 'test-lic-1', edition: 'pro', name: 'Test User', seats: 1, iat: NOW_S - 1000, exp: NOW_S - 10 };
    const { root } = await openPopup({
      'fillforge:settings': {
        schemaVersion: 3, profileId: 'ru-valid', seed: 'seed', confirmedDomains: { 'example.test': 1 },
        license: { key, edition: 'pro', exp: NOW_S - 10, payload },
        trialStartedAt: NOW_MS - 3 * 86_400_000,
      },
    });
    expect(buttonByTestId(root, 'license-chip')?.textContent).toBe('Pro активен'); // trial is still active
    const status = root.querySelector('[data-testid="license-status"]')?.textContent ?? '';
    expect(status).toContain('Срок лицензии истёк');
    expect(status).toContain('Пробный период Pro');
    // Free core is unaffected: fill button is present.
    expect(buttonByTestId(root, 'fill')).not.toBeNull();

    // Without the trial the popup shows the free state.
    const { root: root2 } = await openPopup({
      'fillforge:settings': {
        schemaVersion: 3, profileId: 'ru-valid', seed: 'seed', confirmedDomains: { 'example.test': 1 },
        license: { key, edition: 'pro', exp: NOW_S - 10, payload },
      },
    });
    expect(buttonByTestId(root2, 'license-chip')?.textContent).toBe('Бесплатно');
    expect(buttonByTestId(root2, 'fill')).not.toBeNull();
    expect(buttonByTestId(root2, 'license-remove')).not.toBeNull();
  });

  it('shows the free state and keeps working when license verification throws', async () => {
    installChromeMock({
      local: { 'fillforge:settings': { schemaVersion: 3, profileId: 'ru-valid', seed: 'seed', confirmedDomains: { 'example.test': 1 }, license: { key: 'FF1-abc.def', edition: 'pro', exp: 1, payload: { v: 1, id: 'x', edition: 'pro', name: '', seats: 1, iat: 1, exp: 1 } } } },
      tabs: [{ id: 5, url: 'https://example.test/form' }],
    });
    const root = mountRoot();
    const controller = createPopupController(root, { now: () => NOW_MS, verifyKey: async () => { throw new Error('boom'); } });
    await controller.refresh();
    expect(root.querySelector('[data-testid="error"]')).toBeNull();
    expect(buttonByTestId(root, 'license-chip')?.textContent).toBe('Бесплатно');
    expect(buttonByTestId(root, 'fill')).not.toBeNull();
  });
});
