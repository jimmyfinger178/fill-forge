import { describe, expect, it } from 'vitest';
import { createCatalog } from '../src/core/catalog';
import { DEFAULT_RULE_SET_ID, RULE_SET_NAME_MAX_LENGTH, RULE_VALUE_MAX_LENGTH, type FieldRule } from '../src/core/rules/model';
import {
  DEFAULT_RULE_SET_NAME,
  RULES_FILE_FORMAT,
  RULES_FILE_MAX_LENGTH,
  isValidRuleSetName,
  mergeRuleLists,
  normalizeFileHostname,
  normalizeRuleSetName,
  parseRuleSetFile,
  ruleSetFileData,
  serializeRuleSetFile,
} from '../src/core/rules/serialize';
import {
  activeRuleSetForDomain,
  applyRuleSetImport,
  defaultSettings,
  planRuleSetImport,
  ruleSetsForDomain,
  rulesForDomain,
  setActiveRuleSet,
  setDomainRules,
} from '../src/platform/storage';

const catalog = createCatalog();
const isKnownGenerator = (id: string): boolean => catalog.generators.has(id);

const fixed = (fieldKey: string, value: string, overrides: Partial<FieldRule> = {}): FieldRule => ({
  fieldKey,
  label: `Поле ${fieldKey}`,
  mode: 'fixed',
  value,
  enabled: true,
  ...overrides,
});

function exportedText(rules: readonly FieldRule[], hostname = 'example.test', at = 1_800_000_000_000): string {
  return serializeRuleSetFile({ id: 'qa', name: 'QA-набор', rules: [...rules] }, hostname, at);
}

describe('rules exchange: serialization', () => {
  it('serializes a named or default set into the dummydeck.rules/v1 document and round-trips it', () => {
    const rules: FieldRule[] = [
      fixed('d:email', 'qa@example.test', { selector: '#email', label: 'Email' }),
      { fieldKey: 'd:phone', label: 'Телефон', mode: 'generator', generatorId: 'ru:phone', enabled: false },
    ];
    const text = exportedText(rules);
    const parsedRaw = JSON.parse(text) as Record<string, unknown>;
    expect(parsedRaw['format']).toBe(RULES_FILE_FORMAT);
    expect(parsedRaw['exportedAt']).toBe(1_800_000_000_000);
    expect(parsedRaw['hostname']).toBe('example.test');
    expect(parsedRaw['ruleSet']).toEqual({ id: 'qa', name: 'QA-набор', rules });

    const parsed = parseRuleSetFile(text, { isKnownGenerator });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.file.ruleSet).toEqual({ id: 'qa', name: 'QA-набор', rules });

    const def = ruleSetFileData(null, [fixed('d:a', 'x')]);
    expect(def.id).toBe(DEFAULT_RULE_SET_ID);
    expect(def.name).toBe(DEFAULT_RULE_SET_NAME);
    const defText = serializeRuleSetFile(def, 'Example.TEST');
    const defParsed = parseRuleSetFile(defText, { isKnownGenerator });
    expect(defParsed.ok).toBe(true);
    if (defParsed.ok) {
      expect(defParsed.file.ruleSet.id).toBe('default');
      expect(defParsed.file.hostname).toBe('example.test');
    }
  });

  it('accepts a legacy fillforge.rules/v1 document on import and rewrites the format marker', () => {
    const text = exportedText([fixed('d:email', 'qa@example.test')]);
    const legacy = JSON.parse(text) as Record<string, unknown>;
    legacy['format'] = 'fillforge.rules/v1';
    const parsed = parseRuleSetFile(JSON.stringify(legacy), { isKnownGenerator });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.file.format).toBe(RULES_FILE_FORMAT);
      expect(parsed.file.ruleSet.rules).toHaveLength(1);
    }
  });

  it('drops unknown keys on export and import, including extra properties on rules', () => {
    const hostile = { ...fixed('d:email', 'v'), evil: '<script>', __proto__: { polluted: true } } as FieldRule;
    const text = exportedText([hostile]);
    expect(text).not.toContain('evil');
    expect(text).not.toContain('script');
    const withExtras = JSON.parse(text) as { ruleSet: { rules: Record<string, unknown>[] }; extra: string };
    withExtras.extra = 'drop-me';
    withExtras.ruleSet.rules[0]!['innerHTML'] = '<b>x</b>';
    const parsed = parseRuleSetFile(JSON.stringify(withExtras), { isKnownGenerator });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const rule = parsed.file.ruleSet.rules[0] as unknown as Record<string, unknown>;
      expect(rule['evil']).toBeUndefined();
      expect(rule['innerHTML']).toBeUndefined();
      expect(Object.keys(rule).sort()).toEqual(['enabled', 'fieldKey', 'label', 'mode', 'value']);
    }
  });

  it('accepts names with markup as plain text (they are never interpreted)', () => {
    const text = JSON.stringify({
      format: RULES_FILE_FORMAT,
      ruleSet: { id: 'x', name: '  <img src=x onerror=alert(1)>  ', rules: [] },
    });
    const parsed = parseRuleSetFile(text, { isKnownGenerator });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.file.ruleSet.name).toBe('<img src=x onerror=alert(1)>');
  });

  it('validates names, hostnames and ids', () => {
    expect(normalizeRuleSetName('  Мой   набор  ')).toBe('Мой набор');
    expect(isValidRuleSetName('')).toBe(false);
    expect(isValidRuleSetName('   ')).toBe(false);
    expect(isValidRuleSetName('x'.repeat(RULE_SET_NAME_MAX_LENGTH))).toBe(true);
    expect(isValidRuleSetName('x'.repeat(RULE_SET_NAME_MAX_LENGTH + 1))).toBe(false);
    expect(normalizeFileHostname('Example.TEST')).toBe('example.test');
    expect(normalizeFileHostname('file')).toBe('file');
    expect(normalizeFileHostname('bad host')).toBeNull();
    expect(normalizeFileHostname('a..b')).toBeNull();
    expect(normalizeFileHostname('')).toBeNull();
  });
});

