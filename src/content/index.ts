// Content script runtime: injected on demand into the active tab (activeTab grant).
// Connects the message protocol with the fill engine and the on-page overlays.
// Singleton: repeated injections reuse the first instance.
// Settings are read/written directly through chrome.storage.local (available to content scripts).
import { createCatalog, isValidSeed } from '../core/catalog';
import { createStrategyRegistry } from './strategies/index';
import { fillPage, DEFAULT_ENGINE_TIMEOUTS } from './engine';
import { beginWriteLog, clearWrittenFields, endWriteLog, type WrittenField } from './dom/write';
import { mountConfirmOverlay } from './overlay';
import { startFieldPicker, type PickerController } from './picker';
import { sanitizeFieldRule, type FieldRule } from '../core/rules/model';
import { USER_ERROR_TEXT } from '../shared/reasons.ru';
import { isContentRequest, type ContentRequest, type ContentResponse, type RuntimeNotification } from '../shared/protocol';
import type { FillReport } from '../shared/result';
import {
  confirmDomain,
  isDomainConfirmed,
  loadSettings,
  normalizeHostname,
  rulesForDomain,
  saveSettings,
  setDomainRules,
  StorageError,
  type KeyValueArea,
  type Settings,
} from '../platform/storage';
import type { CoreCatalog } from '../core/catalog';

export const CONTENT_VERSION = '0.4.0';

interface ContentGlobal {
  dummyDeckContentReady?: boolean;
}
const globalScope = globalThis as unknown as ContentGlobal;

if (!globalScope.dummyDeckContentReady) {
  globalScope.dummyDeckContentReady = true;
  install();
}

function currentHostname(): string {
  try {
    return normalizeHostname(window.location.hostname || 'file');
  } catch {
    return 'file';
  }
}

function storageArea(): KeyValueArea | null {
  try {
    const storage = chrome.storage;
    if (storage && storage.local) return storage.local as unknown as KeyValueArea;
  } catch {
    // ignore
  }
  return null;
}

function sendNotification(notification: RuntimeNotification): void {
  try {
    const runtime = chrome.runtime;
    if (!runtime || typeof runtime.sendMessage !== 'function') return;
    // Nobody may listen (service worker asleep, tests): swallow rejections, never surface to the page.
    const result: unknown = runtime.sendMessage(notification);
    if (result && typeof (result as Promise<unknown>).catch === 'function') {
      (result as Promise<unknown>).catch(() => undefined);
    }
  } catch {
    // ignore
  }
}

function storageErrorMessage(error: unknown): string {
  if (error instanceof StorageError) {
    return error.kind === 'read' ? USER_ERROR_TEXT.storage_read_failed : USER_ERROR_TEXT.storage_write_failed;
  }
  return USER_ERROR_TEXT.unknown;
}

let filling = false;
let picker: PickerController | null = null;
/** Fields written by the last fill run on this exact page URL; null when nothing is clearable. */
let lastWritten: { url: string; entries: WrittenField[] } | null = null;

type FillRequest = Extract<ContentRequest, { type: 'ff:fill' }>;
type PreviewRequest = Extract<ContentRequest, { type: 'ff:preview' }>;

async function loadSettingsSafe(catalog: CoreCatalog): Promise<{ ok: true; settings: Settings } | { ok: false; response: ContentResponse }> {
  const area = storageArea();
  if (!area) {
    return { ok: false, response: { ok: false, kind: 'error', code: 'storage_read_failed', message: USER_ERROR_TEXT.storage_read_failed } };
  }
  try {
    const settings = await loadSettings(area, (id) => catalog.profiles.has(id));
    return { ok: true, settings };
  } catch (error) {
    return {
      ok: false,
      response: { ok: false, kind: 'error', code: 'storage_read_failed', message: storageErrorMessage(error) },
    };
  }
}

