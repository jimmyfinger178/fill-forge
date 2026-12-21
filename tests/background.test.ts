import { afterEach, describe, expect, it } from 'vitest';
import { installChromeMock, removeChromeMock } from './helpers/chrome';
import { isRestrictedUrl, hostnameFromUrl, sendToContent, injectContent, isDomainConfirmedIn } from '../src/platform/browser';
import type { FillReport } from '../src/shared/result';

function report(overrides: Partial<FillReport> = {}): FillReport {
  return {
    version: 1, hostname: 'example.test', profileId: 'ru-valid', profileTitle: 'Валидный пользователь RU', seed: 's',
    startedAt: 1, durationMs: 1, counts: { filled: 1, skipped: 0, unknown: 0 },
    fields: [{ fieldKey: '0:email', label: 'Email', dataType: 'email', status: 'filled', reason: 'ok', frame: 'top' }],
    indicatorShown: true, ...overrides,
  };
}

afterEach(() => {
  removeChromeMock();
});

describe('platform: URL helpers', () => {
  it('detects restricted pages', () => {
    for (const url of ['chrome://extensions', 'chrome://settings', 'edge://settings', 'about:blank', 'devtools://devtools', 'view-source:https://example.test', 'https://chrome.google.com/webstore', 'https://chromewebstore.google.com/detail/x', 'chrome-extension://abc/popup.html', '']) {
      expect(isRestrictedUrl(url), url).toBe(true);
    }
    for (const url of ['https://example.test/form', 'http://localhost:4173/demo/', 'file:///C:/demo/index.html']) {
      expect(isRestrictedUrl(url), url).toBe(false);
    }
    expect(isRestrictedUrl(undefined)).toBe(true);
  });

  it('extracts hostnames, treating file:// as "file"', () => {
    expect(hostnameFromUrl('https://Example.TEST:8443/path?x=1#y')).toBe('example.test');
    expect(hostnameFromUrl('http://localhost:4173/demo/')).toBe('localhost');
    expect(hostnameFromUrl('file:///C:/demo/index.html')).toBe('file');
    expect(hostnameFromUrl('chrome://extensions')).toBeNull();
    expect(hostnameFromUrl(undefined)).toBeNull();
  });
});

describe('platform: content messaging', () => {
  it('injects content.js into the tab', async () => {
    const mock = installChromeMock();
    const result = await injectContent(42);
    expect(result).toEqual({ ok: true });
    expect(mock.calls.executeScript).toEqual([{ tabId: 42, files: ['content.js'] }]);
  });

  it('maps injection failures to readable errors', async () => {
    installChromeMock({ inject: async () => { throw new Error('Cannot access contents of the page'); } });
    const restricted = await injectContent(1);
    expect(restricted).toMatchObject({ ok: false, code: 'restricted_page' });
    expect(!restricted.ok && restricted.message).toContain('запрещено работать');

    installChromeMock({ inject: async () => { throw new Error('Unknown random failure'); } });
    const failed = await injectContent(1);
    expect(failed).toMatchObject({ ok: false, code: 'injection_failed' });
    expect(!failed.ok && failed.message).toContain('Не удалось подключиться к странице');
  });

  it('returns a typed error when the receiving end is missing', async () => {
    installChromeMock();
    const response = await sendToContent(1, { type: 'ff:ping' });
    expect(response).toMatchObject({ ok: false, kind: 'error', code: 'content_unreachable' });
  });

  it('passes through valid responses and rejects malformed ones', async () => {
    installChromeMock({ onSendMessage: () => Promise.resolve({ ok: true, kind: 'pong', hostname: 'example.test', version: '0.3.0' }) });
    expect(await sendToContent(1, { type: 'ff:ping' })).toMatchObject({ ok: true, kind: 'pong' });

    installChromeMock({ onSendMessage: () => Promise.resolve({ nonsense: true }) });
    expect(await sendToContent(1, { type: 'ff:ping' })).toMatchObject({ ok: false, code: 'content_unreachable' });
  });

  it('times out instead of waiting forever for a silent content script', async () => {
    installChromeMock({ onSendMessage: () => new Promise(() => undefined) });
    const started = Date.now();
    const response = await sendToContent(1, { type: 'ff:ping' }, 1000);
    expect(Date.now() - started).toBeLessThan(2500);
    expect(response).toMatchObject({ ok: false, code: 'content_unreachable' });
  });
});

