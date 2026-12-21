// Thin wrapper over the extension platform APIs. The rest of the code depends on this
// module instead of chrome.* directly, which keeps a future Firefox/Safari port local.
import type { ContentRequest, ContentResponse } from '../shared/protocol';
import { isContentResponse, type RuntimeNotification } from '../shared/protocol';
import { USER_ERROR_TEXT } from '../shared/reasons.ru';
import type { UserErrorCode } from '../shared/result';
import type { Settings } from './storage';

export const CONTEXT_MENU_ID = 'dummydeck-fill-form';

export type InjectResult =
  | { ok: true }
  | { ok: false; code: UserErrorCode; message: string };

/** Tabs whose URL cannot be scripted even with activeTab. */
const RESTRICTED_PREFIXES = [
  'chrome://', 'chrome-extension://', 'chrome-search://', 'chrome-untrusted://', 'devtools://', 'edge://', 'about:', 'view-source:', 'moz-extension://', 'safari-web-extension://',
];
const RESTRICTED_HOSTS = new Set([
  'chrome.google.com', 'chromewebstore.google.com', 'addons.mozilla.org', 'microsoftedge.microsoft.com', 'accounts.google.com',
]);

export function isRestrictedUrl(url: string | undefined): boolean {
  if (!url) return true;
  const lower = url.toLowerCase();
  if (RESTRICTED_PREFIXES.some((prefix) => lower.startsWith(prefix))) return true;
  try {
    const parsed = new URL(url);
    if (RESTRICTED_HOSTS.has(parsed.hostname.toLowerCase())) return true;
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:' && parsed.protocol !== 'file:') return true;
  } catch {
    return true;
  }
  return false;
}

export function hostnameFromUrl(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'file:') return 'file';
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    // Our own content scripts run on pages; Chrome serves the demo through http(s)/file only.
    if (parsed.hostname === '') return null;
    return parsed.hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Injects the content bundle into the tab (idempotent: the content script is a singleton). */
export async function injectContent(tabId: number): Promise<InjectResult> {
  try {
    const scripting = chrome.scripting;
    if (!scripting || typeof scripting.executeScript !== 'function') {
      return { ok: false, code: 'injection_failed', message: USER_ERROR_TEXT.injection_failed };
    }
    await scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    return { ok: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/cannot access contents of|cannot be scripted|chrome:\/\/|extensions gallery|not allowed|permission/i.test(message)) {
      return { ok: false, code: 'restricted_page', message: USER_ERROR_TEXT.restricted_page };
    }
    return { ok: false, code: 'injection_failed', message: USER_ERROR_TEXT.injection_failed };
  }
}

function toUserError(error: unknown): { code: UserErrorCode; message: string } {
  const text = error instanceof Error ? error.message : String(error);
  if (/Receiving end does not exist|Could not establish connection|message port closed/i.test(text)) {
    return { code: 'content_unreachable', message: USER_ERROR_TEXT.content_unreachable };
  }
  if (/cannot be scripted|Cannot access|permission/i.test(text)) {
    return { code: 'restricted_page', message: USER_ERROR_TEXT.restricted_page };
  }
  return { code: 'unknown', message: USER_ERROR_TEXT.unknown };
}

/** Sends a request to the content script with a hard timeout. Never throws. */
export async function sendToContent(tabId: number, request: ContentRequest, timeoutMs = 20_000): Promise<ContentResponse> {
  return new Promise<ContentResponse>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve({ ok: false, kind: 'error', code: 'content_unreachable', message: USER_ERROR_TEXT.content_unreachable });
    }, Math.max(1000, timeoutMs));

    const finish = (response: ContentResponse): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(response);
    };

    try {
      const tabs = chrome.tabs;
      const result: unknown = tabs.sendMessage(tabId, request);
      if (result && typeof (result as Promise<unknown>).then === 'function') {
        (result as Promise<unknown>).then(
          (value) => {
            if (isContentResponse(value)) finish(value);
            else finish({ ok: false, kind: 'error', code: 'content_unreachable', message: USER_ERROR_TEXT.content_unreachable });
          },
          (error: unknown) => {
            const mapped = toUserError(error);
            finish({ ok: false, kind: 'error', code: mapped.code, message: mapped.message });
          },
        );
      } else {
        finish({ ok: false, kind: 'error', code: 'content_unreachable', message: USER_ERROR_TEXT.content_unreachable });
      }
    } catch (error) {
      const mapped = toUserError(error);
      finish({ ok: false, kind: 'error', code: mapped.code, message: mapped.message });
    }
  });
}

export interface TabInfo {
  id: number;
  url: string | undefined;
  hostname: string | null;
  restricted: boolean;
}

export async function getActiveTab(): Promise<TabInfo | null> {
  try {
    const tabs = chrome.tabs;
    if (!tabs || typeof tabs.query !== 'function') return null;
    const list = await tabs.query({ active: true, currentWindow: true });
    const tab = list[0];
    if (!tab || typeof tab.id !== 'number') return null;
    return { id: tab.id, url: tab.url, hostname: hostnameFromUrl(tab.url), restricted: isRestrictedUrl(tab.url) };
  } catch {
    return null;
  }
}

/** Exact-hostname check used by callers that already hold a domain map. */
export function isDomainConfirmedIn(domains: Record<string, number>, hostname: string): boolean {
  return Object.prototype.hasOwnProperty.call(domains, hostname.trim().toLowerCase());
}

/** One-shot message to the service worker (extension pages only). Never throws. */
export async function notifyBackground(notification: RuntimeNotification): Promise<void> {
  try {
    await chrome.runtime.sendMessage(notification);
  } catch {
    // The service worker might be restarting; notifications are best-effort.
  }
}

// ---- Action badge ----

export async function setBadge(tabId: number, text: string, color: string, title: string): Promise<void> {
  try {
    const action = chrome.action;
    if (!action) return;
    await action.setBadgeText({ tabId, text });
    await action.setBadgeBackgroundColor({ tabId, color });
    await action.setTitle({ tabId, title });
  } catch {
    // Tab may be gone; badge is decorative.
  }
}

export async function clearBadge(tabId: number): Promise<void> {
  try {
    await chrome.action.setBadgeText({ tabId, text: '' });
  } catch {
    // ignore
  }
}

// ---- Context menu (optional activation channel; the core does not depend on it) ----

export function registerContextMenu(): void {
  try {
    const menus = chrome.contextMenus;
    if (!menus) return;
    menus.removeAll(() => {
      // removeAll's callback fires even if the menu did not exist; lastError must be read.
      void chrome.runtime.lastError;
      menus.create({ id: CONTEXT_MENU_ID, title: 'Заполнить форму тестовыми данными (Dummy Deck)', contexts: ['page', 'editable'] });
    });
  } catch {
    // ignore
  }
}

// ---- Session report relay ----

export async function saveSessionReport(report: unknown): Promise<void> {
  try {
    const area = chrome.storage.session as unknown as { set(items: Record<string, unknown>): Promise<void> } | undefined;
    if (!area) return;
    await area.set({ 'dummydeck:sessionReport': report });
  } catch {
    // ignore
  }
}

export type { Settings };