describe('rules exchange: strict validation', () => {
  const base = () => JSON.parse(exportedText([fixed('d:email', 'qa@example.test')])) as {
    format: string;
    hostname: string;
    ruleSet: { id: string; name: string; rules: Record<string, unknown>[] };
  };

  it('rejects empty, oversized and non-JSON input with readable messages', () => {
    expect(parseRuleSetFile('', {})).toEqual({ ok: false, message: 'Вставьте JSON набора правил.' });
    expect(parseRuleSetFile('   \n ', {})).toMatchObject({ ok: false, message: 'Вставьте JSON набора правил.' });
    const tooBig = parseRuleSetFile('x'.repeat(RULES_FILE_MAX_LENGTH + 1), {});
    expect(tooBig.ok).toBe(false);
    if (!tooBig.ok) expect(tooBig.message).toContain('слишком большой');
    const broken = parseRuleSetFile('{not json', {});
    expect(broken.ok).toBe(false);
    if (!broken.ok) expect(broken.message).toContain('Не удалось разобрать JSON');
  });

  it('rejects a wrong format marker, a missing ruleSet, bad hostname and bad exportedAt', () => {
    const wrongFormat = { ...base(), format: 'dummydeck.rules/v2' };
    expect(parseRuleSetFile(JSON.stringify(wrongFormat), {})).toMatchObject({ ok: false });
    const noSet = base() as Partial<ReturnType<typeof base>>;
    delete noSet.ruleSet;
    expect(parseRuleSetFile(JSON.stringify(noSet), {})).toMatchObject({ ok: false, message: expect.stringContaining('ruleSet') });
    expect(parseRuleSetFile(JSON.stringify({ ...base(), hostname: 'bad host!' }), {})).toMatchObject({ ok: false, message: expect.stringContaining('hostname') });
    expect(parseRuleSetFile(JSON.stringify({ ...base(), exportedAt: 'yesterday' }), {})).toMatchObject({ ok: false, message: expect.stringContaining('exportedAt') });
    expect(parseRuleSetFile('[1,2,3]', {})).toMatchObject({ ok: false });
    // A BOM and surrounding whitespace are tolerated (files saved by Windows editors).
    expect(parseRuleSetFile('\uFEFF  ' + JSON.stringify(base()) + '\n', {})).toMatchObject({ ok: true });
  });

  it('rejects invalid set ids and names', () => {
    for (const id of ['bad id', 'a/b', '', 'x'.repeat(41), 42]) {
      const file = base();
      file.ruleSet.id = id as string;
      expect(parseRuleSetFile(JSON.stringify(file), {}), `id=${String(id)}`).toMatchObject({ ok: false, message: expect.stringContaining('id') });
    }
    for (const name of ['', '   ', 'x'.repeat(RULE_SET_NAME_MAX_LENGTH + 1), 42]) {
      const file = base();
      file.ruleSet.name = name as string;
      expect(parseRuleSetFile(JSON.stringify(file), {}), `name=${String(name)}`).toMatchObject({ ok: false, message: expect.stringContaining('name') });
    }
    const reservedDefault = base();
    reservedDefault.ruleSet.id = DEFAULT_RULE_SET_ID;
    reservedDefault.ruleSet.name = DEFAULT_RULE_SET_NAME;
    expect(parseRuleSetFile(JSON.stringify(reservedDefault), {})).toMatchObject({ ok: true });
    // The reserved id with any name is treated as the default set by the storage planner.
    const settings = planRuleSetImport(defaultSettings(), 'example.test', { format: RULES_FILE_FORMAT, exportedAt: 0, hostname: 'example.test', ruleSet: { id: 'default', name: 'Что угодно', rules: [] } });
    expect(settings.target).toBe('default');
  });

  it('rejects malformed rules, unknown generators and duplicates without echoing values', () => {
    const secret = 'super-secret-value-that-must-not-leak';

    const badValueType = base();
    badValueType.ruleSet.rules[0]!['value'] = 12345;
    const r1 = parseRuleSetFile(JSON.stringify(badValueType), { isKnownGenerator });
    expect(r1).toMatchObject({ ok: false, message: expect.stringContaining('Правило №1') });

    const tooLong = base();
    tooLong.ruleSet.rules[0]!['value'] = 'x'.repeat(RULE_VALUE_MAX_LENGTH + 1);
    const r2 = parseRuleSetFile(JSON.stringify(tooLong), { isKnownGenerator });
    expect(r2.ok).toBe(false);
    if (!r2.ok) {
      expect(r2.message).toContain('5000');
      expect(r2.message).not.toContain('xxxx');
    }

    const unknownGenerator = base();
    unknownGenerator.ruleSet.rules[0] = { fieldKey: 'd:phone', label: 'Телефон', mode: 'generator', generatorId: 'ru:not-a-generator', enabled: true };
    const r3 = parseRuleSetFile(JSON.stringify(unknownGenerator), { isKnownGenerator });
    expect(r3).toMatchObject({ ok: false, message: expect.stringContaining('неизвестный генератор') });

    // Without a catalog check the generator id is only format-validated (as in storage reads).
    expect(parseRuleSetFile(JSON.stringify(unknownGenerator), {})).toMatchObject({ ok: true });

    const badGeneratorFormat = base();
    badGeneratorFormat.ruleSet.rules[0] = { fieldKey: 'd:phone', label: 'Телефон', mode: 'generator', generatorId: 'not a generator', enabled: true };
    expect(parseRuleSetFile(JSON.stringify(badGeneratorFormat), {})).toMatchObject({ ok: false });

    const missingEnabled = base();
    delete missingEnabled.ruleSet.rules[0]!['enabled'];
    expect(parseRuleSetFile(JSON.stringify(missingEnabled), { isKnownGenerator })).toMatchObject({ ok: false });

    const missingLabel = base();
    delete missingLabel.ruleSet.rules[0]!['label'];
    expect(parseRuleSetFile(JSON.stringify(missingLabel), { isKnownGenerator })).toMatchObject({ ok: false });

    const duplicate = base();
    duplicate.ruleSet.rules.push({ ...duplicate.ruleSet.rules[0]!, value: 'other' });
    expect(parseRuleSetFile(JSON.stringify(duplicate), { isKnownGenerator })).toMatchObject({ ok: false, message: expect.stringContaining('повторяющийся') });

    // A malformed rule later in the list reports its index and never the fixed value.
    const later = base();
    later.ruleSet.rules[0]!['value'] = secret;
    later.ruleSet.rules.push({ fieldKey: 'd:bad', label: 'x', mode: 'fixed', value: secret, enabled: true }, { fieldKey: 'd:bad2', label: 'x', mode: 'nope', enabled: true });
    const r4 = parseRuleSetFile(JSON.stringify(later), { isKnownGenerator });
    expect(r4.ok).toBe(false);
    if (!r4.ok) {
      expect(r4.message).toContain('Правило №3');
      expect(r4.message).not.toContain(secret);
    }

    const missingSelector = base();
    missingSelector.ruleSet.rules[0]!['selector'] = 42;
    expect(parseRuleSetFile(JSON.stringify(missingSelector), { isKnownGenerator })).toMatchObject({ ok: false });

    const emptyList = base();
    emptyList.ruleSet.rules = [];
    expect(parseRuleSetFile(JSON.stringify(emptyList), { isKnownGenerator })).toMatchObject({ ok: true });
  });
});