/**
 * Starts the on-page field picker. The response is immediate: the user then picks a field
 * on the page and saves the rule from the picker panel, which persists it for this hostname.
 */
async function handlePick(): Promise<ContentResponse> {
  const catalog = createCatalog();
  const hostname = currentHostname();

  const loaded = await loadSettingsSafe(catalog);
  if (!loaded.ok) return loaded.response;

  // Restarting the picker replaces the previous one, so listeners and timers never stack.
  if (picker) {
    picker.dispose();
    picker = null;
  }

  const saveRule = async (rule: FieldRule): Promise<{ ok: true } | { ok: false; message: string }> => {
    const cleaned = sanitizeFieldRule(rule, { isKnownGenerator: (id) => catalog.generators.has(id) });
    if (!cleaned) return { ok: false, message: 'Правило не прошло проверку. Проверьте генератор и значение.' };
    const area = storageArea();
    if (!area) return { ok: false, message: USER_ERROR_TEXT.storage_write_failed };
    try {
      // Re-read before writing: the popup may have changed settings while the picker was open.
      const fresh = await loadSettings(area, (id) => catalog.profiles.has(id));
      const existing = rulesForDomain(fresh, hostname);
      const index = existing.findIndex((item) => item.fieldKey === cleaned.fieldKey);
      const nextRules = index >= 0
        ? existing.map((item, i) => (i === index ? cleaned : item))
        : [...existing, cleaned];
      const nextSettings = setDomainRules(fresh, hostname, nextRules);
      await saveSettings(area, nextSettings);
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        message: error instanceof StorageError
          ? (error.kind === 'read' ? USER_ERROR_TEXT.storage_read_failed : USER_ERROR_TEXT.storage_write_failed)
          : USER_ERROR_TEXT.storage_write_failed,
      };
    }
  };

  try {
    const active = startFieldPicker({
      doc: document,
      hostname,
      catalog,
      saveRule,
    });
    picker = active;
    // The picker may finish on its own (Esc, cancel, saved toast): release the reference.
    const observer = new MutationObserver(() => {
      if (!active.host.isConnected) {
        observer.disconnect();
        if (picker === active) picker = null;
      }
    });
    try {
      observer.observe(document.documentElement ?? document, { childList: true });
      if (document.body) observer.observe(document.body, { childList: true });
    } catch {
      // Observation is a convenience only; disposal still removes the overlay.
    }
  } catch {
    return { ok: false, kind: 'error', code: 'unknown', message: USER_ERROR_TEXT.unknown };
  }

  const message = 'Выберите поле на странице: клик по полю откроет панель правила.';
  return { ok: true, kind: 'pick', message };
}

async function handleFill(request: FillRequest): Promise<ContentResponse> {
  const catalog = createCatalog();
  const hostname = currentHostname();

  if (filling) {
    return { ok: true, kind: 'pending', message: 'Заполнение уже выполняется. Дождитесь отчёта.' };
  }
  // A picker left open must not intercept clicks while the fill runs.
  if (picker) {
    picker.dispose();
    picker = null;
  }

  const loaded = await loadSettingsSafe(catalog);
  if (!loaded.ok) return loaded.response;
  const settings = loaded.settings;

  // For the context-menu flow the saved profile and seed are authoritative; the popup sends its own.
  let profileId = request.profileId;
  let seed = request.seed;
  if (request.origin === 'menu') {
    profileId = settings.profileId;
    seed = settings.seed;
  }

  if (!catalog.profiles.has(profileId)) {
    return { ok: false, kind: 'error', code: 'invalid_profile', message: USER_ERROR_TEXT.invalid_profile };
  }
  if (!isValidSeed(seed)) {
    return { ok: false, kind: 'error', code: 'invalid_seed', message: USER_ERROR_TEXT.invalid_seed };
  }

  const confirmed = isDomainConfirmed(settings, hostname);

  if (confirmed) {
    return runFill(catalog, hostname, profileId, seed, settings);
  }

  if (request.origin === 'popup') {
    // The popup confirms the domain before sending the request; reaching this point means
    // the confirmation is missing (stale popup) and the user must confirm explicitly.
    return { ok: false, kind: 'error', code: 'domain_not_confirmed', message: USER_ERROR_TEXT.domain_not_confirmed };
  }

  // Context-menu flow without confirmation: show the on-page overlay and wait for an explicit click.
  showConfirmOverlay(catalog, hostname, profileId, seed, settings);
  return { ok: true, kind: 'pending', message: 'Подтвердите домен в окне на странице.' };
}

