import { afterEach, describe, expect, it } from 'vitest';
import { createCatalog } from '../src/core/catalog';
import { fillPage } from '../src/content/engine';
import { createStrategyRegistry } from '../src/content/strategies/index';
import { getPersona, type Persona } from '../src/core/persona';
import type { FillReport } from '../src/shared/result';

const FIXED_NOW = Date.UTC(2026, 5, 15, 12, 0, 0);
const catalog = createCatalog();

function mount(html: string): void {
  document.body.innerHTML = '';
  const root = document.createElement('div');
  root.innerHTML = html;
  document.body.appendChild(root);
}

async function run(opts: { profileId?: string; seed?: string; comboboxMs?: number } = {}): Promise<FillReport> {
  return fillPage({
    doc: document,
    hostname: 'select.test',
    catalog,
    strategies: createStrategyRegistry(),
    profileId: opts.profileId ?? 'en-valid',
    seed: opts.seed ?? 'select-1',
    isDomainConfirmed: () => true,
    now: () => FIXED_NOW,
    timeouts: { totalMs: 3000, comboboxMs: opts.comboboxMs ?? 800 },
    silent: true,
  });
}

function seedWhere(profileId: string, predicate: (persona: Persona) => boolean): string {
  for (let i = 0; i < 300; i++) {
    const seed = `find-${i}`;
    if (predicate(getPersona(profileId, seed, FIXED_NOW))) return seed;
  }
  throw new Error('no matching seed');
}

const sel = (name: string) => document.querySelector(`select[name="${name}"]`) as HTMLSelectElement;
const selectedText = (name: string) => (sel(name).selectedOptions[0]?.textContent ?? '').trim();
const reportFor = (report: FillReport, dataType: string) => report.fields.find((f) => f.dataType === dataType);

afterEach(() => {
  document.body.innerHTML = '';
});

const MONTH_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
  .map((m) => `<option value="${m}">${String(m).padStart(2, '0')}</option>`)
  .join('');
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const NAMED_MONTHS = ['Month', ...MONTH_NAMES].map((m, i) => `<option value="${i}">${m}</option>`).join('');
const DAYS = Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}">${String(i + 1).padStart(2, '0')}</option>`).join('');
const YEAR_OPTIONS = Array.from({ length: 112 }, (_, i) => `<option value="${1920 + i}">${1920 + i}</option>`).join('');
const EXP_YEARS = Array.from({ length: 19 }, (_, i) => `<option value="${2019 + i}">${2019 + i}</option>`).join('');
const CARD_TYPES_EN =
  '<option value="0">(Select Card Type)</option><option value="9">Visa (Preferred)</option><option value="6">Master Card</option><option value="1">American Express</option><option value="4">Discover</option>';

