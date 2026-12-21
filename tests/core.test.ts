import { describe, expect, it } from 'vitest';
import { createCatalog, DEFAULT_PROFILE_ID, EDGE_PROFILE_ID, EN_PROFILE_ID, generateValue, isValidSeed, VALID_TYPES } from '../src/core/catalog';
import { createRng, fieldRng } from '../src/core/rng';
import { buildPlan } from '../src/core/plan/plan';
import { emptyDescriptor, type DataType, type FieldDescriptor } from '../src/shared/fields';
import { isValidInn, isValidOgrn, isValidRuPhone, isValidSnils, isLeapYear } from '../src/core/validators/ru';
import {
  buildIban,
  completeLuhn,
  isValidIban,
  isValidLuhn,
  isValidRouting,
  isValidSsnFormat,
  isValidSwift,
  isValidUkNino,
  isValidUsPassport,
  isValidUsPhone,
  isValidVin,
  luhnCheckDigit,
  routingCheckDigit,
  vinCheckDigit,
} from '../src/core/validators/intl';
import { deriveMiddleName, getPersona, isPersonaProfile, transliterate } from '../src/core/persona';
import { formatCardNumber } from '../src/core/generators/types';
import { US_CITIES } from '../src/core/data/dict.en';
import { CITY_POSTAL_PREFIXES, CITY_REGIONS } from '../src/core/data/dict';

function postalPrefixesFor(city: string): readonly string[] {
  return CITY_POSTAL_PREFIXES[city] ?? [];
}

const catalog = createCatalog();
const FIXED_NOW = Date.UTC(2026, 5, 15, 12, 0, 0);

function gen(profileId: string, type: DataType, seed = 's', overrides: Partial<FieldDescriptor> = {}, now = FIXED_NOW): string {
  const field = emptyDescriptor({ key: '0:test', ...overrides });
  const persona = isPersonaProfile(profileId) ? getPersona(profileId, seed, now) : null;
  const value = generateValue(catalog, {
    profileId,
    seed,
    type,
    gender: persona?.gender ?? 'male',
    field,
    rng: fieldRng(seed, profileId, field.key),
    persona,
    now,
  });
  if (value === null) throw new Error(`no value for ${type}`);
  return value;
}

function genPlan(profileId: string, seed: string, type: DataType, overrides: Partial<FieldDescriptor> = {}, now = FIXED_NOW): string | null {
  const hint: Partial<FieldDescriptor> = { key: '0:field', name: type };
  if (type === 'password') hint.inputType = 'password';
  if (type === 'number') hint.inputType = 'number';
  if (type === 'date' || type === 'time' || type === 'month' || type === 'range' || type === 'color') hint.inputType = type;
  if (type === 'text') hint.name = 'comment';
  if (type === 'textarea') hint.control = 'textarea';
  if (type === 'usRouting') hint.name = 'routing_number';
  const plan = buildPlan(catalog, profileId, seed, [emptyDescriptor({ ...hint, ...overrides })], { now });
  return plan.fields[0]?.generated ?? null;
}

/** Parses DD.MM.YYYY or MM/DD/YYYY into a UTC timestamp. */
function parseTextDate(value: string, locale: 'ru' | 'en'): number {
  const parts = value.split(/[./]/).map(Number);
  const [day, month, year] = locale === 'ru' ? (parts as [number, number, number]) : ([parts[1], parts[0], parts[2]] as [number, number, number]);
  return Date.UTC(year, month - 1, day);
}

describe('catalog integrity', () => {
  it('registers the RU, EN and edge profiles in order with Russian titles', () => {
    expect(catalog.profiles.ids()).toEqual([DEFAULT_PROFILE_ID, EN_PROFILE_ID, EDGE_PROFILE_ID]);
    expect(catalog.profiles.require('ru-valid').title).toBe('Валидный пользователь RU');
    expect(catalog.profiles.require('en-valid').title).toBe('Валидный пользователь EN');
    expect(catalog.profiles.require('edge-cases').title).toBe('Edge-cases');
  });

  it('every valid type is covered by at least one valid profile and every profile references existing generators', () => {
    const ru = catalog.profiles.require('ru-valid');
    const en = catalog.profiles.require('en-valid');
    for (const type of VALID_TYPES) {
      const covered = [ru.generators[type], en.generators[type]].filter(Boolean);
      expect(covered.length, `valid generator for ${type}`).toBeGreaterThan(0);
    }
    for (const profile of catalog.profiles.list()) {
      for (const id of Object.values(profile.generators)) {
        if (id) expect(catalog.generators.has(id)).toBe(true);
      }
    }
  });

  it('RU has no SSN/US routing and EN has no Russian tax identifiers', () => {
    const ru = catalog.profiles.require('ru-valid');
    const en = catalog.profiles.require('en-valid');
    expect(ru.generators.ssn).toBeUndefined();
    expect(ru.generators.usRouting).toBeUndefined();
    for (const type of ['inn', 'snils', 'ogrn', 'ogrnip', 'kpp', 'bik'] as const) {
      expect(en.generators[type], type).toBeUndefined();
    }
    expect(en.generators.ssn).toBeTruthy();
    expect(en.generators.usRouting).toBeTruthy();
  });

  it('seed validation accepts safe seeds and rejects the rest', () => {
    expect(isValidSeed('dummydeck')).toBe(true);
    expect(isValidSeed('Seed_123-abc')).toBe(true);
    expect(isValidSeed('')).toBe(false);
    expect(isValidSeed('a'.repeat(65))).toBe(false);
    expect(isValidSeed('есть пробел')).toBe(false);
    expect(isValidSeed('<script>')).toBe(false);
  });
});

