import { afterEach, describe, expect, it } from 'vitest';
import { createCatalog } from '../src/core/catalog';
import { resolveRuleValue } from '../src/core/rules/apply';
import type { FieldRule } from '../src/core/rules/model';
import { fillPage } from '../src/content/engine';
import { createStrategyRegistry } from '../src/content/strategies/index';
import { discoverFields } from '../src/content/discover';
import { matchRules } from '../src/content/rules';
import type { FillReport } from '../src/shared/result';
import { body, resetBody } from './helpers/dom';

interface FillOpts {
  rules?: readonly FieldRule[];
  profileId?: string;
  seed?: string;
}

async function fill(opts: FillOpts = {}): Promise<FillReport> {
  return fillPage({
    doc: document,
    hostname: 'rules.test',
    catalog: createCatalog(),
    strategies: createStrategyRegistry(),
    profileId: opts.profileId ?? 'ru-valid',
    seed: opts.seed ?? 'rules-seed',
    isDomainConfirmed: () => true,
    rules: opts.rules ?? [],
    timeouts: { totalMs: 3000, comboboxMs: 600 },
    silent: true,
  });
}

const fixed = (fieldKey: string, value: string, extra: Partial<FieldRule> = {}): FieldRule => ({
  fieldKey,
  label: fieldKey,
  mode: 'fixed',
  value,
  enabled: true,
  ...extra,
});

afterEach(() => resetBody());

describe('rules: matching', () => {
  it('matches by stable field key and falls back to a unique CSS selector', () => {
    resetBody();
    body(`
      <label>Email <input name="email" type="email" /></label>
      <label>Телефон <input name="phone" type="tel" /></label>
    `);
    const { candidates } = discoverFields(document);
    const emailKey = candidates[0]?.key ?? '';
    const phoneKey = candidates[1]?.key ?? '';
    expect(emailKey).toMatch(/^d:email$/);

    const matched = matchRules(candidates, [fixed(emailKey, 'a@example.test')]);
    expect(matched[0]?.fieldKey).toBe(emailKey);
    expect(matched[1]).toBeNull();

    // Key changed after a page update: the selector finds exactly one candidate.
    const bySelector = matchRules(candidates, [fixed('d:old-key', 'b@example.test', { selector: 'input[name="phone"]' })]);
    expect(bySelector[0]).toBeNull();
    expect(bySelector[1]?.value).toBe('b@example.test');

    // An ambiguous selector is ignored instead of mass-filling fields.
    const ambiguous = matchRules(candidates, [fixed('d:old', 'x', { selector: 'input' })]);
    expect(ambiguous).toEqual([null, null]);

    // An invalid selector never throws.
    const invalid = matchRules(candidates, [fixed('d:old', 'x', { selector: 'input[' })]);
    expect(invalid).toEqual([null, null]);

    // Key match wins over selector.
    const both = matchRules(candidates, [fixed('d:old', 'sel', { selector: 'input[name="email"]' }), fixed(phoneKey, 'key')]);
    expect(both[0]?.value).toBe('sel');
    expect(both[1]?.value).toBe('key');
  });

  it('ignores disabled rules', () => {
    resetBody();
    body('<label>Email <input name="email" type="email" /></label>');
    const { candidates } = discoverFields(document);
    const matched = matchRules(candidates, [fixed('d:email', 'x', { enabled: false })]);
    expect(matched).toEqual([null]);
  });
});

