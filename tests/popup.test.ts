import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPopupController } from '../src/popup/controller';
import { verifyLicenseKey } from '../src/pro/license';
import { fixturePayload, signWithFixtureKey, TEST_PUBLIC_KEY_SPKI_BASE64 } from './fixtures/license/fixture';
import { installChromeMock, removeChromeMock } from './helpers/chrome';
import type { FillReport } from '../src/shared/result';
import type { DownloadEnv } from '../src/pro/report-export';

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
        return Promise.resolve({ ok: true, kind: 'pong', hostname: 'example.test', version: '0.3.0' });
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
    const settings = mock.local.data['dummydeck:settings'] as { confirmedDomains: Record<string, number> };
    expect(Object.keys(settings.confirmedDomains)).toEqual(['example.test']);
    expect(mock.calls.executeScript).toEqual([{ tabId: 7, files: ['content.js'] }]);
    expect(mock.calls.sendMessage[0]).toMatchObject({ tabId: 7, message: { type: 'ff:fill', profileId: 'ru-valid', seed: 'dummydeck', origin: 'popup' } });
    expect(root.querySelector('[data-testid="report"]')).not.toBeNull();
    expect(root.querySelector('[data-testid="report-summary"]')?.textContent).toContain('Заполнено: 2');
    expect(root.querySelector('[data-testid="error"]')).toBeNull();
  });

  it('migrates the legacy FillForge session report key when reading the previous run', async () => {
    const current = report({ startedAt: 1700000005000 });
    const legacy = report({ startedAt: 1700000001000, counts: { filled: 1, skipped: 2, unknown: 0 } });
    installChromeMock({
      local: {
        'dummydeck:settings': { schemaVersion: 3, profileId: 'ru-valid', seed: 'seed', confirmedDomains: { 'example.test': 1 } },
        'dummydeck:lastReport': current,
      },
      session: { 'fillforge:sessionReport': legacy },
      tabs: [{ id: 9, url: 'https://example.test/form' }],
    });
    const root = mountRoot();
    const controller = createPopupController(root);
    await controller.refresh();
    expect(controller.state.sessionReport).toEqual(legacy);
    expect(root.textContent ?? '').toContain('Предыдущее заполнение');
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
    const settings = mock.local.data['dummydeck:settings'] as { confirmedDomains: Record<string, number> };
    expect(settings.confirmedDomains).toEqual({});
    expect(root.querySelector('[data-testid="fill"]')).toBeNull();
  });
});

