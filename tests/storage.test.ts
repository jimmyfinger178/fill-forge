import { describe, expect, it } from 'vitest';
import {
  confirmDomain,
  confirmedDomainList,
  defaultSettings,
  isDomainConfirmed,
  loadLastReport,
  loadSettings,
  normalizeHostname,
  revokeDomain,
  sanitizeSettings,
  saveLastReport,
  saveSettings,
  StorageError,
  type KeyValueArea,
} from '../src/platform/storage';
import type { FillReport } from '../src/shared/result';

function memoryArea(initial: Record<string, unknown> = {}): KeyValueArea & { data: Record<string, unknown>; failRead?: boolean; failWrite?: boolean } {
  const area = {
    data: { ...initial } as Record<string, unknown>,
    failRead: false,
    failWrite: false,
    async get(keys: string | string[]) {
      if (area.failRead) throw new Error('QUOTA_BYTES read failure');
      const list = Array.isArray(keys) ? keys : [keys];
      const out: Record<string, unknown> = {};
      for (const key of list) if (key in area.data) out[key] = area.data[key];
      return out;
    },
    async set(items: Record<string, unknown>) {
      if (area.failWrite) throw new Error('QUOTA_BYTES write failure');
      Object.assign(area.data, items);
    },
    async remove(keys: string | string[]) {
      if (area.failWrite) throw new Error('QUOTA_BYTES write failure');
      for (const key of Array.isArray(keys) ? keys : [keys]) delete area.data[key];
    },
  };
  return area;
}

const knownProfile = (id: string) => id === 'ru-valid' || id === 'edge-cases';

describe('settings storage (local only)', () => {
  it('returns defaults and persists them on first run', async () => {
    const area = memoryArea();
    const settings = await loadSettings(area, knownProfile);
    expect(settings.profileId).toBe('ru-valid');
    expect(settings.seed).toBe('fillforge');
    expect(settings.confirmedDomains).toEqual({});
    expect(area.data['fillforge:settings']).toEqual(settings);
  });

  it('round-trips saved settings and never requires network', async () => {
    const area = memoryArea();
    const saved = confirmDomain({ ...defaultSettings(), profileId: 'edge-cases', seed: 'my-seed' }, 'Example.TEST', 1000);
    await saveSettings(area, saved);
    const loaded = await loadSettings(area, knownProfile);
    expect(loaded).toEqual(saved);
    expect(loaded.seed).toBe('my-seed');
    expect(loaded.profileId).toBe('edge-cases');
  });

  it('repairs stored settings that were corrupted by hand or by an older schema', async () => {
    const area = memoryArea();
    let writes = 0;
    const originalSet = area.set.bind(area);
    area.set = async (items) => {
      writes++;
      await originalSet(items);
    };
    area.data['fillforge:settings'] = { schemaVersion: 0, profileId: 'nope', seed: 123, confirmedDomains: { 'example.test': 'soon' } };
    const loaded = await loadSettings(area, knownProfile);
    expect(loaded).toEqual(defaultSettings());
    expect(area.data['fillforge:settings']).toEqual(defaultSettings());
    expect(writes).toBe(1);
  });

  it('sanitizes corrupted storage contents', () => {
    const settings = sanitizeSettings(
      { profileId: 'evil-profile', seed: 'bad seed <script>', confirmedDomains: { 'Good.Test': 5, '': 1, ['x'.repeat(300)]: 1, bad: 'no' } },
      knownProfile,
    );
    expect(settings.profileId).toBe('ru-valid');
    expect(settings.seed).toBe('fillforge');
    expect(settings.confirmedDomains).toEqual({ 'good.test': 5 });
    expect(sanitizeSettings('garbage', knownProfile).profileId).toBe('ru-valid');
    expect(sanitizeSettings(null, knownProfile).confirmedDomains).toEqual({});
  });

  it('domain confirmation is explicit and revocable', () => {
    let settings = defaultSettings();
    expect(isDomainConfirmed(settings, 'example.test')).toBe(false);
    settings = confirmDomain(settings, 'Example.TEST', 123);
    expect(isDomainConfirmed(settings, 'example.test')).toBe(true);
    expect(isDomainConfirmed(settings, 'sub.example.test')).toBe(false);
    expect(confirmedDomainList(settings)).toEqual([{ hostname: 'example.test', confirmedAt: 123 }]);
    settings = revokeDomain(settings, 'example.test');
    expect(isDomainConfirmed(settings, 'example.test')).toBe(false);
  });

  it('normalizes hostnames', () => {
    expect(normalizeHostname('  Example.COM ')).toBe('example.com');
    expect(normalizeHostname('')).toBe('');
  });

  it('maps read failures to StorageError(read)', async () => {
    const area = memoryArea();
    area.failRead = true;
    await expect(loadSettings(area, knownProfile)).rejects.toBeInstanceOf(StorageError);
    await expect(loadSettings(area, knownProfile)).rejects.toMatchObject({ kind: 'read' });
  });

  it('maps write failures to StorageError(write) and read failures of reports to StorageError(read)', async () => {
    const writer = memoryArea();
    writer.failWrite = true;
    await expect(saveSettings(writer, defaultSettings())).rejects.toMatchObject({ kind: 'write' });
    await expect(saveLastReport(writer, {} as FillReport)).rejects.toMatchObject({ kind: 'write' });
    const reader = memoryArea();
    reader.failRead = true;
    await expect(loadLastReport(reader)).rejects.toMatchObject({ kind: 'read' });
  });

  it('stores and restores the last report only when it has the expected shape', async () => {
    const area = memoryArea();
    expect(await loadLastReport(area)).toBeNull();
    const report: FillReport = {
      version: 1, hostname: 'example.test', profileId: 'ru-valid', profileTitle: 'Валидный пользователь RU', seed: 's',
      startedAt: 1, durationMs: 2, counts: { filled: 1, skipped: 0, unknown: 0 },
      fields: [{ fieldKey: '0:email', label: 'Email', dataType: 'email', status: 'filled', reason: 'ok', frame: 'top' }],
      indicatorShown: true,
    };
    await saveLastReport(area, report);
    expect(await loadLastReport(area)).toEqual(report);
    area.data['fillforge:lastReport'] = { hello: 'world' };
    expect(await loadLastReport(area)).toBeNull();
  });
});
