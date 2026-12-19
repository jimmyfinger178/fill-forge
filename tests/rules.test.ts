import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RULE_SET_ID,
  RULE_VALUE_MAX_LENGTH,
  sanitizeFieldRule,
  sanitizeRuleList,
  sanitizeRuleSet,
  sanitizeRuleSetList,
  type FieldRule,
} from '../src/core/rules/model';

const fixedRule = (overrides: Record<string, unknown> = {}) => ({
  fieldKey: 'd:email',
  label: 'Email',
  mode: 'fixed',
  value: 'qa@example.test',
  enabled: true,
  ...overrides,
});

describe('rules: sanitization', () => {
  it('accepts a valid fixed rule and drops unknown keys', () => {
    const rule = sanitizeFieldRule(fixedRule({ evil: '<script>', selector: ' #email ' }));
    expect(rule).toEqual({
      fieldKey: 'd:email',
      selector: '#email',
      label: 'Email',
      mode: 'fixed',
      value: 'qa@example.test',
      enabled: true,
    });
    expect(rule).not.toHaveProperty('evil');
  });

  it('accepts a valid generator rule and rejects malformed generator ids', () => {
    expect(sanitizeFieldRule(fixedRule({ mode: 'generator', generatorId: 'ru:email', value: undefined }))).toEqual({
      fieldKey: 'd:email',
      label: 'Email',
      mode: 'generator',
      generatorId: 'ru:email',
      enabled: true,
    });
    expect(sanitizeFieldRule(fixedRule({ mode: 'generator', generatorId: 'no-colon' }))).toBeNull();
    expect(sanitizeFieldRule(fixedRule({ mode: 'generator', generatorId: 'ru:<script>' }))).toBeNull();
    expect(sanitizeFieldRule(fixedRule({ mode: 'generator' }))).toBeNull();
  });

  it('validates generator ids against the catalog when requested', () => {
    const options = { isKnownGenerator: (id: string) => id === 'ru:email' };
    expect(sanitizeFieldRule(fixedRule({ mode: 'generator', generatorId: 'ru:email' }), options)).not.toBeNull();
    expect(sanitizeFieldRule(fixedRule({ mode: 'generator', generatorId: 'ru:nope' }), options)).toBeNull();
  });

  it('rejects invalid modes, missing values, oversized values and bad field keys', () => {
    expect(sanitizeFieldRule(fixedRule({ mode: 'other' }))).toBeNull();
    expect(sanitizeFieldRule(fixedRule({ value: 123 }))).toBeNull();
    expect(sanitizeFieldRule(fixedRule({ value: undefined }))).toBeNull();
    expect(sanitizeFieldRule(fixedRule({ value: 'x'.repeat(RULE_VALUE_MAX_LENGTH + 1) }))).toBeNull();
    expect(sanitizeFieldRule(fixedRule({ value: 'x'.repeat(RULE_VALUE_MAX_LENGTH) }))).not.toBeNull();
    expect(sanitizeFieldRule(fixedRule({ fieldKey: '' }))).toBeNull();
    expect(sanitizeFieldRule(fixedRule({ fieldKey: 'k'.repeat(201) }))).toBeNull();
    expect(sanitizeFieldRule(null)).toBeNull();
    expect(sanitizeFieldRule('garbage')).toBeNull();
    expect(sanitizeFieldRule([])).toBeNull();
  });

  it('keeps multi-line fixed values verbatim (only length is checked)', () => {
    const value = 'Первая строка\nВторая строка';
    expect(sanitizeFieldRule(fixedRule({ value }))?.value).toBe(value);
  });

  it('strict import mode requires label and enabled to be present with exact types', () => {
    expect(sanitizeFieldRule(fixedRule({ label: undefined }), { strict: true })).toBeNull();
    expect(sanitizeFieldRule(fixedRule({ enabled: 'yes' }), { strict: true })).toBeNull();
    expect(sanitizeFieldRule(fixedRule({ selector: 5 }), { strict: true })).toBeNull();
    expect(sanitizeFieldRule(fixedRule(), { strict: true })).not.toBeNull();
  });

  it('sanitizes lists: skips invalid items and duplicate field keys, with no rule-count limit', () => {
    const many: FieldRule[] = [];
    for (let i = 0; i < 600; i++) {
      many.push({ fieldKey: `d:field-${i}`, label: `Поле ${i}`, mode: 'fixed', value: String(i), enabled: true });
    }
    const list = sanitizeRuleList([...many, many[0], { bad: true }, null]);
    expect(list).toHaveLength(600);
    expect(list[599]?.fieldKey).toBe('d:field-599');
  });

  it('validates named rule sets: reserved default id and bad ids are rejected', () => {
    const set = sanitizeRuleSet({ id: 'qa', name: 'QA', rules: [fixedRule()] });
    expect(set).toEqual({ id: 'qa', name: 'QA', rules: [expect.objectContaining({ fieldKey: 'd:email' })] });
    expect(sanitizeRuleSet({ id: DEFAULT_RULE_SET_ID, name: 'Default', rules: [] })).toBeNull();
    expect(sanitizeRuleSet({ id: 'bad id!', name: 'X', rules: [] })).toBeNull();
    expect(sanitizeRuleSet({ id: 'x', name: 42, rules: [] })?.name).toBe('Набор');
    expect(sanitizeRuleSetList([{ id: 'a', name: 'A', rules: [] }, { id: 'a', name: 'Dup', rules: [] }])).toHaveLength(1);
  });
});