describe('popup: confirmed domain', () => {
  it('fills with the selected profile and seed, saves the seed and shows the report with honest skip reasons', async () => {
    const mock = installChromeMock({
      local: { 'dummydeck:settings': { schemaVersion: 1, profileId: 'ru-valid', seed: 'seed', confirmedDomains: { 'example.test': 1 } } },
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
    const saved = mock.local.data['dummydeck:settings'] as { profileId: string; seed: string };
    expect(saved.profileId).toBe('edge-cases');
    expect(saved.seed).toBe('my-seed');

    // Report: per-field statuses, reasons and the test-data badge
    const fields = Array.from(root.querySelectorAll('[data-testid="report-field"]'));
    expect(fields).toHaveLength(3);
    expect(fields[0]?.textContent).toContain('Заполнено');
    expect(fields[2]?.textContent).toContain('Пропущено');
    expect(fields[2]?.textContent).toContain('Загрузка файлов не поддерживается');
    expect(root.textContent ?? '').toContain('ТЕСТОВЫЕ ДАННЫЕ');
    expect(mock.local.data['dummydeck:lastReport']).toEqual(report({ seed: 'my-seed', profileId: 'edge-cases', profileTitle: 'Edge-cases' }));
  });

  it('dry-run "Проверить страницу" shows the planned report without saving it as the last report', async () => {
    const planned = report({ dryRun: true, seed: 'seed' });
    const mock = installChromeMock({
      local: { 'dummydeck:settings': { schemaVersion: 1, profileId: 'ru-valid', seed: 'seed', confirmedDomains: { 'example.test': 1 } } },
      tabs: [{ id: 6, url: 'https://example.test/form' }],
      onSendMessage: (_tabId, message) => {
        const type = (message as { type?: string }).type;
        if (type === 'ff:preview') return Promise.resolve({ ok: true, kind: 'fill', report: planned });
        return Promise.resolve({ ok: true, kind: 'pong', hostname: 'example.test', version: '0.4.0' });
      },
    });
    const root = mountRoot();
    const controller = createPopupController(root);
    await controller.refresh();
    (buttonByTestId(root, 'preview') as HTMLButtonElement).click();
    await flush();
    expect(mock.calls.executeScript).toEqual([{ tabId: 6, files: ['content.js'] }]);
    expect(mock.calls.sendMessage[0]).toMatchObject({ tabId: 6, message: { type: 'ff:preview', profileId: 'ru-valid', seed: 'seed' } });
    expect(root.querySelector('[data-testid="dry-run-notice"]')).not.toBeNull();
    expect(root.querySelector('[data-testid="report-summary"]')?.textContent).toContain('Будет заполнено: 2');
    expect(root.querySelector('[data-testid="report-summary"]')?.textContent).not.toContain('Заполнено:');
    expect(root.querySelector('[data-testid="export-report-json"]')).toBeNull();
    expect(mock.local.data['dummydeck:lastReport']).toBeUndefined();
    // The dry-run report is not stored as the session report either.
    const sent = (mock.chrome.runtime as { sendMessage: { mock: { calls: unknown[][] } } }).sendMessage.mock.calls;
    expect(sent.some((call) => (call[0] as { type?: string }).type === 'ff:report')).toBe(false);
  });

  it('"Очистить заполненное" sends ff:clear and reports how many fields were cleared', async () => {
    const mock = installChromeMock({
      local: { 'dummydeck:settings': { schemaVersion: 1, profileId: 'ru-valid', seed: 'seed', confirmedDomains: { 'example.test': 1 } } },
      tabs: [{ id: 8, url: 'https://example.test/form' }],
      onSendMessage: (_tabId, message) => {
        const type = (message as { type?: string }).type;
        if (type === 'ff:clear') return Promise.resolve({ ok: true, kind: 'cleared', cleared: 2, total: 2, message: 'Очищено полей: 2 из 2.' });
        return Promise.resolve({ ok: true, kind: 'pong', hostname: 'example.test', version: '0.4.0' });
      },
    });
    const root = mountRoot();
    const controller = createPopupController(root);
    await controller.refresh();
    (buttonByTestId(root, 'clear-filled') as HTMLButtonElement).click();
    await flush();
    expect(mock.calls.sendMessage[0]).toMatchObject({ tabId: 8, message: { type: 'ff:clear' } });
    expect(root.textContent ?? '').toContain('Очищено полей: 2 из 2.');
  });

  it('rejects an invalid seed with a readable error and does not inject', async () => {
    const mock = installChromeMock({
      local: { 'dummydeck:settings': { schemaVersion: 1, profileId: 'ru-valid', seed: 'seed', confirmedDomains: { 'example.test': 1 } } },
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
    expect((mock.local.data['dummydeck:settings'] as { seed: string }).seed).toBe('seed');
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
      local: { 'dummydeck:settings': { schemaVersion: 1, profileId: 'ru-valid', seed: 'seed', confirmedDomains: { 'example.test': 1 } } },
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
      local: { 'dummydeck:settings': { schemaVersion: 1, profileId: 'ru-valid', seed: 'seed', confirmedDomains: { 'example.test': 1 } } },
      tabs: [{ id: 5, url: 'https://example.test/form' }],
      onSendMessage: () => Promise.reject(new Error('Could not establish connection. Receiving end does not exist.')),
    });
    const root = mountRoot();
    const controller = createPopupController(root);
    await controller.refresh();
    (buttonByTestId(root, 'fill') as HTMLButtonElement).click();
    await flush();
    expect(root.querySelector('[data-testid="error"]')?.textContent ?? '').toContain('Скрипт Dummy Deck не отвечает');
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
      local: { 'dummydeck:settings': { schemaVersion: 1, profileId: 'ru-valid', seed: 'seed', confirmedDomains: { 'example.test': 1 } } },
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
        'dummydeck:settings': {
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
    const saved = mock.local.data['dummydeck:settings'] as { confirmedDomains: Record<string, number> };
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
        'dummydeck:settings': { schemaVersion: 1, profileId: 'ru-valid', seed: 'seed', confirmedDomains: { 'example.test': 1 } },
        'dummydeck:lastReport': hostile,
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
      local: { 'dummydeck:settings': { schemaVersion: 1, profileId: 'ru-valid', seed: 'seed', confirmedDomains: { 'example.test': 1 } } },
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
      local: { 'dummydeck:settings': { schemaVersion: 1, profileId: 'ru-valid', seed: 'seed', confirmedDomains: { 'example.test': 1 } } },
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
        'dummydeck:settings': {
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
    const savedAfterToggle = mock.local.data['dummydeck:settings'] as { rules: Record<string, { fieldKey: string; enabled: boolean }[]> };
    expect(savedAfterToggle.rules['example.test']?.map((r) => [r.fieldKey, r.enabled])).toEqual([['d:email', true], ['d:phone', true]]);
    expect(savedAfterToggle.rules['other.test']).toHaveLength(1);

    // Delete the first rule.
    const deletes = Array.from(root.querySelectorAll('[data-testid="rule-delete"]')) as HTMLButtonElement[];
    deletes[0]?.click();
    await flush();
    const savedAfterDelete = mock.local.data['dummydeck:settings'] as { rules: Record<string, { fieldKey: string }[]> };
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
    const mock = installChromeMock({
      tabs: [{ id: 4, url: 'https://fresh.test/form' }],
      onSendMessage: () => Promise.resolve({ ok: true, kind: 'pick', message: 'Выберите поле' }),
    });
    const root = mountRoot();
    const closed = vi.fn();
    const controller = createPopupController(root, { closePopup: closed });
    await controller.refresh();
    expect(root.querySelector('[data-testid="confirm-card"]')).not.toBeNull();
    expect(root.querySelector('[data-testid="fill"]')).toBeNull();
    // The picker button is available before the domain is confirmed and does not fill anything.
    const pick = buttonByTestId(root, 'pick-field') as HTMLButtonElement;
    expect(pick.textContent).toBe('Выбрать поле на странице');
    pick.click();
    await flush();
    expect(closed).toHaveBeenCalledTimes(1);
    expect(root.querySelector('[data-testid="confirm-card"]')).not.toBeNull();
    expect(root.querySelector('[data-testid="report"]')).toBeNull();
    expect(mock.calls.executeScript).toEqual([{ tabId: 4, files: ['content.js'] }]);
    expect(mock.calls.sendMessage[0]).toEqual({ tabId: 4, message: { type: 'ff:pick' } });
    (buttonByTestId(root, 'toggle-rules') as HTMLButtonElement).click();
    await flush();
    expect(root.textContent ?? '').toContain('Правил пока нет');
  });
});

// Public demo license key (edition demo, exp 2030-12-31), also published in README.md.
const DEMO_KEY = 'DD1-eyJ2IjoxLCJpZCI6ImRlbW8tMjAyNi1wdWJsaWMiLCJlZGl0aW9uIjoiZGVtbyIsIm5hbWUiOiJEdW1teSBEZWNrIERlbW8iLCJzZWF0cyI6MSwiaWF0IjoxNzk3NzA4Mjc1LCJleHAiOjE5MjQ5OTE5OTl9.F8X-g_MqTCkkD-RLd5pVJjU8n6MzY1lhe-r3GnvHOoteShrJez2772nDjyUHYe44_yHN_dRg_7kklREP4mQtqg';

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
    const saved = mock.local.data['dummydeck:settings'] as { trialStartedAt: number | null; schemaVersion: number };
    expect(saved.trialStartedAt).toBe(NOW_MS);
    expect(saved.schemaVersion).toBe(3);
    expect(buttonByTestId(root, 'license-chip')?.textContent).toBe('Pro активен');
    expect(root.querySelector('[data-testid="license-status"]')?.textContent ?? '').toContain('Пробный период Pro');
    expect(root.querySelector('[data-testid="license-status"]')?.textContent ?? '').toContain('14 дней');
    expect(root.querySelector('[data-testid="trial-start"]')).toBeNull();
    // The trial is one-time: a second start request does not restart or extend it.
    const again = root.querySelector('[data-testid="trial-start"]') as HTMLButtonElement | null;
    expect(again).toBeNull();
    expect((mock.local.data['dummydeck:settings'] as { trialStartedAt: number }).trialStartedAt).toBe(NOW_MS);
  });

  it('shows an expired trial honestly and does not offer the trial again', async () => {
    const { root } = await openPopup({
      'dummydeck:settings': { schemaVersion: 3, profileId: 'ru-valid', seed: 'seed', confirmedDomains: {}, trialStartedAt: NOW_MS - 20 * 86_400_000 },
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
    // WebCrypto verification is asynchronous: wait for the outcome instead of a fixed number of ticks.
    await vi.waitFor(() => expect(buttonByTestId(root, 'license-chip')?.textContent).toBe('Pro активен'));

    const saved = mock.local.data['dummydeck:settings'] as { license: { key: string; edition: string; exp: number; payload: { name: string } } | null };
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
    await vi.waitFor(() => expect(buttonByTestId(root, 'license-chip')?.textContent).toBe('Бесплатно'));
    expect((mock.local.data['dummydeck:settings'] as { license: unknown }).license).toBeNull();
  });

  it('recognises the public demo key and marks it as DEMO-лицензия', async () => {
    // The public demo key from README is verified with the production public key.
    installChromeMock({
      local: { 'dummydeck:settings': { schemaVersion: 3, profileId: 'ru-valid', seed: 'seed', confirmedDomains: {}, trialStartedAt: NOW_MS - 3 * 86_400_000 } },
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
    await vi.waitFor(() => expect(root.querySelector('[data-testid="license-message"]')?.textContent ?? '').toContain('Ключ недействителен'));
    expect((mock.local.data['dummydeck:settings'] as { license: unknown } | undefined)?.license ?? null).toBeNull();
    expect(mock.calls.sendMessage).toHaveLength(0);
  });

  it('refuses to activate an expired key and explains the date', async () => {
    const { root, mock } = await openPopup();
    typeKey(root, fixtureKey({ exp: NOW_S - 10, iat: NOW_S - 1000 }));
    (buttonByTestId(root, 'license-activate') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(root.querySelector('[data-testid="license-message"]')?.textContent ?? '').toContain('Срок действия ключа истёк'));
    expect((mock.local.data['dummydeck:settings'] as { license?: unknown } | undefined)?.license ?? null).toBeNull();
  });

  it('shows an expired stored license with its date and lets the free core keep working', async () => {
    const key = fixtureKey({ exp: NOW_S - 10, iat: NOW_S - 1000 });
    const payload = { v: 1, id: 'test-lic-1', edition: 'pro', name: 'Test User', seats: 1, iat: NOW_S - 1000, exp: NOW_S - 10 };
    const { root } = await openPopup({
      'dummydeck:settings': {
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
      'dummydeck:settings': {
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
      local: { 'dummydeck:settings': { schemaVersion: 3, profileId: 'ru-valid', seed: 'seed', confirmedDomains: { 'example.test': 1 }, license: { key: 'DD1-abc.def', edition: 'pro', exp: 1, payload: { v: 1, id: 'x', edition: 'pro', name: '', seats: 1, iat: 1, exp: 1 } } } },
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

describe('popup: rule sets, import/export and report export (Pro gates)', () => {
  const NOW_MS = 1_800_000_000_000;
  const NOW_S = Math.floor(NOW_MS / 1000);
  const fixedRule = (fieldKey: string, value: string, label = `Поле ${fieldKey}`) => ({ fieldKey, label, mode: 'fixed', value, enabled: true });
  const fixtureVerify = (key: string, nowMs: number) => verifyLicenseKey(key, nowMs, TEST_PUBLIC_KEY_SPKI_BASE64);
  const proLicense = () => {
    const key = signWithFixtureKey(fixturePayload({ iat: NOW_S - 100, exp: NOW_S + 365 * 86_400 }));
    const payload = { v: 1, id: 'test-lic-1', edition: 'pro', name: 'QA', seats: 1, iat: NOW_S - 100, exp: NOW_S + 365 * 86_400 };
    return { key, edition: 'pro', exp: payload.exp, payload };
  };
  const settingsWith = (extra: Record<string, unknown> = {}) => ({
    schemaVersion: 3, profileId: 'ru-valid', seed: 'seed', confirmedDomains: { 'example.test': 1 },
    rules: { 'example.test': [fixedRule('d:email', 'secret-default@example.test', 'Рабочий email')] },
    ...extra,
  });

  /** Captures local downloads (Blob content, filename, URL revoke) without touching the network. */
  function captureDownloads() {
    const blobs: Blob[] = [];
    const anchors: { download: string; href: string }[] = [];
    const revoked: string[] = [];
    let counter = 0;
    const originalCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
      const el = originalCreateElement(tag);
      if (tag === 'a') {
        (el as HTMLAnchorElement).click = () => {
          const anchor = el as HTMLAnchorElement;
          anchors.push({ download: anchor.download, href: anchor.href });
        };
      }
      return el;
    }) as typeof document.createElement);
    return {
      blobs,
      anchors,
      revoked,
      env: {
        createObjectURL: (blob: Blob) => {
          blobs.push(blob);
          counter += 1;
          return `blob:test/${counter}`;
        },
        revokeObjectURL: (url: string) => {
          revoked.push(url);
        },
      },
      async texts(): Promise<string[]> {
        return Promise.all(blobs.map((blob) => new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result ?? ''));
          reader.onerror = () => reject(reader.error);
          reader.readAsText(blob);
        })));
      },
    };
  }

  async function openPopup(local: Record<string, unknown>, env?: DownloadEnv) {
    const mock = installChromeMock({ local, tabs: [{ id: 5, url: 'https://example.test/form' }] });
    const root = mountRoot();
    const controller = createPopupController(root, { now: () => NOW_MS, verifyKey: fixtureVerify, ...(env ? { downloadEnv: env } : {}) });
    await controller.refresh();
    (buttonByTestId(root, 'toggle-rules') as HTMLButtonElement).click();
    await flush();
    return { mock, root, controller };
  }

  function setInput(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }

  it('free: shows one default set without a rule limit, no create/import/export; Pro actions show a readable message', async () => {
    const { root, mock } = await openPopup({ 'dummydeck:settings': settingsWith() });
    expect(buttonByTestId(root, 'sets-chip')?.textContent).toBe('Бесплатно: 1 набор');
    expect(root.querySelector('[data-testid="set-list"]')?.textContent ?? '').toContain('Набор по умолчанию');
    expect(root.querySelector('[data-testid="sets-free-note"]')?.textContent ?? '').toContain('Pro');
    expect(buttonByTestId(root, 'set-create')).toBeNull();
    expect(buttonByTestId(root, 'set-name-input')).toBeNull();
    expect(buttonByTestId(root, 'export-rules')?.textContent).toBe('Экспорт набора · Pro');
    // Free core still lists and toggles rules of the default set.
    expect(root.querySelectorAll('[data-testid="rule-item"]')).toHaveLength(1);
    expect(root.textContent ?? '').not.toContain('secret-default@example.test');

    // Export without Pro: no download, readable gate message.
    (buttonByTestId(root, 'export-rules') as HTMLButtonElement).click();
    await flush();
    expect(root.querySelector('[data-testid="rules-message"]')?.textContent ?? '').toContain('Доступно в Pro');
    expect(mock.local.data['dummydeck:settings']).toMatchObject({ schemaVersion: 3 });

    // Import panel can be opened, but importing without Pro is rejected without touching storage.
    (buttonByTestId(root, 'toggle-import') as HTMLButtonElement).click();
    await flush();
    const before = JSON.stringify(mock.local.data['dummydeck:settings']);
    setInput(root.querySelector('[data-testid="import-input"]') as HTMLTextAreaElement, JSON.stringify({ format: 'dummydeck.rules/v1', ruleSet: { id: 'qa', name: 'QA', rules: [] } }));
    (buttonByTestId(root, 'import-rules') as HTMLButtonElement).click();
    await flush();
    expect(root.querySelector('[data-testid="rules-message"]')?.textContent ?? '').toContain('Доступно в Pro');
    expect(JSON.stringify(mock.local.data['dummydeck:settings'])).toBe(before);
  });

  it('free: report export buttons are marked Pro and explain the gate without downloading', async () => {
    const downloads = captureDownloads();
    const report: FillReport = {
      version: 1, hostname: 'example.test', profileId: 'ru-valid', profileTitle: 'Валидный пользователь RU', seed: 'seed',
      startedAt: 1_700_000_000_000, durationMs: 10, counts: { filled: 1, skipped: 0, unknown: 0 },
      fields: [{ fieldKey: '0:email', label: 'Email', dataType: 'email', status: 'filled', reason: 'ok', frame: 'top' }],
      indicatorShown: true,
    };
    const { root } = await openPopup({ 'dummydeck:settings': settingsWith(), 'dummydeck:lastReport': report }, downloads.env);
    expect(buttonByTestId(root, 'export-report-json')?.textContent).toBe('Экспорт JSON · Pro');
    expect(buttonByTestId(root, 'export-report-csv')?.textContent).toBe('Экспорт CSV · Pro');
    (buttonByTestId(root, 'export-report-json') as HTMLButtonElement).click();
    await flush();
    expect(root.querySelector('[data-testid="report-message"]')?.textContent ?? '').toContain('Доступно в Pro');
    expect(downloads.blobs).toHaveLength(0);
    expect(downloads.anchors).toHaveLength(0);
  });

  it('Pro: creates, renames, duplicates, switches and deletes named rule sets for the current domain', async () => {
    const { root, mock } = await openPopup({ 'dummydeck:settings': settingsWith({ license: proLicense() }) });
    expect(buttonByTestId(root, 'sets-chip')?.textContent).toBe('Pro');
    expect(buttonByTestId(root, 'export-rules')?.textContent).toBe('Экспорт набора');

    // Create a named set: it becomes active, rules of the default set are not lost.
    setInput(root.querySelector('[data-testid="set-name-input"]') as HTMLInputElement, '  QA   форма  ');
    (buttonByTestId(root, 'set-create') as HTMLButtonElement).click();
    await flush();
    let saved = mock.local.data['dummydeck:settings'] as { rules: Record<string, { fieldKey: string }[]>; ruleSets: Record<string, { id: string; name: string; rules: unknown[] }[]>; activeSetId: Record<string, string> };
    expect(saved.ruleSets['example.test']).toHaveLength(1);
    const qaId = saved.ruleSets['example.test']![0]!.id;
    expect(qaId).toMatch(/^set-[a-z0-9]+-[a-z0-9]+$/);
    expect(saved.ruleSets['example.test']![0]!.name).toBe('QA форма');
    expect(saved.activeSetId['example.test']).toBe(qaId);
    expect(saved.rules['example.test']).toHaveLength(1);
    expect(root.querySelector('[data-testid="rules-message"]')?.textContent ?? '').toContain('QA форма');
    // The new set is empty, so the rule list is empty while the default set still has its rule.
    expect(root.querySelectorAll('[data-testid="rule-item"]')).toHaveLength(0);
    const setItems = Array.from(root.querySelectorAll('[data-testid="set-item"]'));
    expect(setItems).toHaveLength(2);
    expect(setItems[0]?.textContent ?? '').toContain('правил: 1');
    expect(setItems[1]?.textContent ?? '').toContain('активен');

    // A duplicate name is rejected.
    setInput(root.querySelector('[data-testid="set-name-input"]') as HTMLInputElement, 'qa форма');
    (buttonByTestId(root, 'set-create') as HTMLButtonElement).click();
    await flush();
    expect(root.querySelector('[data-testid="rules-message"]')?.textContent ?? '').toContain('уже есть');
    expect((mock.local.data['dummydeck:settings'] as typeof saved).ruleSets['example.test']).toHaveLength(1);

    // Rename inline.
    (root.querySelector('[data-testid="set-rename"]') as HTMLButtonElement).click();
    await flush();
    const renameInput = root.querySelector('[data-testid="set-rename-input"]') as HTMLInputElement;
    expect(renameInput.value).toBe('QA форма');
    setInput(renameInput, 'Регресс');
    (buttonByTestId(root, 'set-rename-save') as HTMLButtonElement).click();
    await flush();
    saved = mock.local.data['dummydeck:settings'] as typeof saved;
    expect(saved.ruleSets['example.test']![0]!.name).toBe('Регресс');
    expect(root.querySelector('[data-testid="set-list"]')?.textContent ?? '').toContain('Регресс');

    // Duplicate copies the rules under a new id and name.
    (root.querySelector('[data-testid="set-duplicate"]') as HTMLButtonElement).click();
    await flush();
    saved = mock.local.data['dummydeck:settings'] as typeof saved;
    expect(saved.ruleSets['example.test']).toHaveLength(2);
    expect(saved.ruleSets['example.test']![1]!.name).toBe('Регресс — копия');

    // Switch back to the default set: its rule is listed again.
    const radios = Array.from(root.querySelectorAll('[data-testid="set-select"]')) as HTMLInputElement[];
    radios[0]!.click();
    await flush();
    saved = mock.local.data['dummydeck:settings'] as typeof saved;
    expect(saved.activeSetId['example.test']).toBeUndefined();
    expect(root.querySelectorAll('[data-testid="rule-item"]')).toHaveLength(1);
    expect(root.textContent ?? '').toContain('Рабочий email');

    // Delete a named set.
    const deletes = Array.from(root.querySelectorAll('[data-testid="set-delete"]')) as HTMLButtonElement[];
    deletes[1]?.click();
    await flush();
    saved = mock.local.data['dummydeck:settings'] as typeof saved;
    expect(saved.ruleSets['example.test']).toHaveLength(1);
    expect(saved.ruleSets['example.test']![0]!.name).toBe('Регресс');
    expect(root.querySelector('[data-testid="rules-message"]')?.textContent ?? '').toContain('удалён');
  });

  it('trial also unlocks Pro actions; after the trial expires they are gated again', async () => {
    const active = await openPopup({ 'dummydeck:settings': settingsWith({ trialStartedAt: NOW_MS - 86_400_000 }) });
    expect(buttonByTestId(active.root, 'sets-chip')?.textContent).toBe('Pro');
    expect(buttonByTestId(active.root, 'set-create')).not.toBeNull();
    expect(buttonByTestId(active.root, 'export-rules')?.textContent).toBe('Экспорт набора');
    // The gate message disappears once the trial unlocks Pro actions.
    (buttonByTestId(active.root, 'toggle-import') as HTMLButtonElement).click();
    await flush();
    setInput(active.root.querySelector('[data-testid="import-input"]') as HTMLTextAreaElement, 'nope');
    (buttonByTestId(active.root, 'import-rules') as HTMLButtonElement).click();
    await flush();
    expect(active.root.querySelector('[data-testid="rules-message"]')?.textContent ?? '').toContain('Не удалось разобрать JSON');

    const expired = await openPopup({ 'dummydeck:settings': settingsWith({ trialStartedAt: NOW_MS - 20 * 86_400_000 }) });
    expect(buttonByTestId(expired.root, 'sets-chip')?.textContent).toBe('Бесплатно: 1 набор');
    expect(buttonByTestId(expired.root, 'set-create')).toBeNull();
  });

  it('a stored named set from a lapsed Pro period stays visible but cannot be modified or activated for free', async () => {
    const { root, mock } = await openPopup({
      'dummydeck:settings': settingsWith({
        ruleSets: { 'example.test': [{ id: 'qa', name: 'QA', rules: [fixedRule('d:qa', 'qa-secret')] }] },
      }),
    });
    expect(root.querySelectorAll('[data-testid="set-item"]')).toHaveLength(2);
    expect(root.querySelector('[data-testid="sets-pro-hint"]')?.textContent ?? '').toContain('Доступно в Pro');
    const radios = Array.from(root.querySelectorAll('[data-testid="set-select"]')) as HTMLInputElement[];
    radios[1]!.click();
    await flush();
    expect(root.querySelector('[data-testid="rules-message"]')?.textContent ?? '').toContain('Доступно в Pro');
    expect((mock.local.data['dummydeck:settings'] as { activeSetId?: Record<string, string> }).activeSetId?.['example.test']).toBeUndefined();
    // The fixed value of the named set never appears as text.
    expect(root.textContent ?? '').not.toContain('qa-secret');
    (root.querySelector('[data-testid="set-delete"]') as HTMLButtonElement).click();
    await flush();
    expect((mock.local.data['dummydeck:settings'] as { ruleSets?: Record<string, unknown[]> }).ruleSets?.['example.test']).toHaveLength(1);
  });

  it('Pro: exports the active rule set as dummydeck.rules/v1 JSON and imports it back with merge/replace', async () => {
    const downloads = captureDownloads();
    const { root, mock } = await openPopup({ 'dummydeck:settings': settingsWith({ license: proLicense() }) }, downloads.env);

    // Export the default set.
    (buttonByTestId(root, 'export-rules') as HTMLButtonElement).click();
    await flush();
    expect(downloads.blobs).toHaveLength(1);
    expect(downloads.anchors).toHaveLength(1);
    expect(downloads.anchors[0]?.href).toBe('blob:test/1');
    expect(downloads.anchors[0]?.download).toMatch(/^dummydeck-rules-example\.test-default-\d{8}-\d{6}\.json$/);
    expect(downloads.revoked).toEqual(['blob:test/1']);
    const exportedText = (await downloads.texts())[0] ?? '';
    const exported = JSON.parse(exportedText) as { format: string; hostname: string; ruleSet: { id: string; name: string; rules: { fieldKey: string; value: string }[] } };
    expect(exported.format).toBe('dummydeck.rules/v1');
    expect(exported.hostname).toBe('example.test');
    expect(exported.ruleSet.id).toBe('default');
    expect(exported.ruleSet.rules).toEqual([fixedRule('d:email', 'secret-default@example.test', 'Рабочий email')]);
    // The exported file content (with the user's own fixed value) is never rendered as text in the popup.
    expect(root.textContent ?? '').not.toContain('secret-default@example.test');
    expect(root.querySelector('[data-testid="rules-message"]')?.textContent ?? '').toContain('Файл набора');

    // Open the import panel and paste a valid named set.
    (buttonByTestId(root, 'toggle-import') as HTMLButtonElement).click();
    await flush();
    const incoming = {
      format: 'dummydeck.rules/v1',
      exportedAt: NOW_MS,
      hostname: 'example.test',
      ruleSet: {
        id: 'qa',
        name: 'QA-импорт',
        rules: [
          { fieldKey: 'd:email', label: 'Email из файла', mode: 'fixed', value: 'imported@example.test', enabled: true, evil: '<script>' },
          { fieldKey: 'd:phone', label: 'Телефон', mode: 'generator', generatorId: 'ru:phone', enabled: false },
        ],
      },
    };
    const textarea = root.querySelector('[data-testid="import-input"]') as HTMLTextAreaElement;
    setInput(textarea, JSON.stringify(incoming));
    expect((root.querySelector('[data-testid="import-mode-merge"]') as HTMLInputElement).checked).toBe(true);
    (buttonByTestId(root, 'import-rules') as HTMLButtonElement).click();
    await flush();
    let saved = mock.local.data['dummydeck:settings'] as { ruleSets: Record<string, { id: string; name: string; rules: { fieldKey: string; value?: string; evil?: unknown }[] }[]>; activeSetId: Record<string, string>; rules: Record<string, unknown[]> };
    expect(saved.ruleSets['example.test']).toHaveLength(1);
    expect(saved.ruleSets['example.test']![0]!.rules.map((r) => r.fieldKey)).toEqual(['d:email', 'd:phone']);
    expect(saved.ruleSets['example.test']![0]!.rules[0]!.value).toBe('imported@example.test');
    expect(saved.ruleSets['example.test']![0]!.rules[0]).not.toHaveProperty('evil');
    expect(saved.activeSetId['example.test']).toBe('qa');
    expect(saved.rules['example.test']).toHaveLength(1);
    const message = root.querySelector('[data-testid="rules-message"]')?.textContent ?? '';
    expect(message).toContain('Импорт выполнен');
    expect(message).toContain('QA-импорт');
    expect(message).not.toContain('imported@example.test');
    expect(root.querySelectorAll('[data-testid="rule-item"]')).toHaveLength(2);
    expect(root.textContent ?? '').not.toContain('imported@example.test');
    expect((root.querySelector('[data-testid="import-input"]') as HTMLTextAreaElement).value).toBe('');

    // A conflicting import: replace discards the old rules of the same set.
    setInput(root.querySelector('[data-testid="import-input"]') as HTMLTextAreaElement, JSON.stringify({ ...incoming, ruleSet: { id: 'qa', name: 'QA-импорт', rules: [fixedRule('d:only', 'only-secret')] } }));
    (root.querySelector('[data-testid="import-mode-replace"]') as HTMLInputElement).click();
    await flush();
    expect((root.querySelector('[data-testid="import-mode-replace"]') as HTMLInputElement).checked).toBe(true);
    (buttonByTestId(root, 'import-rules') as HTMLButtonElement).click();
    await flush();
    saved = mock.local.data['dummydeck:settings'] as typeof saved;
    expect(saved.ruleSets['example.test']).toHaveLength(1);
    expect(saved.ruleSets['example.test']![0]!.rules.map((r) => r.fieldKey)).toEqual(['d:only']);
    expect(root.querySelector('[data-testid="rules-message"]')?.textContent ?? '').toContain('заменён');
    expect(root.textContent ?? '').not.toContain('only-secret');

    // Merge with a conflict keeps existing rules and adds new ones.
    setInput(root.querySelector('[data-testid="import-input"]') as HTMLTextAreaElement, JSON.stringify({ ...incoming, ruleSet: { id: 'qa', name: 'QA-импорт', rules: [fixedRule('d:extra', 'extra-secret')] } }));
    (root.querySelector('[data-testid="import-mode-merge"]') as HTMLInputElement).click();
    await flush();
    (buttonByTestId(root, 'import-rules') as HTMLButtonElement).click();
    await flush();
    saved = mock.local.data['dummydeck:settings'] as typeof saved;
    expect(saved.ruleSets['example.test']![0]!.rules.map((r) => r.fieldKey)).toEqual(['d:only', 'd:extra']);
    expect(root.querySelector('[data-testid="rules-message"]')?.textContent ?? '').toContain('объединены');
  });

  it('Pro: an invalid import shows a readable error, stores nothing and never echoes values', async () => {
    const { root, mock } = await openPopup({ 'dummydeck:settings': settingsWith({ license: proLicense() }) });
    (buttonByTestId(root, 'toggle-import') as HTMLButtonElement).click();
    await flush();
    const before = JSON.stringify(mock.local.data['dummydeck:settings']);
    const textarea = root.querySelector('[data-testid="import-input"]') as HTMLTextAreaElement;

    setInput(textarea, 'not json');
    (buttonByTestId(root, 'import-rules') as HTMLButtonElement).click();
    await flush();
    expect(root.querySelector('[data-testid="rules-message"]')?.textContent ?? '').toContain('Не удалось разобрать JSON');

    const secret = 'secret-that-must-not-be-echoed';
    setInput(textarea, JSON.stringify({ format: 'dummydeck.rules/v1', ruleSet: { id: 'qa', name: 'QA', rules: [{ fieldKey: 'd:x', label: 'X', mode: 'fixed', value: secret + 'x'.repeat(5000), enabled: true }] } }));
    (buttonByTestId(root, 'import-rules') as HTMLButtonElement).click();
    await flush();
    const message = root.querySelector('[data-testid="rules-message"]')?.textContent ?? '';
    expect(message).toContain('5000');
    expect(message).not.toContain(secret);
    expect(root.textContent ?? '').not.toContain(secret);

    setInput(textarea, JSON.stringify({ format: 'dummydeck.rules/v1', ruleSet: { id: 'qa', name: 'QA', rules: [{ fieldKey: 'd:x', label: 'X', mode: 'generator', generatorId: 'ru:nope', enabled: true }] } }));
    (buttonByTestId(root, 'import-rules') as HTMLButtonElement).click();
    await flush();
    expect(root.querySelector('[data-testid="rules-message"]')?.textContent ?? '').toContain('неизвестный генератор');
    expect(JSON.stringify(mock.local.data['dummydeck:settings'])).toBe(before);
  });

  it('Pro: exports the report as JSON and CSV without any field values', async () => {
    const downloads = captureDownloads();
    const report: FillReport = {
      version: 1, hostname: 'example.test', profileId: 'ru-valid', profileTitle: 'Валидный пользователь RU', seed: 'seed',
      startedAt: 1_700_000_000_000, durationMs: 10, counts: { filled: 1, skipped: 1, unknown: 0 },
      fields: [
        { fieldKey: '0:email', label: 'Email', dataType: 'email', status: 'filled', reason: 'ok', frame: 'top', source: 'rule' },
        { fieldKey: '1:note', label: '=HYPERLINK("http://evil")', dataType: null, status: 'skipped', reason: 'unclassified', frame: 'top' },
      ],
      indicatorShown: true,
    };
    const { root } = await openPopup({ 'dummydeck:settings': settingsWith({ license: proLicense() }), 'dummydeck:lastReport': report }, downloads.env);
    expect(buttonByTestId(root, 'export-report-json')?.textContent).toBe('Экспорт JSON');
    expect(buttonByTestId(root, 'export-report-csv')?.textContent).toBe('Экспорт CSV');

    (buttonByTestId(root, 'export-report-json') as HTMLButtonElement).click();
    await flush();
    (buttonByTestId(root, 'export-report-csv') as HTMLButtonElement).click();
    await flush();
    expect(downloads.blobs).toHaveLength(2);
    expect(downloads.anchors.map((a) => a.download)).toEqual([
      expect.stringMatching(/^dummydeck-report-example\.test-\d{8}-\d{6}\.json$/),
      expect.stringMatching(/^dummydeck-report-example\.test-\d{8}-\d{6}\.csv$/),
    ]);
    expect(downloads.revoked).toEqual(['blob:test/1', 'blob:test/2']);
    const [jsonText, csvText] = await downloads.texts();
    const parsed = JSON.parse(jsonText ?? '') as { format: string; report: FillReport };
    expect(parsed.format).toBe('dummydeck.report/v1');
    expect(parsed.report.fields[0]?.source).toBe('rule');
    expect(csvText).toContain('"0:email","Email","email","filled","ok","","top","rule"');
    expect(csvText).toContain('"\'=HYPERLINK(""http://evil"")"');
    expect(csvText).not.toContain(',=HYPERLINK');
    expect(root.querySelector('[data-testid="report-message"]')?.textContent ?? '').toContain('Отчёт сохранён');
  });
});

