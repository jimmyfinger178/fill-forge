// Popup controller: wires state, storage, activeTab and the content script.
// UI is rendered with textContent only; all errors become readable Russian messages.
import { createCatalog, isValidSeed } from '../core/catalog';
import { randomSeed } from '../core/rng';
import {
  confirmDomain,
  confirmedDomainList,
  isDomainConfirmed,
  loadLastReport,
  loadSettings,
  normalizeHostname,
  revokeDomain,
  rulesForDomain,
  saveLastReport,
  saveSettings,
  setDomainRules,
  StorageError,
  type KeyValueArea,
  type Settings,
} from '../platform/storage';
import {
  getActiveTab,
  injectContent,
  sendToContent,
  setBadge,
  type TabInfo,
} from '../platform/browser';
import { isContentResponse, type ContentResponse } from '../shared/protocol';
import { USER_ERROR_TEXT } from '../shared/reasons.ru';
import type { FillReport } from '../shared/result';
import { renderPopup, type PopupActions } from './render';
import type { PopupState, ProfileView } from './state';

const catalog = createCatalog();
const isKnownProfile = (id: string): boolean => catalog.profiles.has(id);

function storageArea(): KeyValueArea | null {
  try {
    const storage = chrome.storage;
    if (storage && storage.local) return storage.local as unknown as KeyValueArea;
  } catch {
    // ignore
  }
  return null;
}

async function loadSessionReport(): Promise<FillReport | null> {
  try {
    const session = chrome.storage.session as unknown as { get(key: string): Promise<Record<string, unknown>> } | undefined;
    if (!session) return null;
    const raw = await session.get('fillforge:sessionReport');
    const value = raw['fillforge:sessionReport'];
    if (value && typeof value === 'object' && (value as { version?: unknown }).version === 1 && Array.isArray((value as { fields?: unknown }).fields)) {
      return value as FillReport;
    }
  } catch {
    // Session storage is optional; ignore failures.
  }
  return null;
}

function profileViews(): ProfileView[] {
  return catalog.profiles.list().map((p) => ({ id: p.id, title: p.title, description: p.description }));
}

export interface PopupController {
  state: PopupState;
  actions: PopupActions;
  refresh(): Promise<void>;
}

export interface PopupControllerOptions {
  /** Closes the popup after the on-page picker has started (overridable in tests). */
  closePopup?: () => void;
}