describe('rules exchange: merge and import planning', () => {
  it('merges rules by fieldKey: imported rules replace in place, new ones are appended, inputs stay intact', () => {
    const existing = [fixed('d:a', 'old-a'), fixed('d:b', 'old-b')];
    const incoming = [fixed('d:b', 'new-b'), fixed('d:c', 'c')];
    const merged = mergeRuleLists(existing, incoming);
    expect(merged.map((r) => [r.fieldKey, r.value])).toEqual([['d:a', 'old-a'], ['d:b', 'new-b'], ['d:c', 'c']]);
    expect(existing[1]?.value).toBe('old-b');
  });

  it('plans and applies imports for the default set and named sets (new, conflict, replace, merge)', () => {
    let settings = setDomainRules(defaultSettings(), 'example.test', [fixed('d:a', 'default-a'), fixed('d:b', 'default-b')]);
    const makeFile = (id: string, name: string, rules: FieldRule[]) => ({ format: RULES_FILE_FORMAT as typeof RULES_FILE_FORMAT, exportedAt: 0, hostname: 'example.test', ruleSet: { id, name, rules } });

    // Default set conflict: merge keeps the other rules and overrides matching fieldKeys.
    const defaultFile = makeFile('default', DEFAULT_RULE_SET_NAME, [fixed('d:b', 'imported-b'), fixed('d:c', 'imported-c')]);
    expect(planRuleSetImport(settings, 'example.test', defaultFile)).toMatchObject({ conflict: true, target: 'default' });
    const mergedDefault = applyRuleSetImport(settings, 'example.test', defaultFile, 'merge');
    expect(rulesForDomain(mergedDefault, 'example.test').map((r) => [r.fieldKey, r.value])).toEqual([['d:a', 'default-a'], ['d:b', 'imported-b'], ['d:c', 'imported-c']]);
    // Replace overwrites the default set entirely; the original settings are not mutated.
    const replacedDefault = applyRuleSetImport(settings, 'example.test', defaultFile, 'replace');
    expect(rulesForDomain(replacedDefault, 'example.test').map((r) => r.fieldKey)).toEqual(['d:b', 'd:c']);
    expect(rulesForDomain(settings, 'example.test').map((r) => r.fieldKey)).toEqual(['d:a', 'd:b']);

    // Named set: no conflict -> a new set is created and becomes active.
    const qaFile = makeFile('qa', 'QA', [fixed('d:x', 'x')]);
    expect(planRuleSetImport(settings, 'example.test', qaFile)).toMatchObject({ conflict: false, target: 'new', id: 'qa', name: 'QA' });
    settings = applyRuleSetImport(settings, 'example.test', qaFile, 'merge');
    expect(activeRuleSetForDomain(settings, 'example.test')?.id).toBe('qa');
    expect(rulesForDomain(settings, 'example.test').map((r) => r.fieldKey)).toEqual(['d:x']);
    // The default set is intact.
    expect(settings.rules['example.test']?.map((r) => r.fieldKey)).toEqual(['d:a', 'd:b']);

    // The same id again conflicts: merge adds and overrides rules of the existing named set.
    const qaMore = makeFile('qa', 'QA (другой импорт)', [fixed('d:x', 'x2'), fixed('d:y', 'y')]);
    expect(planRuleSetImport(settings, 'example.test', qaMore)).toMatchObject({ conflict: true, target: 'existing', id: 'qa', name: 'QA' });
    const mergedQa = applyRuleSetImport(settings, 'example.test', qaMore, 'merge');
    expect(ruleSetsForDomain(mergedQa, 'example.test')).toHaveLength(1);
    expect(ruleSetsForDomain(mergedQa, 'example.test')[0]?.name).toBe('QA');
    expect(rulesForDomain(mergedQa, 'example.test').map((r) => [r.fieldKey, r.value])).toEqual([['d:x', 'x2'], ['d:y', 'y']]);
    // Replace discards the old rules of that set.
    const replacedQa = applyRuleSetImport(settings, 'example.test', qaMore, 'replace');
    expect(rulesForDomain(replacedQa, 'example.test').map((r) => r.fieldKey)).toEqual(['d:x', 'd:y']);
    expect(rulesForDomain(replacedQa, 'example.test')[0]?.value).toBe('x2');

    // A different id with the same name conflicts by name and keeps the existing id.
    const sameName = makeFile('other-id', 'qa', [fixed('d:z', 'z')]);
    expect(planRuleSetImport(settings, 'example.test', sameName)).toMatchObject({ conflict: true, target: 'existing', id: 'qa' });
    // Importing a default set switches the active set back to the default.
    settings = setActiveRuleSet(settings, 'example.test', null);
    expect(activeRuleSetForDomain(settings, 'example.test')).toBeNull();
    // Named sets of another hostname never conflict.
    expect(planRuleSetImport(settings, 'other.test', qaFile)).toMatchObject({ conflict: false, target: 'new' });
  });

  it('an empty default-set import removes only the default rules and leaves named sets alone', () => {
    let settings = setDomainRules(defaultSettings(), 'example.test', [fixed('d:a', 'a')]);
    settings = applyRuleSetImport(settings, 'example.test', { format: RULES_FILE_FORMAT, exportedAt: 0, hostname: 'example.test', ruleSet: { id: 'qa', name: 'QA', rules: [fixed('d:x', 'x')] } }, 'replace');
    const emptyDefault = { format: RULES_FILE_FORMAT as typeof RULES_FILE_FORMAT, exportedAt: 0, hostname: 'example.test', ruleSet: { id: 'default', name: DEFAULT_RULE_SET_NAME, rules: [] } };
    const next = applyRuleSetImport(settings, 'example.test', emptyDefault, 'replace');
    expect(next.rules['example.test']).toBeUndefined();
    expect(next.activeSetId['example.test']).toBeUndefined();
    expect(next.ruleSets['example.test']).toHaveLength(1);
  });
});
