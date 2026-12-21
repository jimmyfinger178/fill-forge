// Shared Playwright helpers for the Dummy Deck e2e suite.
// The extension is loaded into a persistent Chromium context; tests drive both the
// extension context and the demo page opened in a normal browser tab.
import { chromium, expect, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export const EXTENSION_PATH = resolve(import.meta.dirname, '..', '..', 'dist-e2e');
export const DEMO_URL = 'http://127.0.0.1:4173/demo/';

export interface ExtensionSession {
  context: BrowserContext;
  extensionId: string;
  serviceWorker: Worker;
  userDataDir: string;
  close(): Promise<void>;
}

export async function launchWithExtension(): Promise<ExtensionSession> {
  const userDataDir = await mkdtemp(join(tmpdir(), 'dummydeck-e2e-'));
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    viewport: { width: 1280, height: 900 },
    locale: 'ru-RU',
    args: [`--disable-extensions-except=${EXTENSION_PATH}`, `--load-extension=${EXTENSION_PATH}`],
  });
  let [serviceWorker] = context.serviceWorkers();
  if (!serviceWorker) serviceWorker = await context.waitForEvent('serviceworker');
  const extensionId = new URL(serviceWorker.url()).host;
  return {
    context,
    extensionId,
    serviceWorker,
    userDataDir,
    async close() {
      await context.close();
      await rm(userDataDir, { recursive: true, force: true }).catch(() => undefined);
    },
  };
}

/**
 * Opens the popup page as a tab and makes `chrome.tabs.query({active:true,...})`
 * resolve to the demo tab, so the real popup bundle can drive the demo page end-to-end.
 * (Playwright cannot attach to the native browser-action popup; this is test-only.)
 */
export async function openPopupForDemo(session: ExtensionSession, demoUrlPrefix = DEMO_URL): Promise<Page> {
  const page = await session.context.newPage();
  await page.setViewportSize({ width: 420, height: 760 });
  await page.addInitScript((prefix: string) => {
    const tabsApi = (globalThis as unknown as { chrome: typeof chrome }).chrome.tabs;
    const originalQuery = tabsApi.query.bind(tabsApi);
    let fallbackTab: chrome.tabs.Tab[] = [];
    (tabsApi as unknown as { query: (q: unknown) => Promise<unknown> }).query = async (query: unknown) => {
      const q = query as { active?: boolean; url?: string } | undefined;
      if (q && q.active) {
        const found = await originalQuery({ url: prefix + '*' });
        if (found.length > 0) {
          fallbackTab = found;
          return found;
        }
        // Chrome commits same-document navigations asynchronously: right after a page reload the
        // tab URI can briefly stop matching the url filter. Reuse the tab matched last time.
        if (fallbackTab.length > 0) {
          const fresh = await originalQuery({});
          const stillThere = fallbackTab.filter((tab) => fresh.some((t) => t.id === tab.id));
          if (stillThere.length > 0) return stillThere;
        }
      }
      return originalQuery(query as Parameters<typeof originalQuery>[0]);
    };
  }, demoUrlPrefix);
  await page.goto(`chrome-extension://${session.extensionId}/popup.html`);
  await page.waitForSelector('[data-testid="site"]');
  return page;
}

export async function openPopup(session: ExtensionSession): Promise<Page> {
  const page = await session.context.newPage();
  await page.setViewportSize({ width: 420, height: 760 });
  await page.goto(`chrome-extension://${session.extensionId}/popup.html`);
  await page.waitForSelector('[data-testid="site"]');
  return page;
}

/** Opens the demo page in a normal tab and focuses it as the active tab of the window. */
export async function openDemo(session: ExtensionSession, url = DEMO_URL): Promise<Page> {
  const page = await session.context.newPage();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(url);
  await page.bringToFront();
  return page;
}

/**
 * Sends a fill request directly to the content script of a specific tab via the service
 * worker's extension page. The e2e manifest grants http://127.0.0.1/* so no user gesture
 * is needed (the shipped manifest relies on activeTab from the popup click instead).
 */
export async function fillTabViaWorker(
  session: ExtensionSession,
  tabId: number,
  request: { profileId: string; seed: string; origin: 'popup' | 'menu' },
): Promise<unknown> {
  const workerExtensionPage = await session.context.newPage();
  try {
    await workerExtensionPage.goto(`chrome-extension://${session.extensionId}/popup.html`);
    return await workerExtensionPage.evaluate(
      async ({ tabId, request }) => {
        const chromeApi = (globalThis as unknown as { chrome: typeof chrome }).chrome;
        await chromeApi.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
        return chromeApi.tabs.sendMessage(tabId, { type: 'ff:fill', ...request });
      },
      { tabId, request },
    );
  } finally {
    await workerExtensionPage.close();
  }
}

/** Finds the tab id for a demo page URL by asking the service worker. */
export async function tabIdForUrl(session: ExtensionSession, urlPrefix: string): Promise<number | null> {
  return session.serviceWorker.evaluate(async (urlPrefix) => {
    const tabs = await chrome.tabs.query({});
    const tab = tabs.find((t) => (t.url ?? '').startsWith(urlPrefix));
    return typeof tab?.id === 'number' ? tab.id : null;
  }, urlPrefix);
}

/** Waits until the extension storage key has the expected confirmed hostname. */
export async function waitForConfirmed(session: ExtensionSession, hostname: string): Promise<void> {
  await expect
    .poll(async () =>
      session.serviceWorker.evaluate(async (host) => {
        const raw = await chrome.storage.local.get('dummydeck:settings');
        const settings = raw['dummydeck:settings'] as { confirmedDomains?: Record<string, number> } | undefined;
        return Boolean(settings?.confirmedDomains && host in settings.confirmedDomains);
      }, hostname),
    )
    .toBe(true);
}

export async function readStorage<T>(session: ExtensionSession, key: string): Promise<T | undefined> {
  return session.serviceWorker.evaluate(async (key) => {
    const raw = await chrome.storage.local.get(key);
    return raw[key] as T | undefined;
  }, key);
}

export { expect };