describe('rules: engine precedence (guards -> rule -> classification -> persona)', () => {
  it('a fixed rule overrides the classifier and generator for a classified field', async () => {
    resetBody();
    body('<label>Email <input name="email" type="email" /></label>');
    const report = await fill({ rules: [fixed('d:email', 'rule@example.test')] });
    expect((document.querySelector('[name="email"]') as HTMLInputElement).value).toBe('rule@example.test');
    expect(report.fields[0]?.status).toBe('filled');
    expect(report.fields[0]?.source).toBe('rule');
    // The value never appears in the report.
    expect(JSON.stringify(report)).not.toContain('rule@example.test');
  });

  it('a rule fills an unclassified field and reports the rule as the source', async () => {
    resetBody();
    body('<label>Загадка <input name="mystery" type="text" /></label>');
    const withoutRule = await fill();
    expect(withoutRule.fields[0]?.reason).toBe('unclassified');
    expect(withoutRule.fields[0]?.source).toBeUndefined();

    const withRule = await fill({ rules: [fixed('d:mystery', 'проверка')] });
    expect((document.querySelector('[name="mystery"]') as HTMLInputElement).value).toBe('проверка');
    expect(withRule.fields[0]?.status).toBe('filled');
    expect(withRule.fields[0]?.dataType).toBeNull();
    expect(withRule.fields[0]?.source).toBe('rule');
    expect(withRule.fields[0]?.reason).toBe('ok');
  });

  it('a rule never bypasses guards: captcha, hidden, disabled, readonly and file stay skipped', async () => {
    resetBody();
    body(`
      <div class="g-recaptcha"><input name="cap" /></div>
      <input name="hid" type="text" hidden />
      <input name="dis" type="text" disabled />
      <input name="ro" type="text" readonly />
      <input name="file" type="file" />
    `);
    const rules = ['cap', 'hid', 'dis', 'ro', 'file'].map((name) => fixed(`d:${name}`, 'x'));
    const report = await fill({ rules });
    const candidates = report.fields.filter((f) => f.fieldKey.startsWith('d:'));
    expect(candidates.map((f) => f.reason)).toEqual(['captcha', 'hidden', 'disabled', 'readonly', 'file_input']);
    expect(report.fields.every((f) => f.status === 'skipped')).toBe(true);
    expect(report.fields.every((f) => f.source === undefined)).toBe(true);
    for (const name of ['cap', 'hid', 'dis', 'ro']) {
      expect((document.querySelector(`[name="${name}"]`) as HTMLInputElement).value).toBe('');
    }
  });

  it('a disabled rule is not applied', async () => {
    resetBody();
    body('<label>Email <input name="email" type="email" /></label>');
    const report = await fill({ rules: [fixed('d:email', 'off@example.test', { enabled: false })] });
    const value = (document.querySelector('[name="email"]') as HTMLInputElement).value;
    expect(value).not.toBe('off@example.test');
    expect(value).toMatch(/@(mail|test|example)\./);
    expect(report.fields[0]?.source).toBeUndefined();
  });

  it('a generator rule uses the catalog generator, deterministically, and rejects unknown generators', async () => {
    resetBody();
    body('<label>Загадка <input name="mystery" type="text" /></label>');
    const rule: FieldRule = { fieldKey: 'd:mystery', label: 'Поле', mode: 'generator', generatorId: 'ru:email', enabled: true };
    const first = await fill({ rules: [rule], seed: 'gen-seed' });
    const value = (document.querySelector('[name="mystery"]') as HTMLInputElement).value;
    expect(value).toMatch(/@(mail|test|example)\./);
    expect(first.fields[0]?.source).toBe('rule');

    resetBody();
    body('<label>Загадка <input name="mystery" type="text" /></label>');
    await fill({ rules: [rule], seed: 'gen-seed' });
    expect((document.querySelector('[name="mystery"]') as HTMLInputElement).value).toBe(value);

    const catalog = createCatalog();
    const resolved = resolveRuleValue(catalog, rule, {
      profileId: 'ru-valid',
      seed: 'gen-seed',
      descriptor: discoverFields(document).candidates[0]!.descriptor,
    });
    expect(resolved).toEqual({ ok: true, value });

    const bad: FieldRule = { ...rule, generatorId: 'ru:does-not-exist' };
    resetBody();
    body('<label>Загадка <input name="mystery" type="text" /></label>');
    const report = await fill({ rules: [bad] });
    expect(report.fields[0]?.reason).toBe('rule_invalid');
    expect(report.fields[0]?.status).toBe('skipped');
    expect((document.querySelector('[name="mystery"]') as HTMLInputElement).value).toBe('');
  });

  it('a fixed rule on a select picks an exact/semantic option and never falls back', async () => {
    resetBody();
    body(`
      <label>Город
        <select name="city">
          <option value="">Выберите город</option>
          <option value="msk">Москва</option>
          <option value="spb">Санкт-Петербург</option>
        </select>
      </label>
    `);
    const okReport = await fill({ rules: [fixed('d:city', 'Санкт-Петербург')] });
    const select = document.querySelector('[name="city"]') as HTMLSelectElement;
    expect(select.selectedIndex).toBe(2);
    expect(okReport.fields[0]?.source).toBe('rule');

    select.selectedIndex = 0;
    const missing = await fill({ rules: [fixed('d:city', 'Владивосток')] });
    expect(select.selectedIndex).toBe(0);
    expect(missing.fields[0]?.reason).toBe('option_not_found');
    expect(missing.fields[0]?.source).toBe('rule');
  });

  it('a rule can pick a radio option by text or value attribute, strictly', async () => {
    resetBody();
    body(`
      <fieldset><legend>Способ доставки</legend>
        <label><input type="radio" name="delivery" value="courier" />Курьер</label>
        <label><input type="radio" name="delivery" value="pickup" />Самовывоз</label>
      </fieldset>
    `);
    const report = await fill({ rules: [fixed('d:delivery', 'Самовывоз')] });
    expect(report.fields[0]?.source).toBe('rule');
    expect((document.querySelector('input[value="pickup"]') as HTMLInputElement).checked).toBe(true);

    resetBody();
    body(`
      <fieldset><legend>Способ доставки</legend>
        <label><input type="radio" name="delivery" value="courier" />Курьер</label>
        <label><input type="radio" name="delivery" value="pickup" />Самовывоз</label>
      </fieldset>
    `);
    const missing = await fill({ rules: [fixed('d:delivery', 'Дрон')] });
    expect(missing.fields[0]?.reason).toBe('option_not_found');
    expect(Array.from(document.querySelectorAll('input')).some((i) => (i as HTMLInputElement).checked)).toBe(false);
  });

  it('a fixed rule can tick a consent checkbox with a truthy value and leave it unchecked otherwise', async () => {
    resetBody();
    body('<label><input type="checkbox" name="agree" /> Согласен</label>');
    await fill({ rules: [fixed('d:agree', 'false')] });
    expect((document.querySelector('[name="agree"]') as HTMLInputElement).checked).toBe(false);

    resetBody();
    body('<label><input type="checkbox" name="agree" /> Согласен</label>');
    const report = await fill({ rules: [fixed('d:agree', 'да')] });
    expect((document.querySelector('[name="agree"]') as HTMLInputElement).checked).toBe(true);
    expect(report.fields[0]?.source).toBe('rule');
  });
});
