import { describe, expect, it } from 'vitest';
import {
  activeRuleSetForDomain,
  confirmDomain,
  confirmedDomainList,
  defaultSettings,
  deleteRuleSet,
  isDomainConfirmed,
  loadLastReport,
  loadSettings,
  normalizeHostname,
  revokeDomain,
  ruleSetsForDomain,
  rulesForDomain,
  sanitizeSettings,
  saveLastReport,
  saveRuleSet,
  saveSettings,
  setActiveRuleSet,
  setDomainRules,
  setLicense,
  startTrial,
  StorageError,
  type KeyValueArea,
} from '../src/platform/storage';
import type { FieldRule } from '../src/core/rules/model';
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
    expect(settings.seed).toBe('dummydeck');
    expect(settings.confirmedDomains).toEqual({});
    expect(area.data['dummydeck:settings']).toEqual(settings);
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
    area.data['dummydeck:settings'] = { schemaVersion: 0, profileId: 'nope', seed: 123, confirmedDomains: { 'example.test': 'soon' } };
    const loaded = await loadSettings(area, knownProfile);
    expect(loaded).toEqual(defaultSettings());
    expect(area.data['dummydeck:settings']).toEqual(defaultSettings());
    expect(writes).toBe(1);
  });

  it('migrates settings stored under the legacy fillforge:settings key once and removes the legacy key', async () => {
    const area = memoryArea({
      'fillforge:settings': { schemaVersion: 2, profileId: 'edge-cases', seed: 'old-seed', confirmedDomains: { 'example.test': 7 } },
    });
    const loaded = await loadSettings(area, knownProfile);
    expect(loaded.profileId).toBe('edge-cases');
    expect(loaded.seed).toBe('old-seed');
    expect(loaded.confirmedDomains).toEqual({ 'example.test': 7 });
    expect(area.data['dummydeck:settings']).toEqual(loaded);
    expect('fillforge:settings' in area.data).toBe(false);

    // A fresh key always wins over a stale legacy copy.
    const area2 = memoryArea({
      'dummydeck:settings': { ...defaultSettings(), seed: 'fresh' },
      'fillforge:settings': { ...defaultSettings(), seed: 'stale' },
    });
    const loaded2 = await loadSettings(area2, knownProfile);
    expect(loaded2.seed).toBe('fresh');
    expect('fillforge:settings' in area2.data).toBe(true);
  });

  it('migrates the last report from the legacy key and keeps the report when migration write fails', async () => {
    const legacyReport: FillReport = {
      version: 1, hostname: 'example.test', profileId: 'ru-valid', profileTitle: 'Валидный пользователь RU', seed: 's',
      startedAt: 1, durationMs: 2, counts: { filled: 0, skipped: 1, unknown: 0 },
      fields: [{ fieldKey: '0:email', label: 'Email', dataType: 'email', status: 'skipped', reason: 'hidden', frame: 'top' }],
      indicatorShown: true,
    };
    const area = memoryArea({ 'fillforge:lastReport': legacyReport });
    expect(await loadLastReport(area)).toEqual(legacyReport);
    expect(area.data['dummydeck:lastReport']).toEqual(legacyReport);
    expect('fillforge:lastReport' in area.data).toBe(false);

    const failing = memoryArea({ 'fillforge:lastReport': legacyReport });
    failing.failWrite = true;
    expect(await loadLastReport(failing)).toEqual(legacyReport);
    expect(failing.data['fillforge:lastReport']).toEqual(legacyReport);
  });

  it('sanitizes corrupted storage contents', () => {
    const settings = sanitizeSettings(
      { profileId: 'evil-profile', seed: 'bad seed <script>', confirmedDomains: { 'Good.Test': 5, '': 1, ['x'.repeat(300)]: 1, bad: 'no' } },
      knownProfile,
    );
    expect(settings.profileId).toBe('ru-valid');
    expect(settings.seed).toBe('dummydeck');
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

  it('manages named rule sets per domain and resolves the active rules', () => {
    let settings = defaultSettings();
    const rule = (key: string, value: string): FieldRule => ({ fieldKey: key, label: key, mode: 'fixed', value, enabled: true });
    expect(rulesForDomain(settings, 'Example.TEST')).toEqual([]);
    settings = confirmDomain(settings, 'example.test', 1);

    // Default set: free, unlimited rule count.
    settings = setDomainRules(settings, 'example.test', [rule('d:a', '1')]);
    expect(rulesForDomain(settings, 'example.test')).toHaveLength(1);
    expect(settings.rules['example.test']).toHaveLength(1);

    // Named sets are stored separately and do not touch the default set.
    settings = saveRuleSet(settings, 'example.test', { id: 'qa', name: 'QA', rules: [rule('d:b', '2')] });
    settings = saveRuleSet(settings, 'example.test', { id: 'test', name: 'Test', rules: [rule('d:c', '3')] });
    expect(rulesForDomain(settings, 'example.test')[0]?.fieldKey).toBe('d:a');
    expect(ruleSetsForDomain(settings, 'example.test')).toHaveLength(2);
    expect(activeRuleSetForDomain(settings, 'example.test')).toBeNull();

    settings = setActiveRuleSet(settings, 'example.test', 'qa');
    expect(activeRuleSetForDomain(settings, 'example.test')?.name).toBe('QA');
    expect(rulesForDomain(settings, 'example.test')[0]?.fieldKey).toBe('d:b');
    // Updating rules now updates the active named set, not the default one.
    settings = setDomainRules(settings, 'example.test', [rule('d:b', '22'), rule('d:b2', '23')]);
    expect(settings.rules['example.test']).toHaveLength(1);
    expect(rulesForDomain(settings, 'example.test')).toHaveLength(2);

    // Confirmations survive rule-set edits.
    expect(isDomainConfirmed(settings, 'example.test')).toBe(true);

    // Unknown set id falls back to the default set.
    settings = setActiveRuleSet(settings, 'example.test', 'nope');
    expect(activeRuleSetForDomain(settings, 'example.test')).toBeNull();
    settings = setActiveRuleSet(settings, 'example.test', 'qa');
    settings = deleteRuleSet(settings, 'example.test', 'qa');
    expect(activeRuleSetForDomain(settings, 'example.test')).toBeNull();
    expect(rulesForDomain(settings, 'example.test')[0]?.fieldKey).toBe('d:a');
    expect(ruleSetsForDomain(settings, 'example.test').map((s) => s.id)).toEqual(['test']);
  });

  it('starts the one-time trial once and never overwrites its start', () => {
    let settings = defaultSettings();
    expect(settings.trialStartedAt).toBeNull();
    settings = startTrial(settings, 5000);
    expect(settings.trialStartedAt).toBe(5000);
    settings = startTrial(settings, 9999);
    expect(settings.trialStartedAt).toBe(5000);
    expect(setLicense(settings, null).license).toBeNull();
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

  it('migrates v1/v2 settings to v3 preserving confirmedDomains, profile and seed', async () => {
    const area = memoryArea({
      'dummydeck:settings': {
        schemaVersion: 1,
        profileId: 'edge-cases',
        seed: 'old-seed',
        confirmedDomains: { 'Example.TEST': 123, bad: 'no' },
      },
    });
    const settings = await loadSettings(area, knownProfile);
    expect(settings.schemaVersion).toBe(3);
    expect(settings.profileId).toBe('edge-cases');
    expect(settings.seed).toBe('old-seed');
    expect(settings.confirmedDomains).toEqual({ 'example.test': 123 });
    expect(settings.rules).toEqual({});
    expect(settings.ruleSets).toEqual({});
    expect(settings.activeSetId).toEqual({});
    expect(settings.license).toBeNull();
    expect(settings.trialStartedAt).toBeNull();
    expect(area.data['dummydeck:settings']).toEqual(settings);

    // A second load is canonical: nothing is rewritten.
    let writes = 0;
    const originalSet = area.set.bind(area);
    area.set = async (items) => {
      writes++;
      await originalSet(items);
    };
    expect(await loadSettings(area, knownProfile)).toEqual(settings);
    expect(writes).toBe(0);
  });

  it('sanitizes rules, rule sets, active set ids and rule counts on read', () => {
    const validRule = { fieldKey: 'd:email', label: 'Email', mode: 'fixed', value: 'a@example.test', enabled: true };
    const settings = sanitizeSettings(
      {
        schemaVersion: 2,
        profileId: 'ru-valid',
        seed: 's',
        rules: {
          'Example.TEST': [validRule, validRule, { fieldKey: 'd:bad', label: 'x', mode: 'nope', enabled: true }, { ...validRule, fieldKey: 'd:gen', mode: 'generator', generatorId: 'ru:unknown' }],
          '': [validRule],
        },
        ruleSets: {
          'example.test': [
            { id: 'qa', name: 'QA', rules: [validRule], extra: '<script>' },
            { id: 'qa', name: 'Duplicate', rules: [] },
            { id: 'default', name: 'Reserved', rules: [] },
          ],
          'other.test': 'garbage',
        },
        activeSetId: { 'example.test': 'qa', 'other.test': 'missing' },
      },
      knownProfile,
    );
    expect(Object.keys(settings.rules)).toEqual(['example.test']);
    // Unknown generator ids in stored data are kept as rules (the engine reports rule_invalid).
    expect(settings.rules['example.test']?.map((r) => r.fieldKey)).toEqual(['d:email', 'd:gen']);
    expect(settings.ruleSets['example.test']).toHaveLength(1);
    expect(settings.ruleSets['example.test']?.[0]).toEqual({ id: 'qa', name: 'QA', rules: [validRule] });
    expect(settings.ruleSets['example.test']?.[0]).not.toHaveProperty('extra');
    expect(settings.activeSetId).toEqual({ 'example.test': 'qa' });
  });

  it('sanitizes the stored license and trial start', () => {
    const payload = { v: 1, id: 'lic-1', edition: 'pro', name: 'QA', seats: 1, iat: 100, exp: 200 };
    const key = `DD1-${Buffer.from(JSON.stringify(payload)).toString('base64url')}.c2ln`;
    const settings = sanitizeSettings({ license: { key, edition: 'pro', exp: 200, payload } }, knownProfile);
    expect(settings.license).toEqual({ key, edition: 'pro', exp: 200, payload });
    expect(sanitizeSettings({ license: { key: 'not-a-key', edition: 'pro', exp: 200, payload } }, knownProfile).license).toBeNull();
    expect(sanitizeSettings({ license: { key, edition: 'team', exp: 200, payload } }, knownProfile).license).toBeNull();
    expect(sanitizeSettings({ trialStartedAt: 1234.9 }, knownProfile).trialStartedAt).toBe(1234);
    expect(sanitizeSettings({ trialStartedAt: 'yesterday' }, knownProfile).trialStartedAt).toBeNull();
  });

  it('stores the last report only when it has the expected shape', async () => {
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
    area.data['dummydeck:lastReport'] = { hello: 'world' };
    expect(await loadLastReport(area)).toBeNull();
  });
});
