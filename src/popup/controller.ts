// Popup controller: wires state, storage, activeTab and the content script.
// UI is rendered with textContent only; all errors become readable Russian messages.
import { createCatalog, isValidSeed } from '../core/catalog';
import { randomSeed } from '../core/rng';
import { DEFAULT_RULE_SET_ID, RULE_SET_NAME_MAX_LENGTH, type RuleSet } from '../core/rules/model';
import {
  DEFAULT_RULE_SET_NAME,
  isValidRuleSetName,
  normalizeRuleSetName,
  parseRuleSetFile,
  ruleSetFileData,
  serializeRuleSetFile,
} from '../core/rules/serialize';
import {
  activeRuleSetForDomain,
  applyRuleSetImport,
  confirmDomain,
  confirmedDomainList,
  deleteRuleSet,
  isDomainConfirmed,
  loadLastReport,
  loadSettings,
  normalizeHostname,
  planRuleSetImport,
  revokeDomain,
  ruleSetsForDomain,
  rulesForDomain,
  saveLastReport,
  saveRuleSet,
  saveSettings,
  setActiveRuleSet,
  setDomainRules,
  setLicense,
  startTrial,
  StorageError,
  type KeyValueArea,
  type Settings,
} from '../platform/storage';
import {
  accessFromEvaluation,
  formatLicenseDate,
  trialStatus,
  verifyLicenseKey,
  TRIAL_DAYS,
  type AccessState,
  type LicenseEvaluation,
} from '../pro/license';
import {
  downloadReport,
  downloadTextFile,
  fileTimestamp,
  safeHostForFilename,
  type DownloadEnv,
  type ReportExportFormat,
} from '../pro/report-export';
import { sanitizeStoredLicense } from '../shared/license';
import { deriveLicenseView } from './license-view';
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
const isKnownGenerator = (id: string): boolean => catalog.generators.has(id);

/** Readable gate message for Pro-only actions (never blocks the free core). */
export const PRO_REQUIRED_TEXT = 'Доступно в Pro — активируйте ключ или начните пробный период.';

