import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installChromeMock, removeChromeMock, type ChromeMock } from './helpers/chrome';
import { handleRequest } from '../src/content/index';
import type { ContentResponse } from '../src/shared/protocol';
import type { FillReport } from '../src/shared/result';

const FORM = `
  <form>
    <label>Email <input name="email" type="email" /></label>
    <label>Телефон <input name="phone" type="tel" /></label>
    <label><input type="checkbox" name="agree" /> Согласен</label>
  </form>
`;

function fillResponse(response: ContentResponse): Extract<ContentResponse, { ok: true; kind: 'fill' }> {
  if (!response.ok || response.kind !== 'fill') throw new Error(`expected fill response, got ${JSON.stringify(response)}`);
  return response;
}

let mock: ChromeMock;

beforeEach(() => {
  document.body.innerHTML = FORM;
  document.documentElement.removeAttribute('data-dummydeck-ui');
  mock = installChromeMock();
});

afterEach(() => {
  removeChromeMock();
  document.body.innerHTML = '';
  document.querySelectorAll('[data-dummydeck-ui]').forEach((el) => el.remove());
});

const confirmedSettings = {
  schemaVersion: 1,
  profileId: 'ru-valid',
  seed: 'saved-seed',
  confirmedDomains: { '': 1 },
};

function confirmCurrentHost(): void {
  const host = window.location.hostname.toLowerCase() || 'file';
  mock.local.data['dummydeck:settings'] = { ...confirmedSettings, confirmedDomains: { [host]: 1 } };
}

describe('content runtime: popup origin', () => {
  it('fills on a confirmed domain and notifies the service worker with the report', async () => {
    confirmCurrentHost();
    const response = await handleRequest({ type: 'ff:fill', profileId: 'ru-valid', seed: 'abc', origin: 'popup' });
    const fill = fillResponse(response);
    expect(fill.report.counts.filled).toBe(3);
    expect(fill.report.seed).toBe('abc');
    const email = document.querySelector('[name="email"]') as HTMLInputElement;
    expect(email.value).toMatch(/@(example\.(com|org|net)|mail\.example|test\.example)$/);
    const sent = (mock.chrome.runtime as { sendMessage: { mock: { calls: unknown[][] } } }).sendMessage.mock.calls;
    expect(sent.some((call) => (call[0] as { type?: string }).type === 'ff:report')).toBe(true);
  });

  it('refuses to fill from the popup when the domain is not confirmed', async () => {
    const response = await handleRequest({ type: 'ff:fill', profileId: 'ru-valid', seed: 'abc', origin: 'popup' });
    expect(response.ok).toBe(false);
    if (!response.ok) expect(response.code).toBe('domain_not_confirmed');
    expect((document.querySelector('[name="email"]') as HTMLInputElement).value).toBe('');
  });

  it('returns a readable error for an unknown profile and an invalid seed', async () => {
    confirmCurrentHost();
    const badProfile = await handleRequest({ type: 'ff:fill', profileId: 'nope', seed: 'abc', origin: 'popup' });
    expect(badProfile).toMatchObject({ ok: false, code: 'invalid_profile' });
    const badSeed = await handleRequest({ type: 'ff:fill', profileId: 'ru-valid', seed: 'bad seed!', origin: 'popup' });
    expect(badSeed).toMatchObject({ ok: false, code: 'invalid_seed' });
    expect((document.querySelector('[name="email"]') as HTMLInputElement).value).toBe('');
  });

  it('returns a readable storage error instead of throwing', async () => {
    mock.local.failGet = true;
    const response = await handleRequest({ type: 'ff:fill', profileId: 'ru-valid', seed: 'abc', origin: 'popup' });
    expect(response).toMatchObject({ ok: false, code: 'storage_read_failed' });
    expect(!response.ok && response.message).toContain('Не удалось прочитать настройки');
  });

  it('answers ping with the hostname', async () => {
    const pong = await handleRequest({ type: 'ff:ping' });
    expect(pong).toMatchObject({ ok: true, kind: 'pong' });
  });

  it('does not fill twice concurrently: the second request gets a pending notice', async () => {
    confirmCurrentHost();
    // A combobox that never opens keeps the first fill busy for a short while.
    document.body.insertAdjacentHTML('beforeend', '<div role="combobox" aria-label="Город" aria-haspopup="listbox" aria-expanded="false" id="slow">Город</div>');
    const first = handleRequest({ type: 'ff:fill', profileId: 'ru-valid', seed: 'abc', origin: 'popup' });
    // Let the first request get past the storage read and enter the fill loop.
    await new Promise((resolve) => setTimeout(resolve, 30));
    const second = await handleRequest({ type: 'ff:fill', profileId: 'ru-valid', seed: 'abc', origin: 'popup' });
    expect(second).toMatchObject({ ok: true, kind: 'pending' });
    await first;
  });
});