describe('selects: RoboForm-style card, birth and gender fields', () => {
  const FORM = `
    <form>
      <label>Credit Card Type <select name="40cc__type">${CARD_TYPES_EN}</select></label>
      <label>Card Expiration Date <select name="42ccexp_mm">${MONTH_OPTIONS}</select></label>
      <label>Card Expiration Date <select name="43ccexp_yy">${EXP_YEARS}</select></label>
      <label>Date Of Birth <select name="66mm">${NAMED_MONTHS}</select></label>
      <label>Date Of Birth <select name="67dd"><option value="0">Day</option>${DAYS}</select></label>
      <label>Date Of Birth <select name="68yy"><option value="0">Year</option>${YEAR_OPTIONS}</select></label>
      <label>Sex <select name="60pers_sex"><option value="">Select...</option><option value="m">Male</option><option value="f">Female</option></select></label>
    </form>
  `;

  it('EN profile: picks Visa (Preferred) / Master Card, matching month, year, DOB parts and gender', async () => {
    const visaSeed = seedWhere('en-valid', (p) => p.card.brand === 'Visa');
    const mcSeed = seedWhere('en-valid', (p) => p.card.brand === 'MasterCard');
    for (const seed of [visaSeed, mcSeed]) {
      const persona = getPersona('en-valid', seed, FIXED_NOW);
      mount(FORM);
      const report = await run({ profileId: 'en-valid', seed });
      expect(report.counts.unknown).toBe(0);
      expect(report.counts.skipped).toBe(0);
      expect(report.counts.filled).toBe(7);

      expect(selectedText('40cc__type')).toBe(persona.card.brand === 'Visa' ? 'Visa (Preferred)' : 'Master Card');
      expect(sel('40cc__type').selectedIndex).toBe(persona.card.brand === 'Visa' ? 1 : 2);
      expect(selectedText('42ccexp_mm')).toBe(persona.card.expMonthText);
      expect(selectedText('43ccexp_yy')).toBe(persona.card.expYearText);
      expect(selectedText('66mm')).toBe(MONTH_NAMES[persona.birthMonth - 1]);
      expect(selectedText('67dd')).toBe(String(persona.birthDay).padStart(2, '0'));
      expect(selectedText('68yy')).toBe(String(persona.birthYear));
      expect(selectedText('60pers_sex')).toBe(persona.gender === 'male' ? 'Male' : 'Female');
      // Placeholders are never chosen.
      for (const name of ['40cc__type', '66mm', '67dd', '68yy', '60pers_sex']) {
        expect(sel(name).selectedIndex, name).toBeGreaterThan(0);
      }
    }
  });

  it('RU profile keeps coherent values in English-format selects (cross-language semantic matching)', async () => {
    const seed = seedWhere('ru-valid', (p) => p.card.brand === 'MasterCard');
    const persona = getPersona('ru-valid', seed, FIXED_NOW);
    mount(FORM);
    const report = await run({ profileId: 'ru-valid', seed });
    expect(report.counts.filled).toBe(7);
    expect(selectedText('40cc__type')).toBe('Master Card');
    expect(selectedText('42ccexp_mm')).toBe(persona.card.expMonthText);
    expect(selectedText('43ccexp_yy')).toBe(persona.card.expYearText);
    expect(selectedText('66mm')).toBe(MONTH_NAMES[persona.birthMonth - 1]);
    expect(selectedText('67dd')).toBe(String(persona.birthDay).padStart(2, '0'));
    expect(selectedText('68yy')).toBe(String(persona.birthYear));
    expect(selectedText('60pers_sex')).toBe(persona.gender === 'male' ? 'Male' : 'Female');
  });

  it('RU profile with Russian options: brand names, Russian month names, gender and title', async () => {
    const seed = seedWhere('ru-valid', (p) => p.card.brand === 'Visa' && p.gender === 'female');
    const persona = getPersona('ru-valid', seed, FIXED_NOW);
    const ruMonths = ['Месяц', 'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь']
      .map((m, i) => `<option value="${i}">${m}</option>`)
      .join('');
    mount(`
      <form>
        <label>Тип карты <select name="card_type"><option value="">Выберите тип карты</option><option value="visa">Visa</option><option value="mc">MasterCard</option></select></label>
        <label>Месяц рождения <select name="birth_month">${ruMonths}</select></label>
        <label>Пол <select name="gender"><option value="">Выберите пол</option><option value="m">Мужской</option><option value="f">Женский</option></select></label>
        <label>Обращение <select name="title"><option value="">--</option><option value="mr">Г-н</option><option value="ms">Г-жа</option><option value="dr">Д-р</option></select></label>
        <label>Штат <select name="state" autocomplete="address-level1"><option value="">Выберите регион</option><option value="msk">Москва</option><option value="spb">Санкт-Петербург</option></select></label>
      </form>
    `);
    const report = await run({ profileId: 'ru-valid', seed });
    expect(report.counts.filled).toBe(5);
    expect(selectedText('card_type')).toBe('Visa');
    expect(selectedText('birth_month')).toBe(ruMonths.match(/>([^<]+)</g)?.at(persona.birthMonth)?.slice(1, -1));
    expect(selectedText('gender')).toBe('Женский');
    expect(selectedText('title')).toBe('Г-жа');
    // Region select: hair exact match or honest fallback, never the empty placeholder.
    expect(sel('state').selectedIndex).toBeGreaterThan(0);
  });

  it('strict types skip honestly when the profile value is not offered and never pick a placeholder', async () => {
    const seed = seedWhere('en-valid', (p) => p.card.brand === 'Visa' && p.birthMonth !== 1 && p.birthDay > 2 && p.birthYear > 1922);
    const persona = getPersona('en-valid', seed, FIXED_NOW);
    expect(persona.card.brand).toBe('Visa');
    expect(persona.birthMonth).not.toBe(1);
    mount(`
      <form>
        <label>Credit Card Type <select name="40cc__type"><option value="0">(Select Card Type)</option><option value="1">American Express</option><option value="4">Discover</option></select></label>
        <label>Card Expiration Date <select name="42ccexp_yy"><option value="2020">2020</option><option value="2021">2021</option></select></label>
        <label>Date Of Birth <select name="66mm"><option value="0">Month</option><option value="1">Jan</option></select></label>
        <label>Date Of Birth <select name="67dd"><option value="0">Day</option><option value="1">01</option><option value="2">02</option></select></label>
        <label>Sex <select name="gender"><option value="">Select...</option><option value="x">Other</option></select></label>
      </form>
    `);
    const events: string[] = [];
    for (const select of Array.from(document.querySelectorAll('select'))) {
      select.addEventListener('change', () => events.push(select.name));
      select.addEventListener('input', () => events.push(select.name));
    }
    const report = await run({ profileId: 'en-valid', seed });
    for (const field of report.fields) {
      expect(field.status, field.fieldKey).toBe('skipped');
      expect(field.reason, field.fieldKey).toBe('option_not_found');
      expect(field.detail).toBeUndefined();
    }
    expect(report.counts.skipped).toBe(5);
    // Nothing was selected and no events were dispatched for the skipped strict selects.
    expect(events).toEqual([]);
    expect(sel('40cc__type').selectedIndex).toBe(0);
    expect(sel('66mm').selectedIndex).toBe(0);
    expect(sel('67dd').selectedIndex).toBe(0);
    // A select with only placeholders is reported as no_options, not option_not_found.
    mount('<label>Credit Card Type <select name="40cc__type"><option value="0">(Select Card Type)</option><option value="99">Choose a type</option></select></label>');
    const second = await run({ profileId: 'en-valid', seed });
    const field = reportFor(second, 'ccType');
    expect(field?.status).toBe('skipped');
    expect(field?.reason).toBe('no_options');
  });
});

