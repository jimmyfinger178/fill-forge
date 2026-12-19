// Service worker: context menu, action badge and session report relay.
// It holds no business logic: filling is done by the content script on the active tab.
import { CONTEXT_MENU_ID, clearBadge, injectContent, registerContextMenu, saveSessionReport, sendToContent, setBadge } from '../platform/browser';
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
  if (typeof tabId !== 'number') return;
  void (async () => {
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
      await setBadge(tabId, 'T', '#4338ca', `FillForge: заполнено полей — ${report.counts.filled}, пропущено — ${report.counts.skipped}, неизвестно — ${report.counts.unknown}`);
    } else {
      await clearBadge(tabId);
    }
  } catch {
    // ignore
  }
}