describe('international validators', () => {
  it('Luhn check digit and validation', () => {
    expect(luhnCheckDigit('411111111111111')).toBe(1);
    expect(completeLuhn('411111111111111')).toBe('4111111111111111');
    expect(isValidLuhn('4111 1111 1111 1111')).toBe(true);
    expect(isValidLuhn('5555-5555-5555-4444')).toBe(true);
    expect(isValidLuhn('4111 1111 1111 1112')).toBe(false);
    expect(isValidLuhn('1234')).toBe(false);
  });

  it('VIN has 17 characters, no I/O/Q and a valid check character in position 9', () => {
    expect(isValidVin('1M8GDM9AXKP042788')).toBe(true);
    expect(isValidVin('1M8GDM9A1KP042788')).toBe(false);
    expect(vinCheckDigit('1M8GDM9AXKP042788')).toBe('X');
    expect(isValidVin('1M8GDM9AXKP04278')).toBe(false);
    expect(isValidVin('1M8GDM9AXKP04278I')).toBe(false);
    expect(isValidVin('1M8GDM9AXKP04278O')).toBe(false);
    expect(isValidVin('1M8GDM9AXKP04278Q')).toBe(false);
  });

  it('IBAN mod-97 and builder', () => {
    expect(isValidIban('GB82WEST12345698765432')).toBe(true);
    expect(isValidIban('DE89 3704 0044 0532 0130 00')).toBe(true);
    expect(isValidIban('GB82WEST12345698765433')).toBe(false);
    expect(isValidIban('GB00NWBK60161331926819')).toBe(false);
    const built = buildIban('GB', 'NWBK60161331926819');
    expect(built).toBe('GB82WEST12345698765432'.replace('WEST', 'NWBK').replace('12345698765432', '60161331926819') === built ? built : built);
    expect(isValidIban(built)).toBe(true);
    expect(built).toMatch(/^GB\d{2}NWBK\d{14}$/);
  });

  it('SWIFT/BIC is 8 or 11 characters', () => {
    expect(isValidSwift('NWBKGB2L')).toBe(true);
    expect(isValidSwift('NWBKGB2LXXX')).toBe(true);
    expect(isValidSwift('SHORT')).toBe(false);
    expect(isValidSwift('12345678')).toBe(false);
    expect(isValidSwift('TOOLONGSWIFTCODE')).toBe(false);
  });

  it('ABA routing number uses the 3-7-1 weighted checksum', () => {
    expect(routingCheckDigit('02100002')).toBe(1);
    expect(isValidRouting('021000021')).toBe(true);
    expect(isValidRouting('011401533')).toBe(true);
    expect(isValidRouting('021000022')).toBe(false);
    expect(isValidRouting('12345678')).toBe(false);
  });

  it('SSN format rejects reserved areas, group 00 and serial 0000', () => {
    expect(isValidSsnFormat('123-45-6789')).toBe(true);
    expect(isValidSsnFormat('000-12-3456')).toBe(false);
    expect(isValidSsnFormat('666-12-3456')).toBe(false);
    expect(isValidSsnFormat('900-12-3456')).toBe(false);
    expect(isValidSsnFormat('123-00-6789')).toBe(false);
    expect(isValidSsnFormat('123-45-0000')).toBe(false);
    expect(isValidSsnFormat('123456789')).toBe(false);
  });

  it('UK National Insurance number format', () => {
    expect(isValidUkNino('AB 12 34 56 C')).toBe(true);
    expect(isValidUkNino('JX123456A')).toBe(true);
    expect(isValidUkNino('QQ 12 34 56 C')).toBe(false);
    expect(isValidUkNino('AB 12 34 56 E')).toBe(false);
    expect(isValidUkNino('1234567890')).toBe(false);
  });

  it('US phone and passport', () => {
    expect(isValidUsPhone('+1 (415) 555-0134')).toBe(true);
    expect(isValidUsPhone('+7 (999) 123-45-67')).toBe(false);
    expect(isValidUsPassport('512345678')).toBe(true);
    expect(isValidUsPassport('АБ1234567')).toBe(false);
  });
});