describe('selects: countries, states and cities', () => {
  it('matches a country select by code, Russian name or English name regardless of the profile (EN <-> US)', async () => {
    const seed = seedWhere('en-valid', () => true);
    mount(`
      <form>
        <label>Country <select name="country_code"><option value="">Select country</option><option value="DE">Germany</option><option value="US">United States of America</option><option value="RU">Russia</option></select></label>
        <label>Country <select name="country_ru"><option value="">Выберите страну</option><option value="643">Россия</option><option value="840">США</option></select></label>
        <label>Country <select name="country_names" autocomplete="country-name"><option value="">Choose...</option><option value="de">Germany</option><option value="us">United States</option></select></label>
        <label>Country <select name="country_only_other"><option value="">Select country</option><option value="DE">Germany</option><option value="FR">France</option></select></label>
      </form>
    `);
    const report = await run({ profileId: 'en-valid', seed });
    expect(selectedText('country_code')).toBe('United States of America');
    expect(selectedText('country_ru')).toBe('США');
    expect(selectedText('country_names')).toBe('United States');
    const other = sel('country_only_other');
    expect(other.selectedIndex).toBe(0);
    const field = report.fields.find((f) => f.fieldKey.includes('country-only-other'));
    expect(field?.status).toBe('skipped');
    expect(field?.reason).toBe('option_not_found');
    expect(report.counts.filled).toBe(3);
    expect(report.counts.skipped).toBe(1);
  });

  it('matches Russian country selects for the RU profile', async () => {
    const seed = seedWhere('ru-valid', () => true);
    mount(`
      <form>
        <label>Страна <select name="country"><option value="">Выберите страну</option><option value="BY">Беларусь</option><option value="RU">Россия</option></select></label>
        <label>Country of residence <select name="country_en"><option value="">Select...</option><option value="RU">Russian Federation</option><option value="KZ">Kazakhstan</option></select></label>
      </form>
    `);
    const report = await run({ profileId: 'ru-valid', seed });
    expect(report.counts.filled).toBe(2);
    expect(selectedText('country')).toBe('Россия');
    expect(selectedText('country_en')).toBe('Russian Federation');
  });

  it('EN profile: state is matched by full name or two-letter code', async () => {
    const seed = seedWhere('en-valid', (p) => p.regionCode === 'CA');
    const persona = getPersona('en-valid', seed, FIXED_NOW);
    expect(persona.region).toBe('California');
    const allStates = ['CA', 'NY', 'TX', 'WA'];
    mount(`
      <form>
        <label>State <select name="state_codes" autocomplete="address-level1"><option value="">State</option>${allStates.map((s) => `<option value="${s}">${s}</option>`).join('')}</select></label>
        <label>State <select name="state_names" autocomplete="address-level1" maxlength="2"><option value="">State</option>${allStates.map((s) => `<option value="${s}">${s === 'CA' ? 'California' : s === 'NY' ? 'New York' : s === 'TX' ? 'Texas' : 'Washington'}</option>`).join('')}</select></label>
      </form>
    `);
    const report = await run({ profileId: 'en-valid', seed });
    expect(report.counts.filled).toBe(2);
    expect(selectedText('state_codes')).toBe('CA');
    expect(selectedText('state_names')).toBe('California');
  });

  it('city select keeps the honest first-real-option fallback with a detail note', async () => {
    const seed = seedWhere('en-valid', (p) => p.city !== 'Kazan');
    mount(`
      <form>
        <label>City <select name="city" autocomplete="address-level2"><option value="">Choose city</option><option value="kzn">Kazan</option><option value="omsk">Omsk</option></select></label>
      </form>
    `);
    const report = await run({ profileId: 'en-valid', seed });
    const field = reportFor(report, 'city');
    expect(field?.status).toBe('filled');
    expect(field?.reason).toBe('ok');
    expect(field?.detail).toContain('отсутствует в списке');
    expect(sel('city').selectedIndex).toBe(1);
    expect(sel('city').value).toBe('kzn');
  });
});