export function createPopupController(root: HTMLElement, options: PopupControllerOptions = {}): PopupController {
  const closePopup = options.closePopup ?? (() => {
    try {
      window.close();
    } catch {
      // ignore
    }
  });
  const state: PopupState = {
    hostname: null,
    restricted: true,
    confirmed: false,
    profiles: profileViews(),
    selectedProfileId: 'ru-valid',
    seed: 'fillforge',
    seedEdited: false,
    report: null,
    sessionReport: null,
    busy: false,
    error: null,
    notice: null,
    showDomains: false,
    domains: [],
    rules: [],
    showRules: false,
  };

  let settings: Settings | null = null;
  let tab: TabInfo | null = null;

  const paint = (): void => {
    renderPopup(root, state, actions);
  };

  const setError = (message: string): void => {
    state.error = { code: 'unknown', message };
    state.notice = null;
  };

  const storageFailure = (error: unknown, fallback: 'read' | 'write'): void => {
    if (error instanceof StorageError) {
      setError(error.kind === 'read' ? USER_ERROR_TEXT.storage_read_failed : USER_ERROR_TEXT.storage_write_failed);
    } else {
      setError(fallback === 'read' ? USER_ERROR_TEXT.storage_read_failed : USER_ERROR_TEXT.storage_write_failed);
    }
  };

  const persist = async (next: Settings): Promise<boolean> => {
    const area = storageArea();
    if (!area) {
      setError(USER_ERROR_TEXT.storage_write_failed);
      return false;
    }
    try {
      await saveSettings(area, next);
      settings = next;
      return true;
    } catch (error) {
      storageFailure(error, 'write');
      return false;
    }
  };

  const refresh = async (): Promise<void> => {
    state.error = null;
    state.notice = null;

    const area = storageArea();
    if (!area) {
      setError(USER_ERROR_TEXT.storage_read_failed);
      paint();
      return;
    }
    try {
      settings = await loadSettings(area, isKnownProfile);
    } catch (error) {
      storageFailure(error, 'read');
      paint();
      return;
    }
    state.profiles = profileViews();
    state.selectedProfileId = settings.profileId;
    state.seed = settings.seed;
    state.seedEdited = false;
    state.domains = confirmedDomainList(settings);

    tab = await getActiveTab();
    if (!tab) {
      state.hostname = null;
      state.restricted = true;
      state.confirmed = false;
      state.error = { code: 'no_active_tab', message: USER_ERROR_TEXT.no_active_tab };
    } else {
      state.hostname = tab.hostname;
      state.restricted = tab.restricted || tab.hostname === null;
      state.confirmed = !state.restricted && tab.hostname !== null && isDomainConfirmed(settings, tab.hostname);
    }
    state.rules = state.restricted || state.hostname === null ? [] : rulesForDomain(settings, state.hostname);

    try {
      state.report = await loadLastReport(area);
    } catch {
      // A missing or unreadable last report is not fatal for filling.
      state.report = null;
    }
    state.sessionReport = await loadSessionReport();
    if (!state.showDomains) state.domains = confirmedDomainList(settings);
    paint();
  };

  const fillOnActiveTab = async (activeSettings: Settings): Promise<void> => {
    if (!tab || tab.restricted || tab.hostname === null) {
      setError(USER_ERROR_TEXT.restricted_page);
      paint();
      return;
    }
    state.busy = true;
    state.error = null;
    state.notice = null;
    paint();

    const injected = await injectContent(tab.id);
    if (!injected.ok) {
      state.busy = false;
      setError(injected.message);
      paint();
      return;
    }

    const response: ContentResponse = await sendToContent(tab.id, {
      type: 'ff:fill',
      profileId: activeSettings.profileId,
      seed: activeSettings.seed,
      origin: 'popup',
    });
    state.busy = false;

    if (response.ok && response.kind === 'fill') {
      state.report = response.report;
      state.notice = null;
      const area = storageArea();
      if (area) {
        try {
          await saveLastReport(area, response.report);
        } catch (error) {
          storageFailure(error, 'write');
          paint();
          return;
        }
      }
      if (response.report.counts.filled > 0) {
        await setBadge(tab.id, 'T', '#4338ca', `FillForge: заполнено полей — ${response.report.counts.filled}`);
      }
      paint();
      return;
    }

    if (response.ok && response.kind === 'pending') {
      state.notice = response.message;
      paint();
      return;
    }
    if (!response.ok) {
      if (response.code === 'domain_not_confirmed') {
        state.confirmed = false;
      }
      setError(response.message);
      paint();
      return;
    }
    setError(USER_ERROR_TEXT.unknown);
    paint();
  };

  const actions: PopupActions = {
    onSelectProfile(id: string): void {
      if (!settings || !catalog.profiles.has(id)) return;
      void (async () => {
        const next: Settings = { ...settings, profileId: id };
        if (await persist(next)) {
          state.selectedProfileId = id;
          paint();
        } else paint();
      })();
    },

    onSeedInput(value: string): void {
      state.seed = value;
      state.seedEdited = true;
      state.error = null;
      // Persist only valid seeds, so an intermediate typo never corrupts stored settings.
      if (settings && isValidSeed(value)) {
        const next: Settings = { ...settings, seed: value };
        const area = storageArea();
        if (area) {
          void saveSettings(area, next).then(
            () => {
              settings = next;
            },
            (error: unknown) => {
              storageFailure(error, 'write');
              paint();
            },
          );
        }
      }
    },

    onRandomSeed(): void {
      const seed = randomSeed();
      state.seed = seed;
      state.seedEdited = true;
      state.error = null;
      if (settings) {
        const next: Settings = { ...settings, seed };
        void persist(next).then((ok) => {
          if (ok) paint();
          else paint();
        });
      } else paint();
    },

    onFill(): void {
      if (state.busy || !settings) return;
      if (!isValidSeed(state.seed)) {
        setError(USER_ERROR_TEXT.invalid_seed);
        paint();
        return;
      }
      const next: Settings = { ...settings, seed: state.seed, profileId: state.selectedProfileId };
      void (async () => {
        if (!(await persist(next))) {
          paint();
          return;
        }
        await fillOnActiveTab(next);
      })();
    },

    onConfirmAndFill(): void {
      if (state.busy || !settings || !tab || tab.hostname === null || tab.restricted) return;
      if (!isValidSeed(state.seed)) {
        setError(USER_ERROR_TEXT.invalid_seed);
        paint();
        return;
      }
      const hostname = normalizeHostname(tab.hostname);
      const next: Settings = confirmDomain({ ...settings, seed: state.seed, profileId: state.selectedProfileId }, hostname);
      void (async () => {
        if (!(await persist(next))) {
          paint();
          return;
        }
        state.confirmed = true;
        state.domains = confirmedDomainList(next);
        state.seedEdited = false;
        await fillOnActiveTab(next);
      })();
    },

    onCancelConfirm(): void {
      // The user declined: nothing is saved and nothing is injected.
      state.confirmed = false;
      paint();
    },

    onRevokeDomain(hostname: string): void {
      if (!settings) return;
      const next = revokeDomain(settings, hostname);
      void (async () => {
        if (await persist(next)) {
          state.domains = confirmedDomainList(next);
          if (tab && tab.hostname !== null && normalizeHostname(tab.hostname) === normalizeHostname(hostname)) {
            state.confirmed = false;
          }
          paint();
        } else paint();
      })();
    },

    onToggleDomains(): void {
      state.showDomains = !state.showDomains;
      if (settings) state.domains = confirmedDomainList(settings);
      paint();
    },

    onDismissError(): void {
      state.error = null;
      paint();
    },

    onCopySeed(): void {
      void (async () => {
        try {
          if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
            state.notice = 'Буфер обмена недоступен — скопируйте seed вручную.';
            paint();
            return;
          }
          await navigator.clipboard.writeText(state.seed);
          state.notice = 'Seed скопирован в буфер обмена.';
        } catch {
          state.notice = 'Не удалось скопировать seed — выделите его и скопируйте вручную.';
        }
        paint();
      })();
    },

    onPickField(): void {
      if (state.hostname === null || state.restricted || !tab || tab.restricted) {
        setError(USER_ERROR_TEXT.restricted_page);
        paint();
        return;
      }
      // The picker lives on the page: no domain confirmation is needed to create a rule,
      // and nothing is written into any form field.
      void (async () => {
        state.error = null;
        state.notice = null;
        const injected = await injectContent(tab.id);
        if (!injected.ok) {
          setError(injected.message);
          paint();
          return;
        }
        const response = await sendToContent(tab.id, { type: 'ff:pick' });
        if (response.ok && response.kind === 'pick') {
          closePopup();
          return;
        }
        if (!response.ok) {
          setError(response.message);
          paint();
          return;
        }
        setError(USER_ERROR_TEXT.unknown);
        paint();
      })();
    },

    onToggleRules(): void {
      state.showRules = !state.showRules;
      paint();
    },

    onToggleRule(fieldKey: string): void {
      if (!settings || state.hostname === null) return;
      const host = state.hostname;
      const nextRules = rulesForDomain(settings, host).map((rule) => (rule.fieldKey === fieldKey ? { ...rule, enabled: !rule.enabled } : rule));
      const next = setDomainRules(settings, host, nextRules);
      void (async () => {
        if (await persist(next)) {
          state.rules = rulesForDomain(next, host);
        }
        paint();
      })();
    },

    onDeleteRule(fieldKey: string): void {
      if (!settings || state.hostname === null) return;
      const host = state.hostname;
      const nextRules = rulesForDomain(settings, host).filter((rule) => rule.fieldKey !== fieldKey);
      const next = setDomainRules(settings, host, nextRules);
      void (async () => {
        if (await persist(next)) {
          state.rules = rulesForDomain(next, host);
        }
        paint();
      })();
    },
  };

  paint();
  return { state, actions, refresh };
}

export { isContentResponse };
