import { afterEach, describe, expect, it } from 'vitest';
import { fillPage } from '../src/content/engine';
import { createCatalog } from '../src/core/catalog';
import { createStrategyRegistry } from '../src/content/strategies/index';
import { discoverFields } from '../src/content/discover';
import { getPersona } from '../src/core/persona';
import { fieldRng } from '../src/core/rng';
import type { FillReport } from '../src/shared/result';
import { resetBody, body } from './helpers/dom';

async function fill(profileId = 'ru-valid', seed = 'radio-seed'): Promise<FillReport> {
  return fillPage({
    doc: document,
    hostname: 'radio.test',
    catalog: createCatalog(),
    strategies: createStrategyRegistry(),
    profileId,
    seed,
    isDomainConfirmed: () => true,
    timeouts: { totalMs: 3000 },
    silent: true,
  });
}

function checkedValue(root: ParentNode, name: string): string | null {
  const radios = Array.from(root.querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${name}"]`));
  const checked = radios.filter((r) => r.checked);
  if (checked.length !== 1) return null;
  return checked[0]?.getAttribute('value') ?? null;
}

afterEach(() => resetBody());

const GENDER_GROUP = (id: string, legend: string, values: string[]) => `
  <fieldset id="${id}">
    <legend>${legend}</legend>
    ${values.map((v) => `<label><input type="radio" name="${id}" value="${v}" />${v}</label>`).join('')}
  </fieldset>
`;

describe('radio groups: discovery', () => {
  it('reports one candidate per named group with the fieldset legend as the label', () => {
    resetBody();
    body(`
      ${GENDER_GROUP('sex', 'Пол', ['male', 'female'])}
      <fieldset><legend>Способ доставки</legend>
        <label><input type="radio" name="delivery" value="courier" />Курьер</label>
        <label><input type="radio" name="delivery" value="pickup" />Самовывоз</label>
      </fieldset>
    `);
    const { candidates } = discoverFields(document);
    expect(candidates).toHaveLength(2);
    expect(candidates[0]?.descriptor.control).toBe('radio');
    expect(candidates[0]?.label).toBe('Пол');
    expect(candidates[0]?.members).toHaveLength(2);
    expect(candidates[0]?.guard).toBeNull();
    expect(candidates[1]?.label).toBe('Способ доставки');
    expect(candidates[1]?.members).toHaveLength(2);
  });

  it('groups radios per form and per shadow root, not across boundaries', () => {
    resetBody();
    const root = body(`
      <form id="a">${GENDER_GROUP('x', 'A', ['male', 'female'])}</form>
      <form id="b">${GENDER_GROUP('x', 'B', ['male', 'female'])}</form>
      <div id="host"></div>
    `);
    const host = root.querySelector('#host') as HTMLElement;
    const shadow = host.attachShadow({ mode: 'open' });
    const wrap = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = 'В тени';
    wrap.appendChild(legend);
    for (const v of ['m', 'f']) {
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'x';
      input.setAttribute('value', v);
      wrap.appendChild(input);
    }
    shadow.appendChild(wrap);
    const { candidates } = discoverFields(document);
    const radios = candidates.filter((c) => c.descriptor.control === 'radio');
    expect(radios).toHaveLength(3);
    expect(radios.map((r) => r.label)).toEqual(['A', 'B', 'В тени']);
  });

  it('skips an entirely disabled or hidden group and keeps the reason', () => {
    resetBody();
    body(`
      <fieldset><legend>Отключено</legend>
        <label><input type="radio" name="d" value="1" disabled />1</label>
        <label><input type="radio" name="d" value="2" disabled />2</label>
      </fieldset>
      <fieldset hidden><legend>Скрыто</legend>
        <label><input type="radio" name="h" value="1" />1</label>
        <label><input type="radio" name="h" value="2" />2</label>
      </fieldset>
    `);
    const { candidates } = discoverFields(document);
    expect(candidates.map((c) => c.guard)).toEqual(['disabled', 'hidden']);
  });
});

describe('radio groups: persona consistency', () => {
  it('RU: gender and salutation groups match the single persona', async () => {
    resetBody();
    const root = body(`
      ${GENDER_GROUP('gender', 'Пол', ['male', 'female'])}
      ${GENDER_GROUP('salutation', 'Обращение', ['mr', 'ms'])}
    `);
    const report = await fill('ru-valid', 'persona-radio');
    const persona = getPersona('ru-valid', 'persona-radio');
    expect(report.counts.filled).toBe(2);
    expect(checkedValue(root, 'gender')).toBe(persona.gender === 'male' ? 'male' : 'female');
    // RU persona titles are "Г-н"/"Г-жа"; the mr/ms value attributes are recognised semantically.
    expect(checkedValue(root, 'salutation')).toBe(persona.gender === 'male' ? 'mr' : 'ms');
    expect(report.fields.every((f) => f.dataType === 'gender' || f.dataType === 'title')).toBe(true);
  });

  it('EN: Mr./Ms. labels and values follow the persona; Cyrillic labels work too', async () => {
    resetBody();
    const root = body(`
      <fieldset><legend>Gender</legend>
        <label><input type="radio" name="gender" value="M" />Male</label>
        <label><input type="radio" name="gender" value="F" />Female</label>
      </fieldset>
      <fieldset><legend>Salutation</legend>
        <label><input type="radio" name="salutation" value="mr" />Mr.</label>
        <label><input type="radio" name="salutation" value="ms" />Ms.</label>
      </fieldset>
      <fieldset><legend>Пол</legend>
        <label><input type="radio" name="sex_ru" value="m" />Мужской</label>
        <label><input type="radio" name="sex_ru" value="f" />Женский</label>
      </fieldset>
    `);
    const report = await fill('en-valid', 'en-radio');
    const persona = getPersona('en-valid', 'en-radio');
    expect(report.counts.filled).toBe(3);
    expect(checkedValue(root, 'gender')).toBe(persona.gender === 'male' ? 'M' : 'F');
    expect(checkedValue(root, 'salutation')).toBe(persona.gender === 'male' ? 'mr' : 'ms');
    expect(checkedValue(root, 'sex_ru')).toBe(persona.gender === 'male' ? 'm' : 'f');
  });

  it('finds the matching option by visible label when the value attribute is opaque', async () => {
    resetBody();
    const root = body(`
      <fieldset><legend>Пол</legend>
        <label><input type="radio" name="gender" value="opt-1" />Женский</label>
        <label><input type="radio" name="gender" value="opt-2" />Мужской</label>
      </fieldset>
    `);
    await fill('ru-valid', 'opaque-values');
    const persona = getPersona('ru-valid', 'opaque-values');
    expect(checkedValue(root, 'gender')).toBe(persona.gender === 'male' ? 'opt-2' : 'opt-1');
  });

  it('skips with option_not_found when the group offers no matching persona option', async () => {
    resetBody();
    const root = body(`
      <fieldset><legend>Обращение</legend>
        <label><input type="radio" name="salutation" value="dr" />Доктор</label>
        <label><input type="radio" name="salutation" value="prof" />Профессор</label>
      </fieldset>
    `);
    const report = await fill('ru-valid', 'no-match');
    expect(report.fields[0]?.reason).toBe('option_not_found');
    expect(report.counts.skipped).toBe(1);
    expect(Array.from(root.querySelectorAll('input')).some((i) => (i as HTMLInputElement).checked)).toBe(false);
  });
});

describe('radio groups: deterministic free choice', () => {
  it('chooses the same option for the same seed and field key, without depending on other fields', async () => {
    const html = `
      <fieldset><legend>Способ доставки</legend>
        <label><input type="radio" name="delivery" value="courier" />Курьер</label>
        <label><input type="radio" name="delivery" value="pickup" />Самовывоз</label>
        <label><input type="radio" name="delivery" value="post" />Почта</label>
      </fieldset>
    `;
    resetBody();
    const root = body(html);
    const first = await fill('ru-valid', 'det-seed');
    expect(first.counts.filled).toBe(1);
    expect(first.fields[0]?.dataType).toBe('choice');
    const picked = checkedValue(root, 'delivery');
    expect(picked).not.toBeNull();
    // Deterministic formula: fieldRng(seed, profileId, fieldKey) over available options.
    const fieldKey = first.fields[0]?.fieldKey ?? '';
    const expected = ['courier', 'pickup', 'post'][fieldRng('det-seed', 'ru-valid', fieldKey).int(0, 2)];
    expect(picked).toBe(expected);

    // Repeat on a fresh DOM: same seed -> same option.
    resetBody();
    const root2 = body(html);
    const second = await fill('ru-valid', 'det-seed');
    expect(checkedValue(root2, 'delivery')).toBe(picked);
    expect(second.fields[0]?.fieldKey).toBe(fieldKey);

    // Adding another field before the group must not shift the choice.
    resetBody();
    const root3 = body(`<label>Email <input name="email" type="email" /></label>${html}`);
    await fill('ru-valid', 'det-seed');
    expect(checkedValue(root3, 'delivery')).toBe(picked);
  });

  it('never chooses disabled options and reports the chosen label in the detail', async () => {
    resetBody();
    const root = body(`
      <fieldset><legend>Способ доставки</legend>
        <label><input type="radio" name="delivery" value="courier" disabled />Курьер</label>
        <label><input type="radio" name="delivery" value="pickup" />Самовывоз</label>
      </fieldset>
    `);
    for (const seed of ['s1', 's2', 's3', 's4']) {
      for (const r of Array.from(root.querySelectorAll('input'))) (r as HTMLInputElement).checked = false;
      const report = await fill('ru-valid', seed);
      expect(checkedValue(root, 'delivery')).toBe('pickup');
      expect(report.fields[0]?.status).toBe('filled');
      expect(report.fields[0]?.detail).toContain('Самовывоз');
    }
  });

  it('edge-cases picks an arbitrary available option deterministically, and still respects disabled', async () => {
    resetBody();
    const root = body(`
      <fieldset><legend>Способ доставки</legend>
        <label><input type="radio" name="delivery" value="a" />A</label>
        <label><input type="radio" name="delivery" value="b" />B</label>
        <label><input type="radio" name="delivery" value="c" disabled />C</label>
      </fieldset>
    `);
    const report = await fill('edge-cases', 'edge-radio');
    expect(report.counts.filled).toBe(1);
    expect(['a', 'b']).toContain(checkedValue(root, 'delivery'));
  });
});

describe('radio groups: guards and write-only', () => {
  it('skips CAPTCHA, hidden and all-disabled groups with reasons and leaves them untouched', async () => {
    resetBody();
    const root = body(`
      <div class="g-recaptcha"><fieldset><legend>Капча</legend>
        <label><input type="radio" name="cap" value="1" />1</label>
        <label><input type="radio" name="cap" value="2" />2</label>
      </fieldset></div>
      <fieldset hidden><legend>Скрыто</legend>
        <label><input type="radio" name="hid" value="1" />1</label>
        <label><input type="radio" name="hid" value="2" />2</label>
      </fieldset>
      <fieldset><legend>Отключено</legend>
        <label><input type="radio" name="dis" value="1" disabled />1</label>
        <label><input type="radio" name="dis" value="2" disabled />2</label>
      </fieldset>
    `);
    const report = await fill();
    // Structural skip for the CAPTCHA container itself has no data type; radio groups do.
    const reasons = report.fields.filter((f) => f.dataType !== null).map((f) => f.reason).sort();
    expect(reasons).toEqual(['captcha', 'disabled', 'hidden']);
    expect(Array.from(root.querySelectorAll('input')).some((i) => (i as HTMLInputElement).checked)).toBe(false);
  });

  it('applies aria-readonly on options as a group guard', async () => {
    resetBody();
    body(`
      <fieldset><legend>Способ доставки</legend>
        <label><input type="radio" name="delivery" value="a" aria-readonly="true" />A</label>
        <label><input type="radio" name="delivery" value="b" aria-readonly="true" />B</label>
      </fieldset>
    `);
    const report = await fill();
    expect(report.fields[0]?.reason).toBe('disabled');
  });

  it('fills even when page getters for value/checked throw (only the native checked setter is used)', async () => {
    resetBody();
    const root = body(`
      <fieldset><legend>Пол</legend>
        <label><input type="radio" name="gender" value="male" />Мужской</label>
        <label><input type="radio" name="gender" value="female" />Женский</label>
      </fieldset>
    `);
    const inputs = Array.from(root.querySelectorAll('input'));
    for (const input of inputs) {
      Object.defineProperty(input, 'value', {
        configurable: true,
        get() {
          throw new Error('value getter must not be called');
        },
      });
      Object.defineProperty(input, 'checked', {
        configurable: true,
        get() {
          throw new Error('checked getter must not be called');
        },
      });
    }
    const report = await fill('ru-valid', 'throwing-getters');
    expect(report.fields[0]?.status).toBe('filled');
    const persona = getPersona('ru-valid', 'throwing-getters');
    const nativeChecked = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked')?.get;
    const checkedValues = inputs.filter((i) => nativeChecked?.call(i) === true).map((i) => i.getAttribute('value'));
    expect(checkedValues).toEqual([persona.gender === 'male' ? 'male' : 'female']);
  });

  it('writes via native checked setter and fires input + change, without any click', async () => {
    resetBody();
    const root = body(`
      <fieldset><legend>Способ доставки</legend>
        <label><input type="radio" name="delivery" value="a" />A</label>
        <label><input type="radio" name="delivery" value="b" />B</label>
      </fieldset>
    `);
    const events: string[] = [];
    let clicks = 0;
    for (const type of ['input', 'change', 'click']) {
      root.addEventListener(type, (e) => {
        if (type === 'click') clicks++;
        else events.push(`${type}:${(e.target as HTMLInputElement).getAttribute('value')}`);
      });
    }
    const report = await fill();
    expect(report.counts.filled).toBe(1);
    expect(clicks).toBe(0);
    expect(events.filter((e) => e.startsWith('input:'))).toHaveLength(1);
    expect(events.filter((e) => e.startsWith('change:'))).toHaveLength(1);
  });

  it('reports write_unverified when the page cancels input/change', async () => {
    resetBody();
    const root = body(`
      <fieldset><legend>Способ доставки</legend>
        <label><input type="radio" name="delivery" value="a" />A</label>
        <label><input type="radio" name="delivery" value="b" />B</label>
      </fieldset>
    `);
    root.addEventListener('change', (e) => e.preventDefault());
    const report = await fill();
    expect(report.fields[0]?.status).toBe('unknown');
    expect(report.fields[0]?.reason).toBe('write_unverified');
  });

  it('fills a radio group inside an open shadow root', async () => {
    resetBody();
    const root = body('<div id="host"></div>');
    const host = root.querySelector('#host') as HTMLElement;
    const shadow = host.attachShadow({ mode: 'open' });
    const fieldset = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = 'Способ доставки';
    fieldset.appendChild(legend);
    for (const v of ['a', 'b']) {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'delivery';
      input.setAttribute('value', v);
      label.append(input, v);
      fieldset.appendChild(label);
    }
    shadow.appendChild(fieldset);
    const report = await fill();
    expect(report.fields[0]?.label).toBe('Способ доставки');
    expect(report.counts.filled).toBe(1);
    const checked = Array.from(shadow.querySelectorAll('input')).filter((i) => i.checked);
    expect(checked).toHaveLength(1);
  });
});