describe('combobox: semantic matching and strict no-match', () => {
  interface ComboConfig {
    id: string;
    label: string;
    options: string[];
  }

  function mountCombobox(config: ComboConfig): { clicks: string[]; listbox: HTMLElement; trigger: HTMLElement; counters: { escapes: number } } {
    mount(`
      <form>
        <label id="${config.id}-label">${config.label}</label>
        <div id="${config.id}" role="combobox" tabindex="0" aria-labelledby="${config.id}-label" aria-haspopup="listbox" aria-expanded="false" aria-controls="${config.id}-listbox">Choose</div>
        <ul id="${config.id}-listbox" role="listbox" hidden></ul>
      </form>
    `);
    const trigger = document.getElementById(config.id) as HTMLElement;
    const listbox = document.getElementById(`${config.id}-listbox`) as HTMLElement;
    const clicks: string[] = [];
    const counters = { escapes: 0 };
    let opened = false;
    const close = () => {
      opened = false;
      trigger.setAttribute('aria-expanded', 'false');
      listbox.hidden = true;
    };
    const render = () => {
      listbox.textContent = '';
      for (const text of config.options) {
        const li = document.createElement('li');
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', 'false');
        li.textContent = text;
        li.addEventListener('click', () => {
          clicks.push(text);
          li.setAttribute('aria-selected', 'true');
          const span = trigger.querySelector('span');
          if (span) span.textContent = text;
          close();
        });
        listbox.appendChild(li);
      }
    };
    trigger.innerHTML = '<span>Choose</span>';
    trigger.addEventListener('click', () => {
      opened = !opened;
      trigger.setAttribute('aria-expanded', String(opened));
      if (opened) {
        listbox.hidden = false;
        render();
      } else {
        listbox.hidden = true;
      }
    });
    trigger.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        counters.escapes++;
        close();
      }
    });
    return { clicks, listbox, trigger, counters };
  }

  it('picks the semantic option ("Visa (Preferred)") and skips placeholders', async () => {
    const seed = seedWhere('en-valid', (p) => p.card.brand === 'Visa');
    const { clicks, trigger } = mountCombobox({
      id: 'cc-type',
      label: 'Credit Card Type',
      options: ['(Select Card Type)', 'Visa (Preferred)', 'Master Card', 'American Express', 'Discover'],
    });
    const report = await run({ profileId: 'en-valid', seed });
    expect(clicks).toEqual(['Visa (Preferred)']);
    expect(trigger.textContent).toBe('Visa (Preferred)');
    expect(reportFor(report, 'ccType')?.status).toBe('filled');
  });

  it('matches a country combobox by synonym ("United States" for the US persona)', async () => {
    const seed = seedWhere('en-valid', () => true);
    const { clicks } = mountCombobox({
      id: 'country',
      label: 'Country',
      options: ['Select country', 'Germany', 'United States', 'Russia'],
    });
    const report = await run({ profileId: 'en-valid', seed });
    expect(clicks).toEqual(['United States']);
    expect(reportFor(report, 'country')?.status).toBe('filled');
  });

  it('strict combobox with no matching option is skipped, closed with Escape and nothing is clicked', async () => {
    const seed = seedWhere('en-valid', (p) => p.card.brand === 'Visa');
    const { clicks, listbox, trigger, counters } = mountCombobox({
      id: 'cc-type',
      label: 'Credit Card Type',
      options: ['American Express', 'Discover', 'Diners Club'],
    });
    const report = await run({ profileId: 'en-valid', seed });
    const field = reportFor(report, 'ccType');
    expect(field?.status).toBe('skipped');
    expect(field?.reason).toBe('option_not_found');
    expect(clicks).toEqual([]);
    expect(counters.escapes).toBe(1);
    expect(listbox.hidden).toBe(true);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.textContent).toBe('Choose');
  });

  it('combobox with only placeholder options is reported as no_options, not clicked', async () => {
    const seed = seedWhere('ru-valid', () => true);
    const { clicks, listbox, counters } = mountCombobox({
      id: 'cc-type',
      label: 'Тип карты',
      options: ['Выберите тип карты', '(Select Card Type)', '--'],
    });
    const report = await run({ profileId: 'ru-valid', seed });
    const field = reportFor(report, 'ccType');
    expect(field?.status).toBe('skipped');
    expect(field?.reason).toBe('no_options');
    expect(clicks).toEqual([]);
    expect(counters.escapes).toBe(1);
    expect(listbox.hidden).toBe(true);
  });
});