describe('background service worker wiring', () => {
  // The service worker module registers its listeners once at import time against the
  // first mock; the captured listeners then call the current global chrome mock.
  type InstalledListener = () => void;
  type MessageListener = (m: unknown, s: unknown, r: (v: unknown) => void) => unknown;
  type ClickedListener = (info: { menuItemId: string }, tab: { id: number }) => void;
  type CommandListener = (command: string, tab: { id: number } | undefined) => void;
  interface ChromeShapes {
    runtime: { onInstalled: { addListener: { mock: { calls: unknown[][] } } }; onMessage: { addListener: { mock: { calls: unknown[][] } } } };
    contextMenus: { onClicked: { addListener: { mock: { calls: unknown[][] } } } };
    commands: { onCommand: { addListener: { mock: { calls: unknown[][] } } } };
  }

  // Listeners are registered once, when the service worker module is first imported.
  let listeners: { installed: InstalledListener; onMessage: MessageListener; onClicked: ClickedListener; onCommand: CommandListener } | null = null;
  const capture = async (): Promise<{ installed: InstalledListener; onMessage: MessageListener; onClicked: ClickedListener; onCommand: CommandListener }> => {
    if (listeners) return listeners;
    const mock = installChromeMock();
    await import('../src/background/index');
    const chromeMock = mock.chrome as unknown as ChromeShapes;
    listeners = {
      installed: chromeMock.runtime.onInstalled.addListener.mock.calls[0]?.[0] as InstalledListener,
      onMessage: chromeMock.runtime.onMessage.addListener.mock.calls.at(-1)?.[0] as MessageListener,
      onClicked: chromeMock.contextMenus.onClicked.addListener.mock.calls.at(-1)?.[0] as ClickedListener,
      onCommand: chromeMock.commands.onCommand.addListener.mock.calls.at(-1)?.[0] as CommandListener,
    };
    return listeners;
  };

  it('registers the context menu and handles fill reports by updating the badge and session report', async () => {
    const { installed, onMessage } = await capture();
    const mock = installChromeMock({ tabs: [{ id: 9, url: 'https://example.test/' }] });
    installed();
    const created = (mock.chrome as { contextMenus: { create: { mock: { calls: unknown[][] } } } }).contextMenus.create.mock.calls;
    expect(created.some((call) => (call[0] as { id?: string }).id === 'dummydeck-fill-form')).toBe(true);

    const response = await new Promise((resolve) => {
      onMessage({ type: 'ff:report', report: report() }, {}, resolve);
    });
    expect(response).toEqual({ ok: true });
    expect(mock.calls.badge.some((b) => b.tabId === 9 && b.text === 'T')).toBe(true);
    expect(mock.session.data['dummydeck:sessionReport']).toMatchObject({ hostname: 'example.test' });

    // Unrelated messages are ignored.
    expect(onMessage({ type: 'something-else' }, {}, () => undefined)).toBeUndefined();
    // A report with zero filled fields clears the badge instead of showing "T".
    mock.calls.badge.length = 0;
    const empty = await new Promise((resolve) => {
      onMessage({ type: 'ff:report', report: report({ counts: { filled: 0, skipped: 1, unknown: 0 } }) }, {}, resolve);
    });
    expect(empty).toEqual({ ok: true });
    expect(mock.calls.badge.some((b) => b.text === 'T')).toBe(false);
  });

  it('context-menu click injects the content script and sends a menu-origin fill request', async () => {
    const { onClicked } = await capture();
    const mock = installChromeMock({
      onSendMessage: () => Promise.resolve({ ok: true, kind: 'pending', message: 'Подтвердите домен в окне на странице.' }),
    });
    onClicked({ menuItemId: 'dummydeck-fill-form' }, { id: 11 });
    for (let i = 0; i < 20; i++) {
      if (mock.calls.sendMessage.length > 0) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(mock.calls.executeScript).toEqual([{ tabId: 11, files: ['content.js'] }]);
    expect(mock.calls.sendMessage[0]).toMatchObject({ tabId: 11, message: { type: 'ff:fill', origin: 'menu' } });
    expect(mock.calls.badge.some((b) => b.tabId === 11 && b.text === '?')).toBe(true);
  });

  it('context-menu click reports injection failure through the badge', async () => {
    const { onClicked } = await capture();
    const mock = installChromeMock({ inject: async () => { throw new Error('Cannot access contents of the page'); } });
    onClicked({ menuItemId: 'dummydeck-fill-form' }, { id: 12 });
    for (let i = 0; i < 20; i++) {
      if (mock.calls.badge.length > 0) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(mock.calls.sendMessage).toHaveLength(0);
    expect(mock.calls.badge.some((b) => b.tabId === 12 && b.text === '!')).toBe(true);
  });

  it('keyboard shortcut fill-form injects and requests a menu-origin fill; unknown commands are ignored', async () => {
    const { onCommand } = await capture();
    const mock = installChromeMock({
      local: { 'dummydeck:settings': { schemaVersion: 1, profileId: 'edge-cases', seed: 'keep-me', confirmedDomains: { 'example.test': 1 } } },
      onSendMessage: () => Promise.resolve({ ok: true, kind: 'fill', report: report() }),
    });
    onCommand('something-else', { id: 21 });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(mock.calls.executeScript).toHaveLength(0);

    onCommand('fill-form', { id: 21 });
    for (let i = 0; i < 20; i++) {
      if (mock.calls.sendMessage.length > 0) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(mock.calls.executeScript).toEqual([{ tabId: 21, files: ['content.js'] }]);
    expect(mock.calls.sendMessage[0]).toMatchObject({ tabId: 21, message: { type: 'ff:fill', origin: 'menu' } });
    expect((mock.local.data['dummydeck:settings'] as { seed: string }).seed).toBe('keep-me');
  });

  it('keyboard shortcut fill-new-seed persists a fresh seed before filling', async () => {
    const { onCommand } = await capture();
    const mock = installChromeMock({
      local: { 'dummydeck:settings': { schemaVersion: 1, profileId: 'edge-cases', seed: 'old-seed', confirmedDomains: { 'example.test': 1 } } },
      onSendMessage: () => Promise.resolve({ ok: true, kind: 'fill', report: report() }),
    });
    onCommand('fill-new-seed', { id: 22 });
    for (let i = 0; i < 30; i++) {
      if (mock.calls.sendMessage.length > 0) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const saved = mock.local.data['dummydeck:settings'] as { seed: string; profileId: string };
    expect(saved.seed).not.toBe('old-seed');
    expect(saved.seed.length).toBeGreaterThan(0);
    expect(saved.profileId).toBe('edge-cases');
    expect(mock.calls.sendMessage[0]).toMatchObject({ tabId: 22, message: { type: 'ff:fill', origin: 'menu' } });
  });

  it('keyboard shortcut falls back to the active tab when the command event has no tab', async () => {
    const { onCommand } = await capture();
    const mock = installChromeMock({
      tabs: [{ id: 23, url: 'https://example.test/' }],
      onSendMessage: () => Promise.resolve({ ok: true, kind: 'fill', report: report() }),
    });
    onCommand('fill-form', undefined);
    for (let i = 0; i < 20; i++) {
      if (mock.calls.sendMessage.length > 0) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(mock.calls.sendMessage[0]).toMatchObject({ tabId: 23, message: { type: 'ff:fill', origin: 'menu' } });
  });
});

describe('isDomainConfirmedIn helper', () => {
  it('is exported for reuse and checks exact hostnames', () => {
    expect(isDomainConfirmedIn({ 'example.test': 1 }, 'example.test')).toBe(true);
    expect(isDomainConfirmedIn({ 'example.test': 1 }, 'sub.example.test')).toBe(false);
  });
});