function showConfirmOverlay(catalog: CoreCatalog, hostname: string, profileId: string, seed: string, settings: Settings): void {
  mountConfirmOverlay(document, {
    hostname,
    onConfirm: () => {
      void (async () => {
        const area = storageArea();
        let nextSettings = settings;
        if (area) {
          try {
            nextSettings = confirmDomain(settings, hostname);
            await saveSettings(area, nextSettings);
          } catch {
            // If the confirmation cannot be persisted, forget the click: the next run must stay safe.
            return;
          }
        }
        sendNotification({ type: 'ff:confirmed', hostname });
        await runFill(catalog, hostname, profileId, seed, nextSettings);
      })();
    },
    onCancel: () => {
      // Nothing to clean up: the overlay removes itself.
    },
  });
}

async function runFill(catalog: CoreCatalog, hostname: string, profileId: string, seed: string, settings: Settings): Promise<ContentResponse> {
  filling = true;
  beginWriteLog();
  try {
    const strategies = createStrategyRegistry();
    let report: FillReport;
    try {
      report = await fillPage({
        doc: document,
        hostname,
        catalog,
        strategies,
        profileId,
        seed,
        isDomainConfirmed: (host) => host === hostname,
        rules: rulesForDomain(settings, hostname),
        timeouts: DEFAULT_ENGINE_TIMEOUTS,
      });
    } finally {
      const written = endWriteLog();
      // Only fields of this run are remembered; a new fill replaces the previous clear set.
      lastWritten = written.length > 0 ? { url: window.location.href, entries: written } : null;
    }
    sendNotification({ type: 'ff:report', report });
    return { ok: true, kind: 'fill', report };
  } catch (error) {
    return {
      ok: false,
      kind: 'error',
      code: 'unknown',
      message: error instanceof Error && error.message ? `Ошибка заполнения: ${error.message}` : USER_ERROR_TEXT.unknown,
    };
  } finally {
    filling = false;
  }
}

/**
 * Dry-run: discovers and classifies fields, applies rules in memory and returns the planned
 * report. Never calls a strategy, never writes, never reads field values, no badge or notification.
 */
async function handlePreview(request: PreviewRequest): Promise<ContentResponse> {
  const catalog = createCatalog();
  const hostname = currentHostname();
  if (filling) {
    return { ok: true, kind: 'pending', message: 'Заполнение уже выполняется. Дождитесь отчёта.' };
  }
  const loaded = await loadSettingsSafe(catalog);
  if (!loaded.ok) return loaded.response;
  if (!catalog.profiles.has(request.profileId)) {
    return { ok: false, kind: 'error', code: 'invalid_profile', message: USER_ERROR_TEXT.invalid_profile };
  }
  if (!isValidSeed(request.seed)) {
    return { ok: false, kind: 'error', code: 'invalid_seed', message: USER_ERROR_TEXT.invalid_seed };
  }
  try {
    const report = await fillPage({
      doc: document,
      hostname,
      catalog,
      strategies: createStrategyRegistry(),
      profileId: request.profileId,
      seed: request.seed,
      isDomainConfirmed: () => true,
      rules: rulesForDomain(loaded.settings, hostname),
      timeouts: DEFAULT_ENGINE_TIMEOUTS,
      dryRun: true,
    });
    return { ok: true, kind: 'fill', report };
  } catch (error) {
    return {
      ok: false,
      kind: 'error',
      code: 'unknown',
      message: error instanceof Error && error.message ? `Ошибка проверки: ${error.message}` : USER_ERROR_TEXT.unknown,
    };
  }
}

