// Persistent settings in chrome.storage.local (never storage.sync: nothing leaves the machine).
// Only preferences, the seed, a report without values, confirmed hostnames, user rules,
// the license key and the local trial start are stored.
import type { FillReport } from '../shared/result';
import { DEFAULT_PROFILE_ID, DEFAULT_SEED, isValidSeed } from '../core/catalog';
import { isFillReportLike } from '../shared/protocol';
import {
  sanitizeRuleList,
  sanitizeRuleSetList,
  type FieldRule,
  type RuleSet,
} from '../core/rules/model';
import { sanitizeStoredLicense, type StoredLicense } from '../shared/license';

export const SETTINGS_KEY = 'fillforge:settings';
export const LAST_REPORT_KEY = 'fillforge:lastReport';
export const SESSION_REPORT_KEY = 'fillforge:sessionReport';
export const SCHEMA_VERSION = 3;

export interface Settings {
  schemaVersion: typeof SCHEMA_VERSION;
  profileId: string;
  seed: string;
  /** hostname -> unix ms of confirmation. Contains no page data. */
  confirmedDomains: Record<string, number>;
  /** hostname -> field rules of the default set (active unless a named set is selected). */
  rules: Record<string, FieldRule[]>;
  /** hostname -> named rule sets (Pro feature; always sanitized on read). */
  ruleSets: Record<string, RuleSet[]>;
  /** hostname -> id of the active named rule set (absent = the default set is active). */
  activeSetId: Record<string, string>;
  /** Activated license key and its decoded payload (offline verification). */
  license: StoredLicense | null;
  /** One-time local trial start, unix ms. */
  trialStartedAt: number | null;
}

export interface KeyValueArea {
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

export type StorageErrorKind = 'read' | 'write';

export class StorageError extends Error {
  readonly kind: StorageErrorKind;

