// Persistent settings in chrome.storage.local (never storage.sync: nothing leaves the machine).
// Only preferences, the seed, a report without values and confirmed hostnames are stored.
import type { FillReport } from '../shared/result';
import { DEFAULT_PROFILE_ID, DEFAULT_SEED, isValidSeed } from '../core/catalog';
import { isFillReportLike } from '../shared/protocol';

export const SETTINGS_KEY = 'fillforge:settings';
export const LAST_REPORT_KEY = 'fillforge:lastReport';
export const SESSION_REPORT_KEY = 'fillforge:sessionReport';
export const SCHEMA_VERSION = 1;

export interface Settings {
  schemaVersion: typeof SCHEMA_VERSION;
  profileId: string;
  seed: string;
  /** hostname -> unix ms of confirmation. Contains no page data. */
  confirmedDomains: Record<string, number>;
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
  return { schemaVersion: SCHEMA_VERSION, profileId: DEFAULT_PROFILE_ID, seed: DEFAULT_SEED, confirmedDomains: {} };
}

/** Normalizes a domain key for the confirmation list. */
export function normalizeHostname(hostname: string): string {
  return hostname.trim().toLowerCase();
}

/** Coerces untrusted storage contents into a valid Settings object. */
export function sanitizeSettings(raw: unknown, isKnownProfile: (id: string) => boolean): Settings {
  const base = defaultSettings();
  if (typeof raw !== 'object' || raw === null) return base;
  const input = raw as Partial<Record<keyof Settings, unknown>>;

  const profileId = typeof input.profileId === 'string' && isKnownProfile(input.profileId) ? input.profileId : base.profileId;
  const seed = typeof input.seed === 'string' && isValidSeed(input.seed) ? input.seed : base.seed;

  const confirmedDomains: Record<string, number> = {};
  if (typeof input.confirmedDomains === 'object' && input.confirmedDomains !== null && !Array.isArray(input.confirmedDomains)) {
    for (const [key, value] of Object.entries(input.confirmedDomains as Record<string, unknown>)) {
      const host = normalizeHostname(key);
      if (host.length > 0 && host.length <= 253 && typeof value === 'number' && Number.isFinite(value)) {
        confirmedDomains[host] = value;
      }
    }
  }
  return { schemaVersion: SCHEMA_VERSION, profileId, seed, confirmedDomains };
}

export async function loadSettings(area: KeyValueArea, isKnownProfile: (id: string) => boolean): Promise<Settings> {
  let raw: Record<string, unknown>;
  try {
    raw = await area.get(SETTINGS_KEY);
  } catch (error) {
    throw new StorageError('read', error);
  }
  const settings = sanitizeSettings(raw[SETTINGS_KEY], isKnownProfile);
  // If the stored value was absent or invalid, persist a clean version so the next run is stable.
  const rawSettings = raw[SETTINGS_KEY];
  const validShape =
    typeof rawSettings === 'object' &&
    rawSettings !== null &&
    (rawSettings as { schemaVersion?: unknown }).schemaVersion === SCHEMA_VERSION &&
    (rawSettings as { profileId?: unknown }).profileId === settings.profileId &&
    (rawSettings as { seed?: unknown }).seed === settings.seed &&
    (rawSettings as { confirmedDomains?: unknown }).confirmedDomains !== null &&
    typeof (rawSettings as { confirmedDomains?: unknown }).confirmedDomains === 'object' &&
    Object.keys((rawSettings as { confirmedDomains: Record<string, unknown> }).confirmedDomains).length ===
      Object.keys(settings.confirmedDomains).length;
  if (!validShape) {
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