/** Clears only the fields written by the last fill; unavailable after navigation or a new fill. */
function handleClear(): ContentResponse {
  if (!lastWritten) {
    return {
      ok: true, kind: 'cleared', cleared: 0, total: 0,
      message: 'Очистка недоступна: форма ещё не заполнялась на этой странице или страница перезагружалась.',
    };
  }
  let currentUrl = '';
  try {
    currentUrl = window.location.href;
  } catch {
    currentUrl = '';
  }
  if (lastWritten.url !== currentUrl) {
    lastWritten = null;
    return {
      ok: true, kind: 'cleared', cleared: 0, total: 0,
      message: 'Очистка недоступна: после заполнения страница изменилась. Заполните форму заново.',
    };
  }
  const entries = lastWritten.entries;
  lastWritten = null;
  try {
    const result = clearWrittenFields(entries);
    return {
      ok: true, kind: 'cleared', cleared: result.cleared, total: result.total,
      message: result.cleared > 0
        ? `Очищено полей: ${result.cleared} из ${result.total}.`
        : 'Поля последнего заполнения уже удалены со страницы — очищать нечего.',
    };
  } catch {
    return {
      ok: true, kind: 'cleared', cleared: 0, total: entries.length,
      message: 'Не удалось очистить поля: страница заблокировала изменения.',
    };
  }
}

export function handleRequest(request: ContentRequest): ContentResponse | Promise<ContentResponse> {
  if (request.type === 'ff:ping') {
    return { ok: true, kind: 'pong', hostname: currentHostname(), version: CONTENT_VERSION };
  }
  if (request.type === 'ff:pick') {
    return handlePick().catch((error: unknown) => ({
      ok: false as const,
      kind: 'error' as const,
      code: 'unknown' as const,
      message: error instanceof Error && error.message ? error.message : USER_ERROR_TEXT.unknown,
    }));
  }
  if (request.type === 'ff:preview') {
    return handlePreview(request).catch((error: unknown) => ({
      ok: false as const,
      kind: 'error' as const,
      code: 'unknown' as const,
      message: error instanceof Error && error.message ? error.message : USER_ERROR_TEXT.unknown,
    }));
  }
  if (request.type === 'ff:clear') {
    return handleClear();
  }
  if (request.type === 'ff:fill') {
    return handleFill(request).catch((error: unknown) => ({
      ok: false as const,
      kind: 'error' as const,
      code: 'unknown' as const,
      message: error instanceof Error && error.message ? error.message : USER_ERROR_TEXT.unknown,
    }));
  }
  return { ok: false, kind: 'error', code: 'unknown', message: USER_ERROR_TEXT.unknown };
}

function install(): void {
  try {
    chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
      try {
        if (!isContentRequest(message)) return undefined;
        const result = handleRequest(message);
        if (result instanceof Promise) {
          result
            .then((response) => {
              try {
                sendResponse(response);
              } catch {
                // Channel closed.
              }
            })
            .catch(() => {
              try {
                sendResponse({ ok: false, kind: 'error', code: 'unknown', message: USER_ERROR_TEXT.unknown } satisfies ContentResponse);
              } catch {
                // Channel closed.
              }
            });
          return true;
        }
        sendResponse(result);
        return undefined;
      } catch (error) {
        try {
          sendResponse({ ok: false, kind: 'error', code: 'unknown', message: error instanceof Error ? error.message : USER_ERROR_TEXT.unknown } satisfies ContentResponse);
        } catch {
          // Channel closed.
        }
        return undefined;
      }
    });
  } catch {
    // Never throw out of the content script.
  }
}