  constructor(kind: StorageErrorKind, cause?: unknown) {
    super(kind === 'read' ? 'Не удалось прочитать данные из хранилища расширения' : 'Не удалось сохранить данные в хранилище расширения');
    this.name = 'StorageError';
    this.kind = kind;
    this.cause = cause;
  }
}

export function defaultSettings(): Settings {
  return {
    schemaVersion: SCHEMA_VERSION,
    profileId: DEFAULT_PROFILE_ID,
    seed: DEFAULT_SEED,
    confirmedDomains: {},
    rules: {},
    ruleSets: {},
    activeSetId: {},
    license: null,
    trialStartedAt: null,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Normalizes a domain key for the confirmation list. */
export function normalizeHostname(hostname: string): string {
  return hostname.trim().toLowerCase();
}

function isValidHost(host: string): boolean {
  return host.length > 0 && host.length <= 253;
}

function sanitizeRulesMap(raw: unknown, isKnownGenerator?: (id: string) => boolean): Record<string, FieldRule[]> {
  const out: Record<string, FieldRule[]> = {};
  if (!isRecord(raw)) return out;
  for (const [key, value] of Object.entries(raw)) {
    const host = normalizeHostname(key);
    if (!isValidHost(host)) continue;
    const rules = sanitizeRuleList(value, isKnownGenerator ? { isKnownGenerator } : {});
    if (rules.length > 0) out[host] = rules;
  }
  return out;
}

function sanitizeRuleSetsMap(raw: unknown, isKnownGenerator?: (id: string) => boolean): Record<string, RuleSet[]> {
  const out: Record<string, RuleSet[]> = {};
  if (!isRecord(raw)) return out;
  for (const [key, value] of Object.entries(raw)) {
    const host = normalizeHostname(key);
    if (!isValidHost(host)) continue;
    const sets = sanitizeRuleSetList(value, isKnownGenerator ? { isKnownGenerator } : {});
    if (sets.length > 0) out[host] = sets;
  }
  return out;
}

function sanitizeActiveSetIds(raw: unknown, ruleSets: Record<string, RuleSet[]>): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isRecord(raw)) return out;
  for (const [key, value] of Object.entries(raw)) {
    const host = normalizeHostname(key);
    if (!isValidHost(host) || typeof value !== 'string') continue;
    // Only a set that actually exists for this host can be active.
    const sets = ruleSets[host];
    if (sets && sets.some((set) => set.id === value)) out[host] = value;
  }
  return out;
}

export interface SanitizeSettingsOptions {
  /** Rejects rules that reference unknown generators (used by strict import, not by storage reads). */
  isKnownGenerator?: (id: string) => boolean;
}

/** Coerces untrusted storage contents into a valid Settings object (migrating older schemas). */
export function sanitizeSettings(
  raw: unknown,
  isKnownProfile: (id: string) => boolean,
  options: SanitizeSettingsOptions = {},
): Settings {
  const base = defaultSettings();
  if (!isRecord(raw)) return base;

  const profileId = typeof raw['profileId'] === 'string' && isKnownProfile(raw['profileId']) ? raw['profileId'] : base.profileId;
  const seed = typeof raw['seed'] === 'string' && isValidSeed(raw['seed']) ? raw['seed'] : base.seed;

  const confirmedDomains: Record<string, number> = {};
  if (isRecord(raw['confirmedDomains'])) {
    for (const [key, value] of Object.entries(raw['confirmedDomains'])) {
      const host = normalizeHostname(key);
      if (isValidHost(host) && typeof value === 'number' && Number.isFinite(value)) {
        confirmedDomains[host] = value;
      }
    }
  }

  const isKnownGenerator = options.isKnownGenerator;
  const rules = sanitizeRulesMap(raw['rules'], isKnownGenerator);
  const ruleSets = sanitizeRuleSetsMap(raw['ruleSets'], isKnownGenerator);
  const activeSetId = sanitizeActiveSetIds(raw['activeSetId'], ruleSets);
  const license = sanitizeStoredLicense(raw['license']);
  const rawTrial = raw['trialStartedAt'];
  const trialStartedAt = typeof rawTrial === 'number' && Number.isFinite(rawTrial) && rawTrial > 0 ? Math.floor(rawTrial) : null;

  return { schemaVersion: SCHEMA_VERSION, profileId, seed, confirmedDomains, rules, ruleSets, activeSetId, license, trialStartedAt };
}

/** True when the stored value already has the canonical current shape (no migration needed). */
function isCanonicalStored(raw: unknown, settings: Settings): boolean {
  if (!isRecord(raw) || raw['schemaVersion'] !== SCHEMA_VERSION) return false;
  try {
    return JSON.stringify(raw) === JSON.stringify(settings);
  } catch {
    return false;
  }
}

export async function loadSettings(
  area: KeyValueArea,
  isKnownProfile: (id: string) => boolean,
  options: SanitizeSettingsOptions = {},
): Promise<Settings> {
  let raw: Record<string, unknown>;
  try {
    raw = await area.get(SETTINGS_KEY);
  } catch (error) {
    throw new StorageError('read', error);
  }
  const stored = raw[SETTINGS_KEY];
  const settings = sanitizeSettings(stored, isKnownProfile, options);
  // If the stored value was absent, migrated from an older schema or invalid, persist the clean version.
  if (!isCanonicalStored(stored, settings)) {
    try {
      await area.set({ [SETTINGS_KEY]: settings });
    } catch (error) {
      throw new StorageError('write', error);
    }
  }
  return settings;
}

export async function saveSettings(area: KeyValueArea, settings: Settings): Promise<void> {
  try {
    await area.set({ [SETTINGS_KEY]: settings });
  } catch (error) {
    throw new StorageError('write', error);
  }
}

// ---- Domain confirmation ----

export function isDomainConfirmed(settings: Settings, hostname: string): boolean {
  return Object.prototype.hasOwnProperty.call(settings.confirmedDomains, normalizeHostname(hostname));
}

export function confirmDomain(settings: Settings, hostname: string, now: number = Date.now()): Settings {
  const host = normalizeHostname(hostname);
  return { ...settings, confirmedDomains: { ...settings.confirmedDomains, [host]: now } };
}

export function revokeDomain(settings: Settings, hostname: string): Settings {
  const host = normalizeHostname(hostname);
  const next = { ...settings.confirmedDomains };
  delete next[host];
  return { ...settings, confirmedDomains: next };
}

export function confirmedDomainList(settings: Settings): { hostname: string; confirmedAt: number }[] {
  return Object.entries(settings.confirmedDomains)
    .map(([hostname, confirmedAt]) => ({ hostname, confirmedAt }))
    .sort((a, b) => b.confirmedAt - a.confirmedAt);
}

// ---- User rules ----

/** Named rule sets of a domain (not including the default set). */
export function ruleSetsForDomain(settings: Settings, hostname: string): RuleSet[] {
  const host = normalizeHostname(hostname);
  return settings.ruleSets[host] ?? [];
}

/** Active named rule set of a domain, or null when the default set is active. */
export function activeRuleSetForDomain(settings: Settings, hostname: string): RuleSet | null {
  const host = normalizeHostname(hostname);
  const activeId = settings.activeSetId[host];
  if (!activeId) return null;
  return ruleSetsForDomain(settings, host).find((set) => set.id === activeId) ?? null;
}

/** Rules that apply to a domain right now: the active named set, or the default set. */
export function rulesForDomain(settings: Settings, hostname: string): FieldRule[] {
  const host = normalizeHostname(hostname);
  const named = activeRuleSetForDomain(settings, hostname);
  if (named) return named.rules;
  return settings.rules[host] ?? [];
}

/** Replaces the rules of the active set of a domain (default set or the selected named set). */
export function setDomainRules(settings: Settings, hostname: string, rules: readonly FieldRule[]): Settings {
  const host = normalizeHostname(hostname);
  const activeId = settings.activeSetId[host];
  if (activeId) {
    const sets = ruleSetsForDomain(settings, host);
    if (sets.some((set) => set.id === activeId)) {
      const nextSets = sets.map((set) => (set.id === activeId ? { ...set, rules: [...rules] } : set));
      return { ...settings, ruleSets: { ...settings.ruleSets, [host]: nextSets } };
    }
  }
  const nextRules = { ...settings.rules };
  if (rules.length > 0) nextRules[host] = [...rules];
  else delete nextRules[host];
  return { ...settings, rules: nextRules };
}

/** Adds or replaces a named rule set of a domain; the default set id cannot be used here. */
export function saveRuleSet(settings: Settings, hostname: string, set: RuleSet): Settings {
  const host = normalizeHostname(hostname);
  const sets = ruleSetsForDomain(settings, host);
  const exists = sets.some((existing) => existing.id === set.id);
  const nextSets = exists ? sets.map((existing) => (existing.id === set.id ? { ...set, rules: [...set.rules] } : existing)) : [...sets, { ...set, rules: [...set.rules] }];
  return { ...settings, ruleSets: { ...settings.ruleSets, [host]: nextSets } };
}

/** Removes a named rule set; if it was active, the default set becomes active. */
export function deleteRuleSet(settings: Settings, hostname: string, id: string): Settings {
  const host = normalizeHostname(hostname);
  const nextSets = ruleSetsForDomain(settings, host).filter((set) => set.id !== id);
  const nextRuleSets = { ...settings.ruleSets };
  if (nextSets.length > 0) nextRuleSets[host] = nextSets;
  else delete nextRuleSets[host];
  const nextActive = { ...settings.activeSetId };
  if (nextActive[host] === id) delete nextActive[host];
  return { ...settings, ruleSets: nextRuleSets, activeSetId: nextActive };
}

/** Selects a named rule set of a domain, or null to switch back to the default set. */
export function setActiveRuleSet(settings: Settings, hostname: string, id: string | null): Settings {
  const host = normalizeHostname(hostname);
  const nextActive = { ...settings.activeSetId };
  if (id === null || !ruleSetsForDomain(settings, host).some((set) => set.id === id)) {
    delete nextActive[host];
  } else {
    nextActive[host] = id;
  }
  return { ...settings, activeSetId: nextActive };
}

// ---- License and trial ----

export function setLicense(settings: Settings, license: StoredLicense | null): Settings {
  return { ...settings, license };
}

/** Starts the one-time local trial; an existing start timestamp is never overwritten. */
export function startTrial(settings: Settings, now: number = Date.now()): Settings {
  if (settings.trialStartedAt !== null) return settings;
  return { ...settings, trialStartedAt: now };
}

// ---- Reports (never contain generated or user-entered values) ----

export async function saveLastReport(area: KeyValueArea, report: FillReport): Promise<void> {
  try {
    await area.set({ [LAST_REPORT_KEY]: report });
  } catch (error) {
    throw new StorageError('write', error);
  }
}

export async function loadLastReport(area: KeyValueArea): Promise<FillReport | null> {
  let raw: Record<string, unknown>;
  try {
    raw = await area.get(LAST_REPORT_KEY);
  } catch (error) {
    throw new StorageError('read', error);
  }
  return isFillReportLike(raw[LAST_REPORT_KEY]) ? (raw[LAST_REPORT_KEY] as FillReport) : null;
}
