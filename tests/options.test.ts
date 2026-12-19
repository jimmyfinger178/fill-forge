import { describe, expect, it } from 'vitest';
import { isPlaceholderOption, matchOption, parseDay, parseMonth, type OptionItem } from '../src/core/options';
import { findCountry } from '../src/core/data/countries';
import { findUsState } from '../src/core/data/states';

function opt(text: string, valueAttr?: string, disabled = false): OptionItem {
  return {
    text,
    ...(valueAttr !== undefined ? { valueAttr } : {}),
    ...(disabled ? { disabled: true } : {}),
  };
}

const monthsNumeric = Array.from({ length: 12 }, (_, i) => opt(String(i + 1).padStart(2, '0'), String(i + 1)));
const monthsNamed = [opt('Month', '0'), ...['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].map((m, i) => opt(m, String(i + 1)))];
const roboCardTypes = [opt('(Select Card Type)', '0'), opt('Visa (Preferred)', '9'), opt('Master Card', '6'), opt('American Express', '1'), opt('Discover', '4')];
const roboYears = Array.from({ length: 19 }, (_, i) => opt(String(2019 + i), String(2019 + i)));
const mozillaYears = Array.from({ length: 12 }, (_, i) => opt(String(2024 + i), String(24 + i)));

describe('option placeholders', () => {
  it.each([
    '',
    '   ',
    'Select country',
    'Select...',
    'Choose a card type',
    'Pick one',
    'Please select a country',
    'Выберите город',
    'Укажите страну',
    '(Select Card Type)',
    '[choose country]',
    '-- Select --',
    '---',
    'Month',
    'Day',
    'Year',
    'MM',
    'DD',
    'YYYY',
    'MM/YYYY',
    'месяц',
    'None',
    '...',
  ])('"%s" is a placeholder', (text) => {
    expect(isPlaceholderOption(text)).toBe(true);
  });

  it.each([
    'Moscow',
    'Москва',
    'Mar',
    'March',
    'Visa',
    'Master Card',
    'United States',
    'Russia',
    'Male',
    'Mr.',
    '2028',
    '01',
    'Jan',
    'January',
    'Мужской',
    'Г-н',
    'California',
    'Not offered city',
  ])('"%s" is a real option', (text) => {
    expect(isPlaceholderOption(text)).toBe(false);
  });

  it('treats an explicit empty value attribute as a placeholder, but not value="0" alone', () => {
    expect(isPlaceholderOption('Москва', '')).toBe(true);
    expect(isPlaceholderOption('Moscow', 'msk')).toBe(false);
    expect(isPlaceholderOption('Month', '0')).toBe(true);
    expect(isPlaceholderOption('Visa', '0')).toBe(false);
  });
});

describe('parseMonth / parseDay', () => {
  it.each([
    ['01', 1],
    ['1', 1],
    ['03', 3],
    ['12', 12],
    ['0', null],
    ['13', null],
    ['Mar', 3],
    ['March', 3],
    ['MARCH', 3],
    ['март', 3],
    ['Марта', 3],
    ['03 - Март', 3],
    ['3 (March)', 3],
    ['Month', null],
    ['May', 5],
    ['Июнь', 6],
    ['дек', 12],
    ['', null],
    ['abc', null],
  ])('parseMonth("%s") = %s', (input, expected) => {
    expect(parseMonth(input)).toBe(expected);
  });

  it.each([
    ['01', 1],
    ['1', 1],
    ['07', 7],
    ['31', 31],
    ['0', null],
    ['32', null],
    ['07 (Mon)', 7],
    ['1st', 1],
    ['Day', null],
    ['', null],
  ])('parseDay("%s") = %s', (input, expected) => {
    expect(parseDay(input)).toBe(expected);
  });
});

describe('countries and US states lookup', () => {
  it('resolves codes, alpha-3 codes, names and informal aliases in both languages', () => {
    for (const raw of ['RU', 'ru', 'RUS', 'Russia', 'Россия', 'Russian Federation', 'РФ', 'Russia (RU)']) {
      expect(findCountry(raw)?.code, raw).toBe('RU');
    }
    for (const raw of ['US', 'USA', 'United States', 'United States of America', 'США', 'US (United States)']) {
      expect(findCountry(raw)?.code, raw).toBe('US');
    }
    for (const raw of ['GB', 'UK', 'United Kingdom', 'Great Britain', 'Великобритания']) {
      expect(findCountry(raw)?.code, raw).toBe('GB');
    }
    expect(findCountry('Атлантида')).toBeNull();
    expect(findCountry('ZZ')).toBeNull();
  });

  it('resolves US states by code and full name', () => {
    expect(findUsState('CA')?.code).toBe('CA');
    expect(findUsState('California')?.code).toBe('CA');
    expect(findUsState('new york')?.code).toBe('NY');
    expect(findUsState('New York')?.code).toBe('NY');
    expect(findUsState('Narnia')).toBeNull();
  });
});

describe('matchOption: strict semantic types', () => {
  it('matches expiry and birth months across numeric, short and full names, never the placeholder', () => {
    expect(matchOption(monthsNumeric, '03', 'ccExpMonth')).toEqual({ kind: 'matched', index: 2, fallback: false });
    expect(matchOption(monthsNamed, '03', 'birthMonth')).toEqual({ kind: 'matched', index: 3, fallback: false });
    expect(matchOption(monthsNamed, '12', 'birthMonth')).toEqual({ kind: 'matched', index: 12, fallback: false });
    expect(matchOption([opt('Month', '0'), opt('March', '3')], '03', 'birthMonth')).toEqual({ kind: 'matched', index: 1, fallback: false });
    expect(matchOption([opt('Month', '0'), opt('Jan', '1')], '03', 'ccExpMonth')).toEqual({ kind: 'not_found' });
    // The placeholder "Month" (value 0) is never used as a fallback.
    expect(matchOption([opt('Month', '0'), opt('Jan', '1')], '13', 'birthMonth')).toEqual({ kind: 'not_found' });
  });

  it('matches years by visible text and by two-digit value attributes', () => {
    expect(matchOption(roboYears, '2028', 'ccExpYear')).toEqual({ kind: 'matched', index: 9, fallback: false });
    expect(matchOption(mozillaYears, '2027', 'ccExpYear')).toEqual({ kind: 'matched', index: 3, fallback: false });
    // Visible text wins over the two-digit value: "2027" is text, value "27".
    const mozilla = matchOption(mozillaYears, '27', 'ccExpYear');
    expect(mozilla).toEqual({ kind: 'matched', index: 3, fallback: false });
    expect(matchOption([opt('Year', '0'), opt('27', '27')], '2027', 'birthYear')).toEqual({ kind: 'matched', index: 1, fallback: false });
    expect(matchOption([opt('Year', '0'), opt('2020', '20')], '2027', 'birthYear')).toEqual({ kind: 'not_found' });
  });

  it('matches days of month numerically', () => {
    const days = [opt('Day', '0'), ...Array.from({ length: 31 }, (_, i) => opt(String(i + 1).padStart(2, '0'), String(i + 1)))];
    expect(matchOption(days, '07', 'birthDay')).toEqual({ kind: 'matched', index: 7, fallback: false });
    expect(matchOption([opt('Day', '0'), opt('7', '7')], '07', 'birthDay')).toEqual({ kind: 'matched', index: 1, fallback: false });
    expect(matchOption([opt('Day', '0'), opt('01', '1')], '07', 'birthDay')).toEqual({ kind: 'not_found' });
  });

  it('matches card brands with aliases and never picks the "(Select Card Type)" placeholder', () => {
    expect(matchOption(roboCardTypes, 'Visa', 'ccType')).toEqual({ kind: 'matched', index: 1, fallback: false });
    expect(matchOption(roboCardTypes, 'MasterCard', 'ccType')).toEqual({ kind: 'matched', index: 2, fallback: false });
    expect(matchOption([opt('Mastercard'), opt('Visa')], 'MasterCard', 'ccType')).toEqual({ kind: 'matched', index: 0, fallback: false });
    expect(matchOption([opt('(Select Card Type)', '0'), opt('American Express', '1'), opt('Discover', '4')], 'Visa', 'ccType')).toEqual({ kind: 'not_found' });
    expect(matchOption(roboCardTypes, 'Maestro', 'ccType')).toEqual({ kind: 'not_found' });
  });

  it('matches countries by code, English/Russian name and aliases', () => {
    const select = [opt('Select country', ''), opt('Russia', 'RU'), opt('United States of America', 'USA'), opt('Germany', 'DE')];
    expect(matchOption(select, 'US', 'country')).toEqual({ kind: 'matched', index: 2, fallback: false });
    expect(matchOption(select, 'RU', 'country')).toEqual({ kind: 'matched', index: 1, fallback: false });
    expect(matchOption(select, 'United States', 'countryName')).toEqual({ kind: 'matched', index: 2, fallback: false });
    expect(matchOption(select, 'Россия', 'country')).toEqual({ kind: 'matched', index: 1, fallback: false });
    const russianNames = [opt('—', ''), opt('Россия', '643'), opt('США', '840')];
    expect(matchOption(russianNames, 'US', 'country')).toEqual({ kind: 'matched', index: 2, fallback: false });
    const codesOnly = [opt('—', ''), opt('DE', 'DE'), opt('US', 'US')];
    expect(matchOption(codesOnly, 'United States', 'country')).toEqual({ kind: 'matched', index: 2, fallback: false });
    expect(matchOption([opt('Germany', 'DE'), opt('France', 'FR')], 'US', 'country')).toEqual({ kind: 'not_found' });
  });

  it('matches gender in Russian and English, cross-language included', () => {
    const ru = [opt('Выберите пол', ''), opt('Мужской', 'm'), opt('Женский', 'f')];
    expect(matchOption(ru, 'Male', 'gender')).toEqual({ kind: 'matched', index: 1, fallback: false });
    expect(matchOption(ru, 'Female', 'gender')).toEqual({ kind: 'matched', index: 2, fallback: false });
    expect(matchOption([opt('Муж'), opt('Жен')], 'Мужской', 'gender')).toEqual({ kind: 'matched', index: 0, fallback: false });
    const en = [opt('Male'), opt('Female')];
    expect(matchOption(en, 'Мужской', 'gender')).toEqual({ kind: 'matched', index: 0, fallback: false });
    expect(matchOption(en, 'Женский', 'gender')).toEqual({ kind: 'matched', index: 1, fallback: false });
    expect(matchOption([opt('Другой'), opt('Не указан')], 'Мужской', 'gender')).toEqual({ kind: 'not_found' });
  });

  it('matches honorific titles, preferring an exact Ms over Mrs/Miss', () => {
    const full = [opt('Dr.', 'dr'), opt('Mr.', 'mr'), opt('Mrs.', 'mrs'), opt('Ms.', 'ms'), opt('Prof.', 'prof')];
    expect(matchOption(full, 'Ms.', 'title')).toEqual({ kind: 'matched', index: 3, fallback: false });
    expect(matchOption(full, 'Г-н', 'title')).toEqual({ kind: 'matched', index: 1, fallback: false });
    expect(matchOption(full, 'Г-жа', 'title')).toEqual({ kind: 'matched', index: 3, fallback: false });
    expect(matchOption([opt('Mr'), opt('Ms')], 'Mr.', 'title')).toEqual({ kind: 'matched', index: 0, fallback: false });
    const withoutMs = [opt('Dr.'), opt('Mr.'), opt('Mrs.'), opt('Miss')];
    expect(matchOption(withoutMs, 'Ms.', 'title')).toEqual({ kind: 'matched', index: 2, fallback: false });
    expect(matchOption(withoutMs, 'Mr.', 'title')).toEqual({ kind: 'matched', index: 1, fallback: false });
    expect(matchOption([opt('Dr.'), opt('Prof.')], 'Ms.', 'title')).toEqual({ kind: 'not_found' });
    expect(matchOption([opt('Mr.'), opt('Dr.')], 'Ms.', 'title')).toEqual({ kind: 'not_found' });
  });

  it('returns not_found for a strict type without a preferred value and skips disabled options', () => {
    expect(matchOption([opt('Visa', '9'), opt('Master Card', '6')], null, 'ccType')).toEqual({ kind: 'not_found' });
    expect(matchOption([opt('Visa', '9'), opt('Master Card', '6', true)], 'MasterCard', 'ccType')).toEqual({ kind: 'not_found' });
  });
});

describe('matchOption: non-strict list types', () => {
  it('prefers exact text and value, then a whole-word partial match', () => {
    const cities = [opt('Москва', 'msk'), opt('Санкт-Петербург', 'spb'), opt('Нижний Новгород', 'nn')];
    expect(matchOption(cities, 'Санкт-Петербург', 'city')).toEqual({ kind: 'matched', index: 1, fallback: false });
    expect(matchOption(cities, 'msk', 'city')).toEqual({ kind: 'matched', index: 0, fallback: false });
    expect(matchOption(cities, 'Петербург', 'city')).toEqual({ kind: 'matched', index: 1, fallback: false });
    expect(matchOption(cities, 'Нижний Новгород', 'city')).toEqual({ kind: 'matched', index: 2, fallback: false });
  });

  it('falls back to the first real option and flags it when nothing matches', () => {
    const cities = [opt('Выберите город', ''), opt('Казань', 'kzn'), opt('Омск', 'omsk')];
    expect(matchOption(cities, 'Москва', 'city')).toEqual({ kind: 'matched', index: 1, fallback: true });
    // Disabled options are never chosen even as a fallback.
    expect(matchOption([opt('Казань', undefined, true), opt('Омск')], 'Москва', 'city')).toEqual({ kind: 'matched', index: 1, fallback: true });
  });

  it('reports no_options when every option is a placeholder or disabled', () => {
    expect(matchOption([opt('Выберите город', ''), opt('Select city', '0'), opt('', 'x')], 'Москва', 'city')).toEqual({ kind: 'no_options' });
    expect(matchOption([], 'Москва', 'city')).toEqual({ kind: 'no_options' });
  });

  it('matches US states by code or full name for addressLevel1', () => {
    const codes = [opt('State', ''), opt('CA', 'CA'), opt('NY', 'NY'), opt('TX', 'TX')];
    expect(matchOption(codes, 'California', 'addressLevel1')).toEqual({ kind: 'matched', index: 1, fallback: false });
    const names = [opt('California'), opt('New York'), opt('Texas')];
    expect(matchOption(names, 'CA', 'addressLevel1')).toEqual({ kind: 'matched', index: 0, fallback: false });
    expect(matchOption(names, 'TX', 'addressLevel1')).toEqual({ kind: 'matched', index: 2, fallback: false });
    // Non-strict: a state that is not offered falls back honestly.
    expect(matchOption(codes, 'TX', 'addressLevel1')).toEqual({ kind: 'matched', index: 3, fallback: false });
    expect(matchOption([opt('CA', 'CA'), opt('NY', 'NY')], 'TX', 'addressLevel1')).toEqual({ kind: 'matched', index: 0, fallback: true });
  });
});