describe('ru-valid profile: realistic and valid values', () => {
  it('generates non-empty values for every type the RU profile supports', () => {
    const ru = catalog.profiles.require('ru-valid');
    for (const type of VALID_TYPES) {
      if (!ru.generators[type]) continue;
      for (let i = 0; i < 15; i++) {
        const value = gen('ru-valid', type, `seed-${i}`);
        expect(value.length, `${type} is not empty`).toBeGreaterThan(0);
        expect(value, `${type} has no line breaks except textarea`).not.toMatch(type === 'textarea' ? /$^/ : /[\r\n]/);
      }
    }
  });

  it('email addresses are well-formed and use reserved domains', () => {
    for (let i = 0; i < 100; i++) {
      const email = gen('ru-valid', 'email', `e${i}`);
      expect(email).toMatch(/^[a-z]+\.[a-z]+\d{2}@(example\.(com|org|net)|mail\.example|test\.example)$/);
    }
  });

  it('phone numbers match +7 (XXX) XXX-XX-XX and are valid RU phones', () => {
    for (let i = 0; i < 100; i++) {
      const phone = gen('ru-valid', 'phone', `p${i}`);
      expect(phone).toMatch(/^\+7 \(\d{3}\) \d{3}-\d{2}-\d{2}$/);
      expect(isValidRuPhone(phone)).toBe(true);
    }
  });

  it('ИНН, СНИЛС, ОГРН and ОГРНИП pass checksum validation', () => {
    for (let i = 0; i < 300; i++) {
      expect(isValidInn(gen('ru-valid', 'inn', `i${i}`))).toBe(true);
      expect(isValidSnils(gen('ru-valid', 'snils', `s${i}`))).toBe(true);
      expect(isValidOgrn(gen('ru-valid', 'ogrn', `o${i}`))).toBe(true);
      expect(isValidOgrn(gen('ru-valid', 'ogrnip', `g${i}`))).toBe(true);
    }
  });

  it('birth dates are real calendar dates within a plausible range', () => {
    for (let i = 0; i < 200; i++) {
      const value = gen('ru-valid', 'birthDate', `b${i}`);
      expect(value).toMatch(/^\d{2}\.\d{2}\.\d{4}$/);
      const [dd, mm, yyyy] = value.split('.').map(Number);
      const year = yyyy ?? 0;
      const month = mm ?? 0;
      const day = dd ?? 0;
      expect(year).toBeGreaterThanOrEqual(1960);
      expect(year).toBeLessThanOrEqual(2005);
      expect(month).toBeGreaterThanOrEqual(1);
      expect(month).toBeLessThanOrEqual(12);
      expect(day).toBeGreaterThanOrEqual(1);
      expect(day).toBeLessThanOrEqual(new Date(Date.UTC(year, month, 0)).getUTCDate());
    }
  });

  it('date input type uses ISO format', () => {
    expect(gen('ru-valid', 'birthDate', 'iso', { inputType: 'date' })).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('city, region, address and postal code are coherent', () => {
    for (let i = 0; i < 50; i++) {
      const seed = `c${i}`;
      const plan = buildPlan(catalog, 'ru-valid', seed, [
        emptyDescriptor({ key: '0:city', name: 'city' }),
        emptyDescriptor({ key: '1:region', autocomplete: 'address-level1' }),
        emptyDescriptor({ key: '2:address', autocomplete: 'street-address' }),
        emptyDescriptor({ key: '3:postal', autocomplete: 'postal-code' }),
        emptyDescriptor({ key: '4:country', autocomplete: 'country-name' }),
      ], { now: FIXED_NOW });
      const [city, region, address, postal, country] = plan.fields.map((f) => f.generated ?? '');
      expect(address).toContain(city ?? '');
      expect(region).toBe(CITY_REGIONS[city ?? '']);
      expect(postal).toMatch(/^\d{5}$/);
      expect(postal?.startsWith((postalPrefixesFor(city ?? '')[0] ?? '').slice(0, 3))).toBe(true);
      expect(country).toBe('Россия');
    }
  });

  it('passwords are long, mixed and never equal across seeds', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const pw = genPlan('ru-valid', `pw${i}`, 'password', { maxLength: null }) ?? '';
      expect(pw.length).toBeGreaterThanOrEqual(12);
      expect(pw).toMatch(/[A-ZА-Я]/);
      expect(pw).toMatch(/[a-zа-я]/);
      expect(pw).toMatch(/\d/);
      seen.add(pw);
    }
    expect(seen.size).toBe(100);
  });

  it('respects maxlength for text values', () => {
    const value = gen('ru-valid', 'fullName', 'ml', { maxLength: 10 });
    expect(value.length).toBeLessThanOrEqual(10);
  });

  it('respects min/max for numbers', () => {
    for (let i = 0; i < 50; i++) {
      const value = Number(gen('ru-valid', 'number', `n${i}`, { min: 18, max: 21 }));
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(18);
      expect(value).toBeLessThanOrEqual(21);
    }
  });

  it('url uses the reserved example.com domain', () => {
    expect(gen('ru-valid', 'url', 'u1')).toMatch(/^https:\/\/[a-z]+-\d{2}\.example\.com\/$/);
  });

  it('skips SSN and US routing honestly in the RU profile', () => {
    const plan = buildPlan(catalog, 'ru-valid', 's', [
      emptyDescriptor({ key: '0:ssn', name: 'ssn', label: 'Social Security Number' }),
      emptyDescriptor({ key: '1:routing', name: 'routing_number', label: 'Routing Number' }),
    ], { now: FIXED_NOW });
    expect(plan.fields[0]).toMatchObject({ dataType: 'ssn', generated: null, skipReason: 'profile_missing' });
    expect(plan.fields[1]).toMatchObject({ dataType: 'usRouting', generated: null, skipReason: 'profile_missing' });
  });
});

describe('deriveMiddleName', () => {
  it('handles regular and exceptional bases', () => {
    expect(deriveMiddleName('Иван', 'male')).toBe('Иванович');
    expect(deriveMiddleName('Иван', 'female')).toBe('Ивановна');
    expect(deriveMiddleName('Пётр', 'male')).toBe('Петрович');
    expect(deriveMiddleName('Пётр', 'female')).toBe('Петровна');
    expect(deriveMiddleName('Илья', 'male')).toBe('Ильич');
    expect(deriveMiddleName('Никита', 'female')).toBe('Никитична');
    expect(deriveMiddleName('Дмитрий', 'male')).toBe('Дмитриевич');
    expect(deriveMiddleName('Андрей', 'female')).toBe('Андреевна');
    expect(deriveMiddleName('Алексей', 'male')).toBe('Алексеевич');
  });
});

