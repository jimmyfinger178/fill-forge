// Test doubles for chrome.* APIs used by popup, content runtime and background tests.
import { vi } from 'vitest';

export interface MockStorageArea {
  data: Record<string, unknown>;
  failGet: boolean;
  failSet: boolean;
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

export function createMockStorageArea(initial: Record<string, unknown> = {}): MockStorageArea {
  const area: MockStorageArea = {
    data: { ...initial },
    failGet: false,
    failSet: false,
    async get(keys) {
      if (area.failGet) throw new Error('storage read failed');
      const list = Array.isArray(keys) ? keys : [keys];
      const out: Record<string, unknown> = {};
      for (const key of list) if (key in area.data) out[key] = area.data[key];
      return out;
    },
    async set(items) {
      if (area.failSet) throw new Error('storage write failed');
      Object.assign(area.data, items);
    },
    async remove(keys) {
      for (const key of Array.isArray(keys) ? keys : [keys]) delete area.data[key];
    },
  };
  return area;
}

export interface MockTab {
  id: number;
  url: string;
  title?: string;
}

export interface ChromeMockOptions {
  local?: Record<string, unknown>;
  session?: Record<string, unknown>;
  tabs?: MockTab[];
  /** Result of scripting.executeScript; a function may throw to simulate failures. */
  inject?: (tabId: number) => Promise<void>;
  /** Handler for tabs.sendMessage. */
  onSendMessage?: (tabId: number, message: unknown) => Promise<unknown> | unknown;
  /** Make storage areas throw on every operation. */
  storageBroken?: boolean;
}

export interface ChromeMock {
  chrome: Record<string, unknown>;
  local: MockStorageArea;
  session: MockStorageArea;
  calls: { executeScript: { tabId: number; files: string[] }[]; sendMessage: { tabId: number; message: unknown }[]; badge: { tabId: number; text: string }[] };
  setTabs(tabs: MockTab[]): void;
}

export function installChromeMock(options: ChromeMockOptions = {}): ChromeMock {
  const local = createMockStorageArea(options.local ?? {});
  const session = createMockStorageArea(options.session ?? {});
  if (options.storageBroken) {
    local.failGet = true;
    local.failSet = true;
  }
  let tabs = options.tabs ?? [];
  const calls: ChromeMock['calls'] = { executeScript: [], sendMessage: [], badge: [] };

  const chromeMock: Record<string, unknown> = {
    storage: {
      local: { get: (keys: string | string[]) => local.get(keys), set: (items: Record<string, unknown>) => local.set(items), remove: (keys: string | string[]) => local.remove(keys) },
      session: { get: (keys: string | string[]) => session.get(keys), set: (items: Record<string, unknown>) => session.set(items), remove: (keys: string | string[]) => session.remove(keys) },
    },
    tabs: {
      query: vi.fn(async () => tabs),
      sendMessage: vi.fn(async (tabId: number, message: unknown) => {
        calls.sendMessage.push({ tabId, message });
        if (!options.onSendMessage) throw new Error('Could not establish connection. Receiving end does not exist.');
        return options.onSendMessage(tabId, message);
      }),
    },
    scripting: {
      executeScript: vi.fn(async (injection: { target: { tabId: number }; files: string[] }) => {
        calls.executeScript.push({ tabId: injection.target.tabId, files: injection.files });
        if (options.inject) await options.inject(injection.target.tabId);
        return [];
      }),
    },
    action: {
      setBadgeText: vi.fn(async ({ tabId, text }: { tabId: number; text: string }) => {
        calls.badge.push({ tabId, text });
      }),
      setBadgeBackgroundColor: vi.fn(async () => undefined),
      setTitle: vi.fn(async () => undefined),
    },
    runtime: {
      lastError: undefined,
      sendMessage: vi.fn(async () => undefined),
      onMessage: { addListener: vi.fn() },
      onInstalled: { addListener: vi.fn() },
      onStartup: { addListener: vi.fn() },
    },
    contextMenus: {
      removeAll: vi.fn((callback?: () => void) => callback?.()),
      create: vi.fn(),
      onClicked: { addListener: vi.fn() },
    },
    commands: {
      onCommand: { addListener: vi.fn() },
    },
  };

  (globalThis as unknown as { chrome?: unknown }).chrome = chromeMock;
  (globalThis as unknown as { browser?: unknown }).browser = undefined;

  return {
    chrome: chromeMock,
    local,
    session,
    calls,
    setTabs(next: MockTab[]) {
      tabs = next;
    },
  };
}

export function removeChromeMock(): void {
  const scope = globalThis as unknown as { chrome?: unknown };
  delete scope.chrome;
}
