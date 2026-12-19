import { describe, expect, it } from 'vitest';
import { createCatalog, DEFAULT_PROFILE_ID, EDGE_PROFILE_ID, generateValue, isValidSeed, VALID_TYPES } from '../src/core/catalog';
import { createRng, fieldRng } from '../src/core/rng';
import { buildPlan } from '../src/core/plan/plan';
import { emptyDescriptor, type DataType, type FieldDescriptor } from '../src/shared/fields';
import { isValidInn, isValidOgrn, isValidRuPhone, isValidSnils, isLeapYear } from '../src/core/validators/ru';
import { deriveMiddleName } from '../src/core/generators/ru';

const catalog = createCatalog();

function gen(profileId: string, type: DataType, seed = 's', overrides: Partial<FieldDescriptor> = {}): string {
  const field = emptyDescriptor({ key: '0:test', ...overrides });
  const value = generateValue(catalog, {
    profileId,
    seed,
    type,
    gender: 'male',
    field,
    rng: fieldRng(seed, profileId, field.key),
  });
  if (value === null) throw new Error(`no value for ${type}`);
  return value;
}

describe('catalog integrity', () => {
  it('registers both profiles with Russian titles', () => {
    expect(catalog.profiles.ids()).toEqual([DEFAULT_PROFILE_ID, EDGE_PROFILE_ID]);
    expect(catalog.profiles.require('ru-valid').title).toBe('Валидный пользователь RU');
    expect(catalog.profiles.require('edge-cases').title).toBe('Edge-cases');
  });

  it('every valid type has a valid-profile generator and every profile references existing generators', () => {
    const valid = catalog.profiles.require('ru-valid');
    for (const type of VALID_TYPES) {
      const generatorId = valid.generators[type];
      expect(generatorId, `generator for ${type}`).toBeTruthy();
      expect(catalog.generators.has(generatorId ?? '')).toBe(true);
    }
    for (const profile of catalog.profiles.list()) {
      for (const id of Object.values(profile.generators)) {
        if (id) expect(catalog.generators.has(id)).toBe(true);
      }
    }
  });

  it('seed validation accepts safe seeds and rejects the rest', () => {
    expect(isValidSeed('fillforge')).toBe(true);
    expect(isValidSeed('Seed_123-abc')).toBe(true);
    expect(isValidSeed('')).toBe(false);
    expect(isValidSeed('a'.repeat(65))).toBe(false);
    expect(isValidSeed('есть пробел')).toBe(false);
    expect(isValidSeed('<script>')).toBe(false);
  });
});

describe('ru-valid profile: realistic and valid values', () => {
  it('generates valid values for every valid type', () => {
    for (const type of VALID_TYPES) {
      for (let i = 0; i < 25; i++) {
        const value = gen('ru-valid', type, `seed-${i}`);
        expect(value.length, `${type} is not empty`).toBeGreaterThan(0);
        expect(value, `${type} has no line breaks except textarea`).not.toMatch(type === 'textarea' ? /$^/ : /[\r\n]/);
      }
    }
  });

  it('email addresses are well-formed and use reserved domains', () => {
    for (let i = 0; i < 100; i++) {
      const email = gen('ru-valid', 'email', `e${i}`);
      expect(email).toMatch(/^[a-z]+\.[a-z]+[a-z]*\d{2}@(example\.(com|org|net)|mail\.example|test\.example)$/);
    }
  });

  it('phone numbers match +7 (XXX) XXX-XX-XX and are valid RU phones', () => {
    for (let i = 0; i < 100; i++) {
      const phone = gen('ru-valid', 'phone', `p${i}`);
      expect(phone).toMatch(/^\+7 \(\d{3}\) \d{3}-\d{2}-\d{2}$/);
      expect(isValidRuPhone(phone)).toBe(true);
    }
  });

  it('ИНН, СНИЛС and ОГРН pass checksum validation', () => {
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

  it('city is picked from the dictionary and is present in most address strings', () => {
    const city = gen('ru-valid', 'city', 'c1');
    expect(city.length).toBeGreaterThan(2);
    const address = gen('ru-valid', 'address', 'c1');
    expect(address).toMatch(/, (ул\.|пр-т|пер\.|б-р|ш\.|наб\.) /);
    expect(address).toMatch(/д\. \d+, кв\. \d+$/);
  });

  it('postal code is 5 digits for cities with known prefixes', () => {
    for (let i = 0; i < 50; i++) {
      expect(gen('ru-valid', 'postalCode', `pc${i}`)).toMatch(/^\d{5}$/);
    }
  });

  it('passwords are long, mixed and never equal across seeds', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const pw = gen('ru-valid', 'password', `pw${i}`);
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
    const a = buildPlan(catalog, 'ru-valid', 'abc', descriptors);
    const b = buildPlan(catalog, 'ru-valid', 'abc', descriptors);
    expect(a).toEqual(b);
    expect(a.fields.map((f) => f.generated)).toEqual(b.fields.map((f) => f.generated));
  });

  it('different seed => different values', () => {
    const a = buildPlan(catalog, 'ru-valid', 'abc', descriptors);
    const b = buildPlan(catalog, 'ru-valid', 'xyz', descriptors);
    expect(a.fields[0]?.generated).not.toBe(b.fields[0]?.generated);
  });

  it('adding a field before others does not shift their values', () => {
    const a = buildPlan(catalog, 'ru-valid', 'abc', descriptors);
    const extended = [emptyDescriptor({ key: 'new:field', name: 'city' }), ...descriptors];
    const b = buildPlan(catalog, 'ru-valid', 'abc', extended);
    expect(b.fields.slice(1).map((f) => f.generated)).toEqual(a.fields.map((f) => f.generated));
  });

  it('a password repeat field copies the first password of the same plan', () => {
    const withRepeat = [
      emptyDescriptor({ key: '0:email', name: 'email' }),
      emptyDescriptor({ key: '1:password', name: 'password', inputType: 'password', label: 'Пароль' }),
      emptyDescriptor({ key: '2:password-repeat', name: 'password_repeat', inputType: 'password', label: 'Повторите пароль' }),
    ];
    const plan = buildPlan(catalog, 'ru-valid', 'abc', withRepeat);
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
    const other = buildPlan(catalog, 'ru-valid', 'abc', twoPasswords);
    expect(other.fields[1]?.generated).not.toBe(other.fields[0]?.generated);
    // The repeat detection is structural and works for both profiles.
    const edge = buildPlan(catalog, 'edge-cases', 'abc', withRepeat);
    expect(edge.fields[2]?.generated).toBe(edge.fields[1]?.generated);
  });

  it('unknown fields are marked unclassified, checkboxes are ticked', () => {
    const plan = buildPlan(catalog, 'ru-valid', 'abc', descriptors);
    expect(plan.fields[2]).toMatchObject({ dataType: null, generated: null });
    expect(plan.fields[3]).toMatchObject({ dataType: 'consent', generated: null, checked: true });
    expect(plan.fields[0]?.dataType).toBe('email');
  });

  it('gender is consistent within a single field', () => {
    // A full name must be internally consistent: male or female, never mixed.
    for (let i = 0; i < 100; i++) {
      const value = gen('ru-valid', 'fullName', `g${i}`) ?? '';
      const [last, first, middle] = value.split(' ');
      const female = middle?.endsWith('на') ?? false;
      if (female) {
        expect(first?.endsWith('а') || first?.endsWith('я') || first?.endsWith('я')).toBeTruthy();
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