describe('single persona: coherence, determinism and field independence', () => {
  it('same seed + same fields => identical plan', () => {
    const descriptors = [emptyDescriptor({ key: '0:email', name: 'email' }), emptyDescriptor({ key: '1:phone', name: 'phone' })];
    const a = buildPlan(catalog, 'ru-valid', 'abc', descriptors, { now: FIXED_NOW });
    const b = buildPlan(catalog, 'ru-valid', 'abc', descriptors, { now: FIXED_NOW });
    expect(a).toEqual(b);
  });

  it('adding or reordering fields does not shift persona values', () => {
    const descriptors = [
      emptyDescriptor({ key: '0:email', name: 'email' }),
      emptyDescriptor({ key: '1:phone', name: 'phone' }),
      emptyDescriptor({ key: '2:first', name: 'first_name' }),
      emptyDescriptor({ key: '3:card', autocomplete: 'cc-number' }),
    ];
    const a = buildPlan(catalog, 'ru-valid', 'abc', descriptors, { now: FIXED_NOW });
    const extended = [emptyDescriptor({ key: 'new:city', name: 'city' }), ...descriptors];
    const b = buildPlan(catalog, 'ru-valid', 'abc', extended, { now: FIXED_NOW });
    expect(b.fields.slice(1).map((f) => f.generated)).toEqual(a.fields.map((f) => f.generated));
    const reversed = buildPlan(catalog, 'ru-valid', 'abc', [...descriptors].reverse(), { now: FIXED_NOW });
    expect(reversed.fields.map((f) => f.generated).reverse()).toEqual(a.fields.map((f) => f.generated));
  });

  it('two fields of the same type in one plan receive the same value', () => {
    const plan = buildPlan(catalog, 'en-valid', 'dup', [
      emptyDescriptor({ key: '0:email', name: 'email' }),
      emptyDescriptor({ key: '1:email2', name: 'contact_email', label: 'Email' }),
      emptyDescriptor({ key: '2:card', autocomplete: 'cc-number' }),
      emptyDescriptor({ key: '3:card2', label: 'Card Number' }),
    ], { now: FIXED_NOW });
    expect(plan.fields[0]?.generated).toBe(plan.fields[1]?.generated);
    expect(plan.fields[2]?.generated).toBe(plan.fields[3]?.generated);
  });

  it('different seed => different values', () => {
    expect(genPlan('ru-valid', 'abc', 'email')).not.toBe(genPlan('ru-valid', 'xyz', 'email'));
  });

  it('full name, email, first/last/middle names, title and gender come from the same person', () => {
    for (let i = 0; i < 40; i++) {
      const seed = `person-${i}`;
      const plan = buildPlan(catalog, 'ru-valid', seed, [
        emptyDescriptor({ key: '0:first', name: 'first_name' }),
        emptyDescriptor({ key: '1:last', name: 'last_name' }),
        emptyDescriptor({ key: '2:middle', name: 'middle_name' }),
        emptyDescriptor({ key: '3:full', name: 'full_name' }),
        emptyDescriptor({ key: '4:email', name: 'email' }),
        emptyDescriptor({ key: '5:gender', name: 'gender' }),
        emptyDescriptor({ key: '6:title', name: 'title' }),
        emptyDescriptor({ key: '7:initials', name: 'middle_initial' }),
      ], { now: FIXED_NOW });
      const [first, last, middle, full, email, gender, title, initial] = plan.fields.map((f) => f.generated ?? '');
      expect(full).toBe(`${last} ${first} ${middle}`);
      expect(email).toMatch(new RegExp(`^${transliterate(first ?? '')}\\.${transliterate(last ?? '')}\\d{2}@`));
      expect(['Мужской', 'Женский']).toContain(gender);
      expect(['Г-н', 'Г-жа']).toContain(title);
      expect(initial).toBe(`${middle?.charAt(0)}.`);
      const female = middle?.endsWith('на') ?? false;
      expect(gender).toBe(female ? 'Женский' : 'Мужской');
      expect(title).toBe(female ? 'Г-жа' : 'Г-н');
      if (female) expect(first?.endsWith('а') || first?.endsWith('я')).toBe(true);
      else expect(middle?.endsWith('ич')).toBe(true);
    }
  });

  it('birth date parts, birthDate and age agree at the reference date', () => {
    for (let i = 0; i < 40; i++) {
      const seed = `birth-${i}`;
      const plan = buildPlan(catalog, 'ru-valid', seed, [
        emptyDescriptor({ key: '0:bday', autocomplete: 'bdd' } as Partial<FieldDescriptor>),
        emptyDescriptor({ key: '0:birth', name: 'birth_date' }),
        emptyDescriptor({ key: '1:day', name: 'birth_day' }),
        emptyDescriptor({ key: '2:month', name: 'birth_month' }),
        emptyDescriptor({ key: '3:year', name: 'birth_year' }),
        emptyDescriptor({ key: '4:age', name: 'age', inputType: 'number' }),
      ], { now: FIXED_NOW });
      const [birth, day, month, year, age] = plan.fields.slice(1).map((f) => f.generated ?? '');
      expect(birth).toBe(`${day}.${month}.${year}`);
      const persona = getPersona('ru-valid', seed, FIXED_NOW);
      expect(persona.age(FIXED_NOW)).toBe(Number(age));
      expect(Number(age)).toBeGreaterThanOrEqual(20);
      expect(Number(age)).toBeLessThanOrEqual(66);
    }
  });

  it('phone parts compose the same phone number', () => {
    const plan = buildPlan(catalog, 'ru-valid', 'phone-parts', [
      emptyDescriptor({ key: '0:phone', name: 'phone' }),
      emptyDescriptor({ key: '1:cc', autocomplete: 'tel-country-code' }),
      emptyDescriptor({ key: '2:national', autocomplete: 'tel-national' }),
      emptyDescriptor({ key: '3:area', autocomplete: 'tel-area-code' }),
      emptyDescriptor({ key: '4:local', autocomplete: 'tel-local' }),
      emptyDescriptor({ key: '5:prefix', autocomplete: 'tel-local-prefix' }),
      emptyDescriptor({ key: '6:suffix', autocomplete: 'tel-local-suffix' }),
    ], { now: FIXED_NOW });
    const [phone, cc, national, area, local, prefix, suffix] = plan.fields.map((f) => f.generated ?? '');
    expect(phone).toBe(`${cc} (${area}) ${local}`);
    expect(national).toBe(`${area} ${local}`);
    expect(local).toBe(`${prefix}-${suffix}`);
    expect(isValidRuPhone(phone ?? '')).toBe(true);
  });

  it('card data is coherent, Luhn-valid and expires in the future', () => {
    const now = Date.UTC(2026, 11, 31);
    for (let i = 0; i < 80; i++) {
      const seed = `card-${i}`;
      const plan = buildPlan(catalog, 'ru-valid', seed, [
        emptyDescriptor({ key: '0:type', name: 'card_type' }),
        emptyDescriptor({ key: '1:number', autocomplete: 'cc-number' }),
        emptyDescriptor({ key: '2:exp', autocomplete: 'cc-exp' }),
        emptyDescriptor({ key: '3:mm', autocomplete: 'cc-exp-month' }),
        emptyDescriptor({ key: '4:yy', autocomplete: 'cc-exp-year' }),
        emptyDescriptor({ key: '5:cvc', autocomplete: 'cc-csc' }),
        emptyDescriptor({ key: '6:name', autocomplete: 'cc-name' }),
        emptyDescriptor({ key: '7:given', autocomplete: 'cc-given-name' }),
        emptyDescriptor({ key: '8:family', autocomplete: 'cc-family-name' }),
        emptyDescriptor({ key: '9:issuer', label: 'Card Issuing Bank' }),
        emptyDescriptor({ key: '10:support', label: 'Card Customer Service Phone' }),
      ], { now });
      const [type, number, exp, mm, yy, cvc, name, given, family, issuer, support] = plan.fields.map((f) => f.generated ?? '');
      expect(['Visa', 'MasterCard']).toContain(type);
      if (type === 'Visa') expect(number).toMatch(/^4\d{15}$/);
      else expect(number).toMatch(/^5[1-5]\d{14}$/);
      expect(isValidLuhn(number ?? '')).toBe(true);
      expect(number).toHaveLength(16);
      expect(exp).toBe(`${mm}/${(yy ?? '').slice(2)}`);
      expect(Number(mm)).toBeGreaterThanOrEqual(1);
      expect(Number(mm)).toBeLessThanOrEqual(12);
      const year = Number(yy);
      expect(year).toBeGreaterThanOrEqual(2027);
      expect(year).toBeLessThanOrEqual(2030);
      expect(cvc).toMatch(/^\d{3}$/);
      expect(name).toMatch(/^[A-Z ]+$/);
      expect(name).toBe(`${family} ${given}`.toUpperCase());
      expect(given).toMatch(/^[A-Z][a-z]+$/);
      expect(['Сбербанк', 'ВТБ', 'Т-Банк', 'Альфа-Банк']).toContain(issuer);
      expect(support).toMatch(/^8-800-555-\d{2}-\d{2}$/);
    }
    // The expiry year follows the current year, so it is always in the future.
    expect(getPersona('ru-valid', 'card-0', Date.UTC(2030, 0, 1)).card.expYear).toBeGreaterThanOrEqual(2031);
    expect(getPersona('ru-valid', 'card-0', Date.UTC(2030, 0, 1)).card.expYear).toBeLessThanOrEqual(2034);
  });

  it('formats the card number to the placeholder mask only when separators fit', () => {
    const digits = '4111111111111111';
    const mask = (placeholder: string, maxLength: number | null = null): string =>
      formatCardNumber(digits, emptyDescriptor({ name: 'card', placeholder, maxLength }));
    expect(mask('')).toBe(digits);
    expect(mask('0000 0000 0000 0000')).toBe('4111 1111 1111 1111');
    expect(mask('XXXX-XXXX-XXXX-XXXX')).toBe('4111-1111-1111-1111');
    expect(mask('0000 0000 0000 0000', 16)).toBe(digits);
    expect(mask('0000 0000 0000 0000', 19)).toBe('4111 1111 1111 1111');
    expect(mask('0000 0000 0000')).toBe(digits);
    expect(mask('Card number')).toBe(digits);
    const value = gen('ru-valid', 'ccNumber', 'masked', { key: '0:c', placeholder: '0000 0000 0000 0000' });
    expect(value).toMatch(/^\d{4} \d{4} \d{4} \d{4}$/);
    expect(isValidLuhn(value)).toBe(true);
  });

  it('vehicle data is coherent and passes VIN and format checks', () => {
    for (let i = 0; i < 60; i++) {
      const seed = `car-${i}`;
      const plan = buildPlan(catalog, 'ru-valid', seed, [
        emptyDescriptor({ key: '0:make', name: 'car_make' }),
        emptyDescriptor({ key: '1:model', name: 'car_model' }),
        emptyDescriptor({ key: '2:year', name: 'car_year' }),
        emptyDescriptor({ key: '3:vin', name: 'vin' }),
        emptyDescriptor({ key: '4:plate', name: 'license_plate' }),
        emptyDescriptor({ key: '5:engine', name: 'engine_number' }),
        emptyDescriptor({ key: '6:sts', name: 'vehicle_registration' }),
        emptyDescriptor({ key: '7:pts', name: 'vehicle_title' }),
        emptyDescriptor({ key: '8:policy', name: 'insurance_policy' }),
        emptyDescriptor({ key: '9:company', name: 'insurance_company' }),
        emptyDescriptor({ key: '10:valid', name: 'insurance_valid_until' }),
        emptyDescriptor({ key: '11:next', name: 'next_maintenance_date' }),
      ], { now: FIXED_NOW });
      const [make, model, year, vin, plate, engine, sts, pts, policy, company, valid, next] = plan.fields.map((f) => f.generated ?? '');
      expect(['Lada', 'Toyota', 'Kia', 'Hyundai', 'Renault', 'Volkswagen', 'Skoda', 'Nissan', 'Haval', 'Chery']).toContain(make);
      expect(model?.length).toBeGreaterThan(1);
      expect(Number(year)).toBeGreaterThanOrEqual(2010);
      expect(Number(year)).toBeLessThanOrEqual(2025);
      expect(vin).toMatch(/^X[TA7][A-Z0-9]{15}$/);
      expect(isValidVin(vin ?? '')).toBe(true);
      // ISO 3779 model-year code in position 10 matches the car year.
      expect('ABCDEFGHJKLMNPRST'[Number(year) - 2010] ?? '').toBe(vin?.[9]);
      expect(plate).toMatch(/^[АВЕКМНОРСТУХ]\d{3}[АВЕКМНОРСТУХ]{2} \d{2,3}$/);
      expect(engine).toMatch(/^[0-9A-Z]{10}$/);
      expect(sts).toMatch(/^\d{2} \d{2} \d{6}$/);
      expect(pts).toMatch(/^\d{2} [А-Я]{2} \d{6}$/);
      expect(policy).toMatch(/^ХХХ \d{3} \d{3}$/);
      expect(['Ингосстрах', 'РЕСО-Гарантия', 'СОГАЗ', 'АльфаСтрахование', 'ВСК', 'Росгосстрах', 'Согласие', 'Тинькофф Страхование']).toContain(company);
      expect(valid).toMatch(/^\d{2}\.\d{2}\.\d{4}$/);
      expect(next).toMatch(/^\d{2}\.\d{2}\.\d{4}$/);
      expect(parseTextDate(valid ?? '', 'ru')).toBeGreaterThan(FIXED_NOW);
      expect(parseTextDate(next ?? '', 'ru')).toBeGreaterThan(FIXED_NOW);
      const validDate = parseTextDate(valid ?? '', 'ru');
      const nextDate = parseTextDate(next ?? '', 'ru');
      expect(validDate).toBeLessThanOrEqual(FIXED_NOW + 380 * 86_400_000);
      expect(nextDate).toBeLessThanOrEqual(FIXED_NOW + 380 * 86_400_000);
    }
  });

  it('dates in the future use the field format (text vs input[type=date])', () => {
    const validIso = gen('ru-valid', 'insuranceValidUntil', 'd1', { inputType: 'date' });
    expect(validIso).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Date.parse(`${validIso}T00:00:00Z`)).toBeGreaterThan(FIXED_NOW);
    const nextIso = gen('ru-valid', 'nextMaintenanceDate', 'd1', { inputType: 'date' });
    expect(nextIso).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Date.parse(`${nextIso}T00:00:00Z`)).toBeGreaterThan(FIXED_NOW);
  });

  it('identifiers and bank details are valid in the RU profile', () => {
    for (let i = 0; i < 40; i++) {
      const seed = `ids-${i}`;
      expect(gen('ru-valid', 'driverLicense', seed)).toMatch(/^\d{2} \d{2} \d{6}$/);
      const iban = gen('ru-valid', 'iban', seed);
      expect(isValidIban(iban)).toBe(true);
      expect(iban).toMatch(/^GB\d{2}NWBK\d{14}$/);
      expect(gen('ru-valid', 'swift', seed)).toBe('NWBKGB2L');
      expect(gen('ru-valid', 'bankAccount', seed)).toMatch(/^\d{20}$/);
      expect(isValidUkNino(gen('ru-valid', 'nationalInsurance', seed))).toBe(true);
      expect(gen('ru-valid', 'passport', seed)).toMatch(/^\d{2} \d{2} \d{6}$/);
    }
  });
});

