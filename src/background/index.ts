// Service worker: context menu, keyboard shortcuts, action badge and session report relay.
// It holds no business logic: filling is done by the content script on the active tab.
import { createCatalog } from '../core/catalog';
import { randomSeed } from '../core/rng';
import {
  CONTEXT_MENU_ID,
  clearBadge,
  getActiveTab,
  injectContent,
  registerContextMenu,
  saveSessionReport,
  sendToContent,
  setBadge,
} from '../platform/browser';
import { loadSettings, saveSettings, type KeyValueArea } from '../platform/storage';
import { isRuntimeNotification } from '../shared/protocol';
import type { FillReport } from '../shared/result';

chrome.runtime.onInstalled.addListener(() => {
  registerContextMenu();
});

chrome.runtime.onStartup.addListener(() => {
  registerContextMenu();
});

chrome.contextMenus?.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== CONTEXT_MENU_ID) return;
  const tabId = tab?.id;
  if (typeof tabId === 'number') void startMenuFill(tabId);
});

/** Shared by the context menu and keyboard shortcuts: inject, then ask content to fill. */
async function startMenuFill(tabId: number): Promise<void> {
  try {
    const injected = await injectContent(tabId);
    if (!injected.ok) {
      await setBadge(tabId, '!', '#b42318', injected.message);
      return;
    }
    // The content script confirms the domain on the page (overlay) and fills after a click.
    // profileId/seed are ignored for origin=menu: the content script reads saved settings.
    const response = await sendToContent(tabId, { type: 'ff:fill', profileId: 'menu', seed: 'menu', origin: 'menu' });
    if (response.ok && response.kind === 'pending') {
      await setBadge(tabId, '?', '#9a5b00', response.message);
    } else if (!response.ok) {
      await setBadge(tabId, '!', '#b42318', response.message);
    }
  } catch {
    await setBadge(tabId, '!', '#b42318', 'Не удалось запустить заполнение. Обновите страницу.');
  }
}

/** Generates and persists a fresh seed before a fill started by the "new seed" hotkey. */
async function rotateSeed(): Promise<boolean> {
  try {
    const area = chrome.storage?.local as unknown as KeyValueArea | undefined;
    if (!area) return false;
    const catalog = createCatalog();
    const current = await loadSettings(area, (id) => catalog.profiles.has(id));
    await saveSettings(area, { ...current, seed: randomSeed() });
    return true;
  } catch {
    return false;
  }
}

chrome.commands?.onCommand.addListener((command, tab) => {
  if (command !== 'fill-form' && command !== 'fill-new-seed') return;
  void (async () => {
    const tabId = typeof tab?.id === 'number' ? tab.id : (await getActiveTab())?.id;
    if (typeof tabId !== 'number') return;
    if (command === 'fill-new-seed') {
      const rotated = await rotateSeed();
      if (!rotated) {
        await setBadge(tabId, '!', '#b42318', 'Не удалось сохранить новый seed.');
        return;
      }
    }
    await startMenuFill(tabId);
  })();
});

chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  if (!isRuntimeNotification(message)) return undefined;
  void (async () => {
    try {
      if (message.type === 'ff:report') {
        await applyReportBadge(message.report);
        await saveSessionReport(message.report);
        sendResponse({ ok: true });
        return;
      }
      if (message.type === 'ff:confirmed') {
        sendResponse({ ok: true });
        return;
      }
      sendResponse({ ok: false });
    } catch {
      try {
        sendResponse({ ok: false });
      } catch {
        // channel closed
      }
    }
  })();
  return true;
});

async function applyReportBadge(report: FillReport): Promise<void> {
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tabId = tabs[0]?.id;
    if (typeof tabId !== 'number') return;
    if (report.counts.filled > 0) {
      await setBadge(tabId, 'T', '#4338ca', `Dummy Deck: заполнено полей — ${report.counts.filled}, пропущено — ${report.counts.skipped}, неизвестно — ${report.counts.unknown}`);
    } else {
      await clearBadge(tabId);
    }
  } catch {
    // ignore
  }
}