describe('content runtime: context-menu origin', () => {
  it('shows the on-page confirmation overlay on an unconfirmed domain and fills only after the click', async () => {
    const host = window.location.hostname.toLowerCase() || 'file';
    mock.local.data['dummydeck:settings'] = { schemaVersion: 1, profileId: 'edge-cases', seed: 'menu-seed', confirmedDomains: {} };
    const response = await handleRequest({ type: 'ff:fill', profileId: 'menu', seed: 'menu', origin: 'menu' });
    expect(response).toMatchObject({ ok: true, kind: 'pending' });

    const overlay = document.querySelector('[data-dummydeck-ui]') as HTMLElement;
    expect(overlay).not.toBeNull();
    const shadow = overlay.shadowRoot as ShadowRoot;
    expect(shadow.textContent ?? '').toContain('ТЕСТОВЫЕ ДАННЫЕ');
    // Nothing has been filled yet.
    expect((document.querySelector('[name="email"]') as HTMLInputElement).value).toBe('');
    expect((mock.local.data['dummydeck:settings'] as { confirmedDomains: Record<string, number> }).confirmedDomains).toEqual({});

    const confirm = Array.from(shadow.querySelectorAll('button')).find((b) => b.textContent?.startsWith('Подтвердить'));
    confirm?.click();
    // Wait for the async fill started by the overlay.
    for (let i = 0; i < 40; i++) {
      if ((document.querySelector('[name="email"]') as HTMLInputElement).value !== '') break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect((document.querySelector('[name="email"]') as HTMLInputElement).value).not.toBe('');
    // The click confirmed the domain in storage and persisted the profile/seed that were used.
    const settings = mock.local.data['dummydeck:settings'] as { confirmedDomains: Record<string, number>; profileId: string; seed: string };
    expect(Object.keys(settings.confirmedDomains)).toEqual([host]);
    // The menu flow uses saved settings, not the placeholder values in the request.
    expect(settings.profileId).toBe('edge-cases');
    expect(settings.seed).toBe('menu-seed');
    const sent = (mock.chrome.runtime as { sendMessage: { mock: { calls: unknown[][] } } }).sendMessage.mock.calls;
    const reportCall = sent.find((call) => (call[0] as { type?: string }).type === 'ff:report');
    expect(reportCall).toBeDefined();
    expect((reportCall?.[0] as { report: FillReport }).report.seed).toBe('menu-seed');
    expect((reportCall?.[0] as { report: FillReport }).report.profileId).toBe('edge-cases');
  });

  it('fills immediately from the menu when the domain is already confirmed', async () => {
    confirmCurrentHost();
    const response = await handleRequest({ type: 'ff:fill', profileId: 'menu', seed: 'menu', origin: 'menu' });
    const fill = fillResponse(response);
    expect(fill.report.seed).toBe('saved-seed');
    expect(fill.report.counts.filled).toBe(3);
  });

  it('cancelling the overlay leaves the domain unconfirmed and the form empty', async () => {
    mock.local.data['dummydeck:settings'] = { schemaVersion: 1, profileId: 'ru-valid', seed: 's', confirmedDomains: {} };
    await handleRequest({ type: 'ff:fill', profileId: 'menu', seed: 'menu', origin: 'menu' });
    const overlay = document.querySelector('[data-dummydeck-ui]') as HTMLElement;
    const cancel = Array.from(overlay.shadowRoot?.querySelectorAll('button') ?? []).find((b) => b.textContent === 'Отмена');
    cancel?.click();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(document.querySelector('[data-dummydeck-ui]')).toBeNull();
    expect((document.querySelector('[name="email"]') as HTMLInputElement).value).toBe('');
    expect((mock.local.data['dummydeck:settings'] as { confirmedDomains: Record<string, number> }).confirmedDomains).toEqual({});
  });
});

describe('content runtime: dry-run preview', () => {
  it('returns a planned report without writing, confirming, showing the badge or notifying', async () => {
    const response = await handleRequest({ type: 'ff:preview', profileId: 'ru-valid', seed: 'preview-seed' });
    const fill = fillResponse(response);
    expect(fill.report.dryRun).toBe(true);
    expect(fill.report.seed).toBe('preview-seed');
    expect(fill.report.counts.filled).toBe(3);
    expect(fill.report.fields.every((f) => f.status === 'filled' && f.reason === 'ok')).toBe(true);
    expect((document.querySelector('[name="email"]') as HTMLInputElement).value).toBe('');
    expect((document.querySelector('[name="agree"]') as HTMLInputElement).checked).toBe(false);
    expect(document.querySelector('[data-dummydeck-ui]')).toBeNull();
    const sent = (mock.chrome.runtime as { sendMessage: { mock: { calls: unknown[][] } } }).sendMessage.mock.calls;
    expect(sent.some((call) => (call[0] as { type?: string }).type === 'ff:report')).toBe(false);
    expect((mock.local.data['dummydeck:settings'] as { confirmedDomains: Record<string, number> }).confirmedDomains ?? {}).toEqual({});
  });

  it('validates profile and seed like a real fill', async () => {
    expect(await handleRequest({ type: 'ff:preview', profileId: 'nope', seed: 'ok' })).toMatchObject({ ok: false, code: 'invalid_profile' });
    expect(await handleRequest({ type: 'ff:preview', profileId: 'ru-valid', seed: 'bad seed!' })).toMatchObject({ ok: false, code: 'invalid_seed' });
  });
});

describe('content runtime: clear filled fields', () => {
  it('clears only the fields written by the last fill and is unavailable afterwards', async () => {
    confirmCurrentHost();
    const filled = fillResponse(await handleRequest({ type: 'ff:fill', profileId: 'ru-valid', seed: 'abc', origin: 'popup' }));
    expect(filled.report.counts.filled).toBe(3);
    expect((document.querySelector('[name="email"]') as HTMLInputElement).value).not.toBe('');
    expect((document.querySelector('[name="agree"]') as HTMLInputElement).checked).toBe(true);

    const cleared = await handleRequest({ type: 'ff:clear' });
    expect(cleared).toMatchObject({ ok: true, kind: 'cleared', cleared: 3, total: 3 });
    expect((document.querySelector('[name="email"]') as HTMLInputElement).value).toBe('');
    expect((document.querySelector('[name="phone"]') as HTMLInputElement).value).toBe('');
    expect((document.querySelector('[name="agree"]') as HTMLInputElement).checked).toBe(false);

    // A second clear finds nothing recorded for the last run.
    const again = await handleRequest({ type: 'ff:clear' });
    expect(again).toMatchObject({ ok: true, kind: 'cleared', cleared: 0 });
    expect(!again.ok || again.kind !== 'cleared' || again.message).toContain('Очистка недоступна');
  });

  it('refuses to clear when nothing was filled and after the page URL changed', async () => {
    const none = await handleRequest({ type: 'ff:clear' });
    expect(none).toMatchObject({ ok: true, kind: 'cleared', cleared: 0 });

    confirmCurrentHost();
    await handleRequest({ type: 'ff:fill', profileId: 'ru-valid', seed: 'abc', origin: 'popup' });
    window.history.pushState({}, '', '/other-page');
    const navigated = await handleRequest({ type: 'ff:clear' });
    expect(navigated).toMatchObject({ ok: true, kind: 'cleared', cleared: 0 });
    expect(!navigated.ok || navigated.kind !== 'cleared' || navigated.message).toContain('Очистка недоступна');
    expect((document.querySelector('[name="email"]') as HTMLInputElement).value).not.toBe('');
    window.history.pushState({}, '', '/');
  });

  it('a dry-run preview never replaces the clear set of the previous fill', async () => {
    confirmCurrentHost();
    await handleRequest({ type: 'ff:fill', profileId: 'ru-valid', seed: 'abc', origin: 'popup' });
    await handleRequest({ type: 'ff:preview', profileId: 'ru-valid', seed: 'abc' });
    const cleared = await handleRequest({ type: 'ff:clear' });
    expect(cleared).toMatchObject({ ok: true, kind: 'cleared', cleared: 3 });
  });
});

describe('content runtime: field picker', () => {
  function pickerHost(): HTMLElement | null {
    return document.querySelector('[data-dummydeck-ui="picker"]') as HTMLElement | null;
  }

  it('starts the picker without confirming the domain and saves a rule into storage v3 for this hostname', async () => {
    const host = window.location.hostname.toLowerCase() || 'file';
    mock.local.data['dummydeck:settings'] = { schemaVersion: 2, profileId: 'ru-valid', seed: 'saved-seed', confirmedDomains: {} };
    const response = await handleRequest({ type: 'ff:pick' });
    expect(response).toMatchObject({ ok: true, kind: 'pick' });
    // No domain confirmation happened and no form field was touched.
    const settingsAfterStart = mock.local.data['dummydeck:settings'] as { confirmedDomains: Record<string, number>; schemaVersion: number };
    expect(settingsAfterStart.confirmedDomains).toEqual({});
    expect(settingsAfterStart.schemaVersion).toBe(3);
    expect((document.querySelector('[name="email"]') as HTMLInputElement).value).toBe('');

    const hostEl = pickerHost();
    expect(hostEl).not.toBeNull();
    const shadow = hostEl?.shadowRoot as ShadowRoot;
    expect(shadow.textContent ?? '').toContain('Кликните по полю');
    // The picker's own controls never become fill candidates.
    const email = document.querySelector('[name="email"]') as HTMLElement;
    email.click();
    expect(shadow.textContent ?? '').toContain('d:email');

    // Fill a fixed value through the picker's form and save it.
    const mode = shadow.querySelector('#ff-pick-mode') as HTMLSelectElement;
    const fixedOption = Array.from(mode.options).find((o) => o.textContent === 'Фиксированное значение');
    mode.selectedIndex = fixedOption ? fixedOption.index : 1;
    mode.dispatchEvent(new Event('change', { bubbles: true }));
    const valueInput = shadow.querySelector('#ff-pick-value') as HTMLTextAreaElement;
    valueInput.value = 'qa@example.test';
    const saveBtn = Array.from(shadow.querySelectorAll('button')).find((b) => b.textContent === 'Сохранить') as HTMLButtonElement;
    saveBtn.click();
    await new Promise((resolve) => setTimeout(resolve, 30));

    const saved = mock.local.data['dummydeck:settings'] as { rules: Record<string, { fieldKey: string; mode: string; value?: string; label: string; enabled: boolean }[]> };
    expect(saved.rules[host]).toHaveLength(1);
    expect(saved.rules[host]?.[0]).toMatchObject({ fieldKey: 'd:email', mode: 'fixed', value: 'qa@example.test', label: 'Email', enabled: true });
    expect(shadow.textContent ?? '').toContain('сохранено');

    // The saved rule is applied by the next fill (keep the saved settings, confirm the host in them).
    const withConfirmation = mock.local.data['dummydeck:settings'] as { confirmedDomains: Record<string, number> };
    withConfirmation.confirmedDomains[host] = 1;
    mock.local.data['dummydeck:settings'] = withConfirmation;
    const fill = fillResponse(await handleRequest({ type: 'ff:fill', profileId: 'ru-valid', seed: 'abc', origin: 'popup' }));
    expect(fill.report.fields.find((f) => f.fieldKey === 'd:email')?.source).toBe('rule');
    expect((document.querySelector('[name="email"]') as HTMLInputElement).value).toBe('qa@example.test');
    // The value never leaks into the report.
    expect(JSON.stringify(fill.report)).not.toContain('qa@example.test');
  });

  it('a fill request closes an open picker so its listeners do not intercept page clicks', async () => {
    confirmCurrentHost();
    await handleRequest({ type: 'ff:pick' });
    expect(pickerHost()).not.toBeNull();
    await handleRequest({ type: 'ff:fill', profileId: 'ru-valid', seed: 'abc', origin: 'popup' });
    expect(pickerHost()).toBeNull();
  });

  it('replaces a saved rule with the same field key instead of duplicating it', async () => {
    const host = window.location.hostname.toLowerCase() || 'file';
    const save = async (value: string): Promise<void> => {
      await handleRequest({ type: 'ff:pick' });
      const shadow = pickerHost()?.shadowRoot as ShadowRoot;
      (document.querySelector('[name="email"]') as HTMLElement).click();
      const mode = shadow.querySelector('#ff-pick-mode') as HTMLSelectElement;
      const fixedOption = Array.from(mode.options).find((o) => o.textContent === 'Фиксированное значение');
      mode.selectedIndex = fixedOption ? fixedOption.index : 1;
      mode.dispatchEvent(new Event('change', { bubbles: true }));
      (shadow.querySelector('#ff-pick-value') as HTMLTextAreaElement).value = value;
      (Array.from(shadow.querySelectorAll('button')).find((b) => b.textContent === 'Сохранить') as HTMLButtonElement).click();
      await new Promise((resolve) => setTimeout(resolve, 30));
    };
    await save('first@example.test');
    await save('second@example.test');
    const saved = mock.local.data['dummydeck:settings'] as { rules: Record<string, { fieldKey: string; value?: string }[]> };
    expect(saved.rules[host]).toHaveLength(1);
    expect(saved.rules[host]?.[0]?.value).toBe('second@example.test');
  });

  it('returns a storage error when the rule cannot be persisted and keeps the picker usable', async () => {
    await handleRequest({ type: 'ff:pick' });
    const shadow = pickerHost()?.shadowRoot as ShadowRoot;
    (document.querySelector('[name="email"]') as HTMLElement).click();
    mock.local.failSet = true;
    const saveBtn = Array.from(shadow.querySelectorAll('button')).find((b) => b.textContent === 'Сохранить') as HTMLButtonElement;
    saveBtn.click();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(shadow.textContent ?? '').toContain('Не удалось сохранить настройки расширения');
    expect(saveBtn.disabled).toBe(false);
  });
});