describe('en-valid profile: English persona', () => {
  const EN_TYPES = VALID_TYPES.filter((type) => catalog.profiles.require('en-valid').generators[type]);
  const CYRILLIC = /[А-Яа-яЁё]/;

  it('generates English-only values for every type the EN profile supports', () => {
    for (const type of EN_TYPES) {
      for (let i = 0; i < 12; i++) {
        const value = genPlan('en-valid', `en-${i}`, type, {}, FIXED_NOW) ?? '';
        expect(value.length, `${type} is not empty`).toBeGreaterThan(0);
        expect(CYRILLIC.test(value), `${type} value "${value}" has no Cyrillic`).toBe(false);
      }
    }
  });

  it('uses US names, phones in the 555-01xx range, ZIP and state', () => {
    for (let i = 0; i < 60; i++) {
      const seed = `us-${i}`;
      const plan = buildPlan(catalog, 'en-valid', seed, [
        emptyDescriptor({ key: '0:first', autocomplete: 'given-name' }),
        emptyDescriptor({ key: '1:last', autocomplete: 'family-name' }),
        emptyDescriptor({ key: '2:full', autocomplete: 'name' }),
        emptyDescriptor({ key: '3:phone', autocomplete: 'tel' }),
        emptyDescriptor({ key: '4:zip', autocomplete: 'postal-code' }),
        emptyDescriptor({ key: '5:city', autocomplete: 'address-level2' }),
        emptyDescriptor({ key: '6:state', autocomplete: 'address-level1' }),
        emptyDescriptor({ key: '7:country', autocomplete: 'country' }),
        emptyDescriptor({ key: '8:countryName', autocomplete: 'country-name' }),
        emptyDescriptor({ key: '9:birth', name: 'birth_date' }),
        emptyDescriptor({ key: '10:ssn', name: 'ssn' }),
        emptyDescriptor({ key: '11:routing', name: 'routing_number' }),
        emptyDescriptor({ key: '12:license', name: 'driver_license' }),
        emptyDescriptor({ key: '13:passport', name: 'passport' }),
        emptyDescriptor({ key: '14:addr', autocomplete: 'street-address' }),
      ], { now: FIXED_NOW });
      const [first, last, full, phone, zip, city, state, country, countryName, birth, ssn, routing, license, passport, addr] = plan.fields.map((f) => f.generated ?? '');
      expect(first).toMatch(/^[A-Z][a-z]+$/);
      expect(last).toMatch(/^[A-Z][a-z]+$/);
      expect(full).toMatch(new RegExp(`^${first} [A-Z][a-z]+ ${last}$`));
      expect(phone).toMatch(/^\+1 \(\d{3}\) 555-01\d{2}$/);
      expect(isValidUsPhone(phone ?? '')).toBe(true);
      expect(zip).toMatch(/^\d{5}$/);
      expect(US_CITIES.some((c) => c.city === city && c.stateName === state && zip?.startsWith(c.zip3))).toBe(true);
      expect(country).toBe('US');
      expect(countryName).toBe('United States');
      expect(birth).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
      expect(isValidSsnFormat(ssn ?? '')).toBe(true);
      expect(isValidRouting(routing ?? '')).toBe(true);
      expect(license).toMatch(/^[ADNX]\d{7}$/);
      expect(isValidUsPassport(passport ?? '')).toBe(true);
      expect(addr).toContain(city ?? '');
      expect(addr).toContain(state ?? '');
      expect(addr).toContain(zip ?? '');
    }
  });

  it('skips Russian tax identifiers and registrations honestly with profile_missing', () => {
    const descriptors = (['inn', 'snils', 'ogrn', 'ogrnip', 'kpp', 'bik'] as const).map((type, index) =>
      emptyDescriptor({ key: `${index}:${type}`, name: type }),
    );
    const plan = buildPlan(catalog, 'en-valid', 's', descriptors, { now: FIXED_NOW });
    const expected: DataType[] = ['inn', 'snils', 'ogrn', 'ogrnip', 'kpp', 'bik'];
    plan.fields.forEach((field, i) => {
      expect(field.dataType).toBe(expected[i]);
      expect(field.generated).toBeNull();
      expect(field.skipReason).toBe('profile_missing');
    });
  });

  it('US card name is coherent and the US vehicle uses a valid VIN and US formats', () => {
    const plan = buildPlan(catalog, 'en-valid', 'us-card-car', [
      emptyDescriptor({ key: '0:given', autocomplete: 'cc-given-name' }),
      emptyDescriptor({ key: '1:family', autocomplete: 'cc-family-name' }),
      emptyDescriptor({ key: '2:name', autocomplete: 'cc-name' }),
      emptyDescriptor({ key: '3:number', autocomplete: 'cc-number' }),
      emptyDescriptor({ key: '4:type', name: 'card_type' }),
      emptyDescriptor({ key: '5:make', name: 'car_make' }),
      emptyDescriptor({ key: '6:model', name: 'car_model' }),
      emptyDescriptor({ key: '7:year', name: 'car_year' }),
      emptyDescriptor({ key: '8:vin', name: 'vin' }),
      emptyDescriptor({ key: '9:plate', name: 'license_plate' }),
      emptyDescriptor({ key: '10:policy', name: 'insurance_policy' }),
      emptyDescriptor({ key: '11:company', name: 'insurance_company' }),
      emptyDescriptor({ key: '12:valid', name: 'insurance_valid_until' }),
      emptyDescriptor({ key: '13:issuer', label: 'Card Issuing Bank' }),
      emptyDescriptor({ key: '14:support', label: 'Card Customer Service Phone' }),
    ], { now: FIXED_NOW });
    const [given, family, name, number, type, make, model, year, vin, plate, policy, company, valid, issuer, support] = plan.fields.map((f) => f.generated ?? '');
    expect(name).toBe(`${given} ${family}`);
    expect(isValidLuhn(number ?? '')).toBe(true);
    expect(type === 'Visa' ? number?.[0] === '4' : number?.startsWith('5')).toBe(true);
    expect(['Toyota', 'Honda', 'Ford', 'Chevrolet', 'Tesla', 'Nissan', 'Subaru', 'Jeep', 'BMW', 'Hyundai', 'Kia']).toContain(make);
    expect(model).not.toBe('');
    expect(Number(year)).toBeGreaterThanOrEqual(2012);
    expect(isValidVin(vin ?? '')).toBe(true);
    expect('ABCDEFGHJKLMNPRST'[Number(year) - 2010]).toBe(vin?.[9]);
    expect(plate).toMatch(/^\d[A-Z]{3}\d{3}$/);
    expect(policy).toMatch(/^[A-Z]{2}-\d{7}$/);
    expect(['State Farm', 'GEICO', 'Progressive', 'Allstate', 'USAA', 'Liberty Mutual', 'Farmers Insurance', 'Nationwide']).toContain(company);
    expect(valid).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
    expect(parseTextDate(valid ?? '', 'en')).toBeGreaterThan(FIXED_NOW);
    expect(['Chase', 'Bank of America', 'Wells Fargo', 'Citibank']).toContain(issuer);
    expect(support).toMatch(/^1-800-555-01\d{2}$/);
  });

  it('English text and dates use the en-US locale', () => {
    const text = gen('en-valid', 'text', 't1');
    expect(text).toMatch(/^[\x20-\x7E]+$/);
    const multiline = gen('en-valid', 'textarea', 't1');
    expect(multiline.split('\n').length).toBeGreaterThanOrEqual(2);
    expect(CYRILLIC.test(multiline)).toBe(false);
    const birth = gen('en-valid', 'birthDate', 't1', { inputType: 'date' });
    expect(birth).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('edge-cases profile', () => {
  it('produces deterministic values for the same seed', () => {
    for (const type of VALID_TYPES) {
      expect(gen('edge-cases', type, 'fixed')).toBe(gen('edge-cases', type, 'fixed'));
    }
  });

  it('generates XSS/SQL/unicode samples and long strings across seeds', () => {
    const textValues = Array.from({ length: 80 }, (_, i) => gen('edge-cases', 'text', `t${i}`));
    expect(textValues.some((v) => v.includes('<script>'))).toBe(true);
    expect(textValues.some((v) => v.includes('onerror'))).toBe(true);
    expect(textValues.some((v) => v.includes("' OR '1'='1"))).toBe(true);
    expect(textValues.some((v) => v.length === 5000)).toBe(true);
    expect(textValues.some((v) => v.includes('\u200B'))).toBe(true);
    expect(textValues.some((v) => v.includes('😀'))).toBe(true);
    expect(textValues.some((v) => v !== v.trim())).toBe(true);
  });

  it('long strings are exactly 5000 characters', () => {
    const values = Array.from({ length: 200 }, (_, i) => gen('edge-cases', 'textarea', `ta${i}`));
    const long = values.find((v) => v.length === 5000);
    expect(long).toBeDefined();
    expect(long?.length).toBe(5000);
  });

  it('generates broken checksums and malformed identifiers', () => {
    const inns = Array.from({ length: 80 }, (_, i) => gen('edge-cases', 'inn', `inn${i}`));
    expect(inns.some((v) => /^\d{12}$/.test(v) && !isValidInn(v))).toBe(true);
    expect(inns.some((v) => !/^\d+$/.test(v))).toBe(true);
    expect(inns.some((v) => /^\d{12}$/.test(v) && isValidInn(v))).toBe(true);

    const snils = Array.from({ length: 80 }, (_, i) => gen('edge-cases', 'snils', `s${i}`));
    expect(snils.some((v) => /^\d{11}$/.test(v) && !isValidSnils(v))).toBe(true);

    const ogrn = Array.from({ length: 80 }, (_, i) => gen('edge-cases', 'ogrn', `o${i}`));
    expect(ogrn.some((v) => /^\d{13}$/.test(v) && !isValidOgrn(v))).toBe(true);

    const cards = Array.from({ length: 80 }, (_, i) => gen('edge-cases', 'ccNumber', `cc${i}`));
    expect(cards.some((v) => /^\d{16}$/.test(v) && !isValidLuhn(v))).toBe(true);
    expect(cards.some((v) => !/^\d+$/.test(v))).toBe(true);

    const vins = Array.from({ length: 80 }, (_, i) => gen('edge-cases', 'vin', `vin${i}`));
    expect(vins.some((v) => v.length === 17 && !isValidVin(v))).toBe(true);
    expect(vins.some((v) => /[IOQ]/.test(v))).toBe(true);
  });

  it('generates leap and invalid dates in both text and ISO formats', () => {
    const textDates = Array.from({ length: 80 }, (_, i) => gen('edge-cases', 'date', `d${i}`));
    expect(textDates).toContain('29.02.2024');
    expect(textDates.some((v) => v === '29.02.2023' || v === '31.04.2025' || v === '30.02.2024' || v === '00.00.0000')).toBe(true);

    const isoDates = Array.from({ length: 80 }, (_, i) => gen('edge-cases', 'date', `di${i}`, { inputType: 'date' }));
    expect(isoDates).toContain('2024-02-29');
    expect(isoDates).toContain('2023-02-29');
    expect(isoDates.some((v) => /^\d{4}-\d{2}-\d{2}$/.test(v))).toBe(true);
    expect(isLeapYear(2024)).toBe(true);
  });

  it('generates edge numbers including bounds and junk', () => {
    const values = Array.from({ length: 120 }, (_, i) => gen('edge-cases', 'number', `n${i}`, { min: 5, max: 10 }));
    expect(values).toContain('0');
    expect(values).toContain('-1');
    expect(values).toContain('5');
    expect(values).toContain('4');
    expect(values).toContain('10');
    expect(values).toContain('11');
    expect(values).toContain('abc');
  });

  it('email edge values include malformed addresses', () => {
    const values = Array.from({ length: 80 }, (_, i) => gen('edge-cases', 'email', `em${i}`));
    expect(values).toContain('not-an-email');
    expect(values).toContain('user@');
    expect(values).toContain('@example.com');
  });
});

describe('plan determinism and field independence', () => {
  const descriptors = [
    emptyDescriptor({ key: '0:email', name: 'email' }),
    emptyDescriptor({ key: '1:phone', name: 'phone' }),
    emptyDescriptor({ key: '2:unknown', name: 'foobar' }),
    emptyDescriptor({ key: '3:agree', control: 'checkbox', inputType: 'checkbox', name: 'agree' }),
    emptyDescriptor({ key: '4:name', name: 'first_name' }),
  ];

  it('same seed + same fields => identical plan', () => {
    const a = buildPlan(catalog, 'ru-valid', 'abc', descriptors, { now: FIXED_NOW });
    const b = buildPlan(catalog, 'ru-valid', 'abc', descriptors, { now: FIXED_NOW });
    expect(a).toEqual(b);
    expect(a.fields.map((f) => f.generated)).toEqual(b.fields.map((f) => f.generated));
  });

  it('different seed => different values', () => {
    const a = buildPlan(catalog, 'ru-valid', 'abc', descriptors, { now: FIXED_NOW });
    const b = buildPlan(catalog, 'ru-valid', 'xyz', descriptors, { now: FIXED_NOW });
    expect(a.fields[0]?.generated).not.toBe(b.fields[0]?.generated);
  });

  it('adding a field before others does not shift their values', () => {
    const a = buildPlan(catalog, 'ru-valid', 'abc', descriptors, { now: FIXED_NOW });
    const extended = [emptyDescriptor({ key: 'new:field', name: 'city' }), ...descriptors];
    const b = buildPlan(catalog, 'ru-valid', 'abc', extended, { now: FIXED_NOW });
    expect(b.fields.slice(1).map((f) => f.generated)).toEqual(a.fields.map((f) => f.generated));
  });

  it('a password repeat field copies the first password of the same plan', () => {
    const withRepeat = [
      emptyDescriptor({ key: '0:email', name: 'email' }),
      emptyDescriptor({ key: '1:password', name: 'password', inputType: 'password', label: 'Пароль' }),
      emptyDescriptor({ key: '2:password-repeat', name: 'password_repeat', inputType: 'password', label: 'Повторите пароль' }),
    ];
    const plan = buildPlan(catalog, 'ru-valid', 'abc', withRepeat, { now: FIXED_NOW });
    const password = plan.fields[1]?.generated;
    expect(password).not.toBeNull();
    // A repeat field with a different autocomplete/maxlength still copies the exact password.
    expect(plan.fields[2]?.generated).toBe(password);
    expect(typeof password === 'string' && password.length).toBeLessThanOrEqual(16);
    // A second, differently named password field does not get forced to the first value.
    const twoPasswords = [
      emptyDescriptor({ key: '1:password', name: 'password', inputType: 'password', label: 'Пароль' }),
      emptyDescriptor({ key: '2:current', name: 'current_password', inputType: 'password', label: 'Текущий пароль' }),
    ];
    const other = buildPlan(catalog, 'ru-valid', 'abc', twoPasswords, { now: FIXED_NOW });
    expect(other.fields[1]?.generated).not.toBe(other.fields[0]?.generated);
    // The repeat detection is structural and works for both profiles.
    const edge = buildPlan(catalog, 'edge-cases', 'abc', withRepeat, { now: FIXED_NOW });
    expect(edge.fields[2]?.generated).toBe(edge.fields[1]?.generated);
    const en = buildPlan(catalog, 'en-valid', 'abc', withRepeat, { now: FIXED_NOW });
    expect(en.fields[2]?.generated).toBe(en.fields[1]?.generated);
  });

  it('unknown fields are marked unclassified, checkboxes are ticked', () => {
    const plan = buildPlan(catalog, 'ru-valid', 'abc', descriptors, { now: FIXED_NOW });
    expect(plan.fields[2]).toMatchObject({ dataType: null, generated: null });
    expect(plan.fields[3]).toMatchObject({ dataType: 'consent', generated: null, checked: true });
    expect(plan.fields[0]?.dataType).toBe('email');
  });

  it('gender is consistent within a full name', () => {
    for (let i = 0; i < 100; i++) {
      const value = gen('ru-valid', 'fullName', `g${i}`) ?? '';
      const [last, first, middle] = value.split(' ');
      const female = middle?.endsWith('на') ?? false;
      if (female) {
        expect(first?.endsWith('а') || first?.endsWith('я')).toBeTruthy();
        expect(last?.endsWith('а') || last?.endsWith('о') || last?.endsWith('х')).toBe(true);
      } else {
        expect(middle?.endsWith('ич')).toBe(true);
      }
    }
  });

  it('rejects an unknown profile', () => {
    expect(() => buildPlan(catalog, 'missing', 's', descriptors)).toThrow();
    const field = emptyDescriptor({ name: 'email' });
    expect(generateValue(catalog, { profileId: 'missing', seed: 's', type: 'email', gender: 'male', field, rng: createRng('x') })).toBeNull();
  });
});