/** Generates a fresh rule set id that matches RULE_SET_ID_RE and does not collide with existing ids. */
function newRuleSetId(existing: readonly RuleSet[], nowMs: number): string {
  const taken = new Set(existing.map((set) => set.id));
  for (let attempt = 0; attempt < 20; attempt++) {
    const id = `set-${nowMs.toString(36)}-${randomSeed().slice(0, 6)}`;
    if (!taken.has(id)) return id;
  }
  return `set-${nowMs.toString(36)}-${existing.length + 1}`;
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

async function loadSessionReport(): Promise<FillReport | null> {
  try {
    const session = chrome.storage.session as unknown as { get(keys: string | string[]): Promise<Record<string, unknown>> } | undefined;
    if (!session) return null;
    const raw = await session.get(['dummydeck:sessionReport', 'fillforge:sessionReport']);
    const value = raw['dummydeck:sessionReport'] ?? raw['fillforge:sessionReport'];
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
  /** Clock used for license expiry and the trial countdown (overridable in tests). */
  now?: () => number;
  /** Offline key verifier (overridable in tests; production always uses the embedded public key). */
  verifyKey?: (key: string, nowMs: number) => Promise<LicenseEvaluation>;
  /** Download seam for local file exports (Blob/anchor); production uses the browser defaults. */
  downloadEnv?: DownloadEnv;
}

const NO_ACCESS: AccessState = {
  pro: false,
  source: null,
  edition: null,
  daysLeft: 0,
  trial: { started: false, active: false, expired: false, daysLeft: 0, startedAt: null },
};

export function createPopupController(root: HTMLElement, options: PopupControllerOptions = {}): PopupController {
  const now = options.now ?? (() => Date.now());
  const verifyKey = options.verifyKey ?? verifyLicenseKey;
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
    seed: 'dummydeck',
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
    ruleSets: [],
    defaultRulesCount: 0,
    activeSetId: null,
    ruleSetNameDraft: '',
    renamingSetId: null,
    renameDraft: '',
    showImport: false,
    importText: '',
    importMode: 'merge',
    rulesMessage: null,
    reportMessage: null,
    license: null,
    access: NO_ACCESS,
    licenseKeyDraft: '',
    licenseBusy: false,
    licenseMessage: null,
  };

  let settings: Settings | null = null;
  let tab: TabInfo | null = null;

  /** Re-evaluates the stored license and trial into state.license / state.access. Never throws. */
  const refreshLicense = async (current: Settings): Promise<void> => {
    try {
      const at = now();
      const trial = trialStatus(current.trialStartedAt, at);
      const evaluation = current.license ? await verifyKey(current.license.key, at) : null;
      const access = accessFromEvaluation(evaluation ?? { status: 'invalid', reason: 'Лицензия не активирована.' }, trial);
      state.access = access;
      state.license = deriveLicenseView(current.license, evaluation, trial, access);
    } catch {
      // License verification must never break the free core: fall back to the free state.
      state.access = NO_ACCESS;
      state.license = deriveLicenseView(null, null, NO_ACCESS.trial, NO_ACCESS);
    }
  };

  const paint = (): void => {
    renderPopup(root, state, actions);
  };

  /** Synchronizes the rule-related state from the current settings and hostname. */
  const syncRules = (current: Settings): void => {
    const host = state.hostname;
    if (host === null || state.restricted) {
      state.rules = [];
      state.ruleSets = [];
      state.defaultRulesCount = 0;
      state.activeSetId = null;
      return;
    }
    state.rules = rulesForDomain(current, host);
    state.ruleSets = ruleSetsForDomain(current, host);
    state.defaultRulesCount = (current.rules[host] ?? []).length;
    state.activeSetId = activeRuleSetForDomain(current, host)?.id ?? null;
  };

  /** True when the user may manage multiple sets, import/export and export reports. */
  const hasPro = (): boolean => state.access.pro === true;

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
    await refreshLicense(settings);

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
    syncRules(settings);
    state.reportMessage = null;
    state.rulesMessage = null;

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
        await setBadge(tab.id, 'T', '#4338ca', `Dummy Deck: заполнено полей — ${response.report.counts.filled}`);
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

  const previewOnActiveTab = async (activeSettings: Settings): Promise<void> => {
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
      type: 'ff:preview',
      profileId: activeSettings.profileId,
      seed: activeSettings.seed,
    });
    state.busy = false;

    if (response.ok && response.kind === 'fill') {
      // A dry-run report is shown but never stored as the last/session report.
      state.report = response.report;
      state.reportMessage = null;
      paint();
      return;
    }
    if (response.ok && response.kind === 'pending') {
      state.notice = response.message;
      paint();
      return;
    }
    if (!response.ok) {
      setError(response.message);
      paint();
      return;
    }
    setError(USER_ERROR_TEXT.unknown);
    paint();
  };

  const clearOnActiveTab = async (): Promise<void> => {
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

    const response: ContentResponse = await sendToContent(tab.id, { type: 'ff:clear' });
    state.busy = false;
    if (response.ok && response.kind === 'cleared') {
      if (state.report) {
        state.reportMessage = { tone: response.cleared > 0 ? 'ok' : 'error', text: response.message };
      } else if (response.cleared > 0) {
        state.notice = response.message;
      } else {
        setError(response.message);
      }
      paint();
      return;
    }
    if (!response.ok) {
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

    onPreview(): void {
      if (state.busy || !settings) return;
      if (!isValidSeed(state.seed)) {
        setError(USER_ERROR_TEXT.invalid_seed);
        paint();
        return;
      }
      void previewOnActiveTab({ ...settings, seed: state.seed, profileId: state.selectedProfileId });
    },

    onClearFilled(): void {
      if (state.busy || !settings) return;
      void clearOnActiveTab();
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
          syncRules(next);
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
          syncRules(next);
        }
        paint();
      })();
    },

    onRuleSetNameInput(value: string): void {
      // Kept in state only; the input is not re-rendered while typing.
      state.ruleSetNameDraft = value;
    },

    onSelectRuleSet(id: string | null): void {
      if (!settings || state.hostname === null) return;
      const host = state.hostname;
      // The default set is always available; named sets and switching between them are Pro.
      if (id !== null && !hasPro()) {
        state.rulesMessage = { tone: 'error', text: PRO_REQUIRED_TEXT };
        paint();
        return;
      }
      if (id !== null && activeRuleSetForDomain(settings, host)?.id === id) return;
      const next = setActiveRuleSet(settings, host, id);
      void (async () => {
        if (await persist(next)) {
          syncRules(next);
          state.rulesMessage = null;
          state.renamingSetId = null;
        }
        paint();
      })();
    },

    onCreateRuleSet(): void {
      if (!settings || state.hostname === null) return;
      if (!hasPro()) {
        state.rulesMessage = { tone: 'error', text: PRO_REQUIRED_TEXT };
        paint();
        return;
      }
      const raw = state.ruleSetNameDraft;
      if (!isValidRuleSetName(raw)) {
        state.rulesMessage = { tone: 'error', text: `Введите название набора: от 1 до ${RULE_SET_NAME_MAX_LENGTH} символов.` };
        paint();
        return;
      }
      const name = normalizeRuleSetName(raw);
      const lower = name.toLowerCase();
      const existing = ruleSetsForDomain(settings, state.hostname);
      if (lower === DEFAULT_RULE_SET_NAME.toLowerCase() || existing.some((set) => set.name.toLowerCase() === lower)) {
        state.rulesMessage = { tone: 'error', text: 'Набор с таким названием уже есть на этом сайте.' };
        paint();
        return;
      }
      const host = state.hostname;
      const set: RuleSet = { id: newRuleSetId(existing, now()), name, rules: [] };
      const next = setActiveRuleSet(saveRuleSet(settings, host, set), host, set.id);
      void (async () => {
        if (await persist(next)) {
          syncRules(next);
          state.ruleSetNameDraft = '';
          state.rulesMessage = { tone: 'ok', text: `Набор «${name}» создан и выбран активным.` };
        }
        paint();
      })();
    },

    onRenameRuleSet(id: string, rawName: string): void {
      if (!settings || state.hostname === null) return;
      if (!hasPro()) {
        state.rulesMessage = { tone: 'error', text: PRO_REQUIRED_TEXT };
        paint();
        return;
      }
      if (id === DEFAULT_RULE_SET_ID) {
        state.rulesMessage = { tone: 'error', text: 'Набор по умолчанию переименовать нельзя.' };
        paint();
        return;
      }
      if (!isValidRuleSetName(rawName)) {
        state.rulesMessage = { tone: 'error', text: `Введите название набора: от 1 до ${RULE_SET_NAME_MAX_LENGTH} символов.` };
        paint();
        return;
      }
      const host = state.hostname;
      const name = normalizeRuleSetName(rawName);
      const lower = name.toLowerCase();
      const existing = ruleSetsForDomain(settings, host);
      const current = existing.find((set) => set.id === id);
      if (!current) return;
      if (lower === DEFAULT_RULE_SET_NAME.toLowerCase() || existing.some((set) => set.id !== id && set.name.toLowerCase() === lower)) {
        state.rulesMessage = { tone: 'error', text: 'Набор с таким названием уже есть на этом сайте.' };
        paint();
        return;
      }
      const next = saveRuleSet(settings, host, { ...current, name });
      void (async () => {
        if (await persist(next)) {
          syncRules(next);
          state.renamingSetId = null;
          state.renameDraft = '';
          state.rulesMessage = { tone: 'ok', text: `Набор переименован в «${name}».` };
        }
        paint();
      })();
    },

    onRenameStart(id: string): void {
      const set = state.ruleSets.find((item) => item.id === id);
      if (!set) return;
      state.renamingSetId = id;
      state.renameDraft = set.name;
      paint();
    },

    onRenameDraftInput(value: string): void {
      // Kept in state only; the rename input is not re-rendered while typing.
      state.renameDraft = value;
    },

    onRenameCancel(): void {
      state.renamingSetId = null;
      state.renameDraft = '';
      paint();
    },

    onToggleImport(): void {
      state.showImport = !state.showImport;
      state.rulesMessage = null;
      paint();
    },

    onDeleteRuleSet(id: string): void {
      if (!settings || state.hostname === null) return;
      if (!hasPro()) {
        state.rulesMessage = { tone: 'error', text: PRO_REQUIRED_TEXT };
        paint();
        return;
      }
      const host = state.hostname;
      const target = ruleSetsForDomain(settings, host).find((set) => set.id === id);
      if (!target) return;
      const next = deleteRuleSet(settings, host, id);
      void (async () => {
        if (await persist(next)) {
          syncRules(next);
          state.rulesMessage = { tone: 'ok', text: `Набор «${target.name}» удалён.` };
        }
        paint();
      })();
    },

    onDuplicateRuleSet(id: string): void {
      if (!settings || state.hostname === null) return;
      if (!hasPro()) {
        state.rulesMessage = { tone: 'error', text: PRO_REQUIRED_TEXT };
        paint();
        return;
      }
      const host = state.hostname;
      const existing = ruleSetsForDomain(settings, host);
      const source = existing.find((set) => set.id === id);
      if (!source) return;
      const baseName = `${source.name} — копия`.slice(0, RULE_SET_NAME_MAX_LENGTH);
      let name = baseName;
      let counter = 2;
      while (name.toLowerCase() === DEFAULT_RULE_SET_NAME.toLowerCase() || existing.some((set) => set.name.toLowerCase() === name.toLowerCase())) {
        name = `${source.name} — копия ${counter}`.slice(0, RULE_SET_NAME_MAX_LENGTH);
        counter += 1;
      }
      const copy: RuleSet = { id: newRuleSetId(existing, now()), name, rules: source.rules.map((rule) => ({ ...rule })) };
      const next = saveRuleSet(settings, host, copy);
      void (async () => {
        if (await persist(next)) {
          syncRules(next);
          state.rulesMessage = { tone: 'ok', text: `Создан набор «${name}».` };
        }
        paint();
      })();
    },

    onExportRuleSet(): void {
      if (!settings || state.hostname === null) return;
      if (!hasPro()) {
        state.rulesMessage = { tone: 'error', text: PRO_REQUIRED_TEXT };
        paint();
        return;
      }
      const host = state.hostname;
      const activeNamed = activeRuleSetForDomain(settings, host);
      const data = ruleSetFileData(activeNamed, settings.rules[host] ?? []);
      const at = now();
      let text: string;
      try {
        text = serializeRuleSetFile(data, host, at);
      } catch {
        state.rulesMessage = { tone: 'error', text: 'Не удалось подготовить файл набора правил.' };
        paint();
        return;
      }
      const filename = `dummydeck-rules-${safeHostForFilename(host)}-${(activeNamed?.id ?? DEFAULT_RULE_SET_ID).slice(0, 40)}-${fileTimestamp(at)}.json`;
      const result = downloadTextFile(filename, text, 'application/json;charset=utf-8', options.downloadEnv ?? {});
      state.rulesMessage = result.ok
        ? { tone: 'ok', text: `Файл набора «${data.name}» сохранён: ${result.filename} (правил: ${data.rules.length}).` }
        : { tone: 'error', text: result.message };
      paint();
    },

    onImportTextInput(value: string): void {
      // Kept in state only; the textarea is not re-rendered while typing.
      state.importText = value;
    },

    onImportModeChange(mode: 'merge' | 'replace'): void {
      state.importMode = mode === 'replace' ? 'replace' : 'merge';
      paint();
    },

    onImportRuleSet(): void {
      if (!settings || state.hostname === null) return;
      if (!hasPro()) {
        state.rulesMessage = { tone: 'error', text: PRO_REQUIRED_TEXT };
        paint();
        return;
      }
      const host = state.hostname;
      const parsed = parseRuleSetFile(state.importText, { isKnownGenerator });
      if (!parsed.ok) {
        // Validation messages never echo rule values.
        state.rulesMessage = { tone: 'error', text: parsed.message };
        paint();
        return;
      }
      const plan = planRuleSetImport(settings, host, parsed.file);
      const next = applyRuleSetImport(settings, host, parsed.file, plan.conflict ? state.importMode : 'replace');
      const count = parsed.file.ruleSet.rules.length;
      void (async () => {
        if (await persist(next)) {
          syncRules(next);
          state.importText = '';
          const action = plan.target === 'new' ? 'создан новый набор' : plan.conflict ? (state.importMode === 'replace' ? 'набор заменён' : 'правила объединены') : 'набор импортирован';
          state.rulesMessage = { tone: 'ok', text: `Импорт выполнен: ${action} «${plan.name}», правил в файле: ${count}.` };
        } else {
          state.rulesMessage = { tone: 'error', text: USER_ERROR_TEXT.storage_write_failed };
        }
        paint();
      })();
    },

    onExportReport(format: ReportExportFormat): void {
      if (!hasPro()) {
        state.reportMessage = { tone: 'error', text: PRO_REQUIRED_TEXT };
        paint();
        return;
      }
      if (!state.report) {
        state.reportMessage = { tone: 'error', text: 'Отчёта пока нет — сначала заполните форму.' };
        paint();
        return;
      }
      const result = downloadReport(state.report, format, options.downloadEnv ?? {});
      state.reportMessage = result.ok
        ? { tone: 'ok', text: `Отчёт сохранён: ${result.filename}` }
        : { tone: 'error', text: result.message };
      paint();
    },

    onLicenseKeyInput(value: string): void {
      // Kept in state only; the input is not re-rendered while typing.
      state.licenseKeyDraft = value;
    },

    onActivateLicense(): void {
      if (!settings || state.licenseBusy) return;
      const key = state.licenseKeyDraft.trim();
      if (key.length === 0) {
        state.licenseMessage = { tone: 'error', text: 'Введите лицензионный ключ вида DD1-…' };
        paint();
        return;
      }
      state.licenseBusy = true;
      state.licenseMessage = null;
      paint();
      void (async () => {
        const evaluation = await verifyKey(key, now());
        if (!settings) {
          state.licenseBusy = false;
          paint();
          return;
        }
        if (evaluation.status === 'invalid') {
          state.licenseBusy = false;
          state.licenseMessage = { tone: 'error', text: `Ключ недействителен: ${evaluation.reason}` };
          paint();
          return;
        }
        if (evaluation.status === 'unsupported') {
          state.licenseBusy = false;
          state.licenseMessage = { tone: 'error', text: evaluation.reason };
          paint();
          return;
        }
        if (evaluation.status === 'expired') {
          state.licenseBusy = false;
          state.licenseMessage = { tone: 'error', text: `Срок действия ключа истёк ${formatLicenseDate(evaluation.expiredAt)}. Активируйте действующий ключ.` };
          paint();
          return;
        }
        const stored = sanitizeStoredLicense({ key, edition: evaluation.edition, exp: evaluation.payload.exp, payload: evaluation.payload });
        if (!stored) {
          state.licenseBusy = false;
          state.licenseMessage = { tone: 'error', text: 'Ключ недействителен: не удалось сохранить данные лицензии.' };
          paint();
          return;
        }
        const next = setLicense(settings, stored);
        const saved = await persist(next);
        state.licenseBusy = false;
        if (!saved) {
          paint();
          return;
        }
        await refreshLicense(next);
        state.licenseKeyDraft = '';
        // Gate messages from the free state are stale once Pro is active.
        if (state.access.pro) {
          if (state.rulesMessage?.text === PRO_REQUIRED_TEXT) state.rulesMessage = null;
          if (state.reportMessage?.text === PRO_REQUIRED_TEXT) state.reportMessage = null;
        }
        state.licenseMessage = {
          tone: 'ok',
          text: evaluation.edition === 'demo'
            ? 'DEMO-лицензия активирована. Pro-функции доступны для знакомства.'
            : `Лицензия ${evaluation.edition === 'team' ? 'Team' : 'Pro'} активирована до ${formatLicenseDate(evaluation.payload.exp)}.`,
        };
        paint();
      })();
    },

    onStartTrial(): void {
      if (!settings || state.licenseBusy) return;
      if (settings.trialStartedAt !== null) {
        state.licenseMessage = { tone: 'error', text: 'Пробный период уже использован на этом устройстве. Его нельзя начать повторно.' };
        paint();
        return;
      }
      state.licenseBusy = true;
      state.licenseMessage = null;
      paint();
      const next = startTrial(settings, now());
      void (async () => {
        const saved = await persist(next);
        state.licenseBusy = false;
        if (!saved) {
          paint();
          return;
        }
        await refreshLicense(next);
        state.licenseMessage = { tone: 'ok', text: `Пробный период Pro начался: ${TRIAL_DAYS} дней.` };
        if (state.rulesMessage?.text === PRO_REQUIRED_TEXT) state.rulesMessage = null;
        if (state.reportMessage?.text === PRO_REQUIRED_TEXT) state.reportMessage = null;
        paint();
      })();
    },

    onRemoveLicense(): void {
      if (!settings || state.licenseBusy) return;
      state.licenseBusy = true;
      state.licenseMessage = null;
      const next = setLicense(settings, null);
      void (async () => {
        const saved = await persist(next);
        state.licenseBusy = false;
        if (!saved) {
          paint();
          return;
        }
        await refreshLicense(next);
        state.licenseKeyDraft = '';
        state.rulesMessage = null;
        state.reportMessage = null;
        state.licenseMessage = { tone: 'ok', text: 'Лицензия удалена с этого устройства.' };
        paint();
      })();
    },
  };

  paint();
  return { state, actions, refresh };
}

export { isContentResponse };
