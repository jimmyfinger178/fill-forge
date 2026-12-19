import { describe, expect, it } from 'vitest';
import {
  completeInn,
  completeOgrn,
  completeSnils,
  corruptChecksum,
  innCheckDigit,
  isLeapYear,
  isValidBik,
  isValidCalendarDate,
  isValidInn,
  isValidKpp,
  isValidOgrn,
  isValidRuPhone,
  isValidSnils,
} from '../src/core/validators/ru';

describe('ИНН', () => {
  it('accepts known valid 10-digit and 12-digit numbers', () => {
    expect(isValidInn('7707083893')).toBe(true);
    expect(isValidInn('500100732259')).toBe(true);
    expect(isValidInn('7707083894')).toBe(false);
    expect(isValidInn('500100732250')).toBe(false);
  });

  it('completeInn produces valid values for arbitrary bases', () => {
    for (let i = 0; i < 500; i++) {
      const base10 = String(1000000000 + i * 7919).slice(0, 10);
      const inn12 = completeInn(base10);
      expect(inn12).toMatch(/^\d{12}$/);
      expect(isValidInn(inn12 ?? '')).toBe(true);

      const base9 = base10.slice(0, 9);
      const inn10 = completeInn(base9);
      expect(inn10).toMatch(/^\d{10}$/);
      expect(isValidInn(inn10 ?? '')).toBe(true);
    }
  });

  it('rejects wrong lengths and non-digits', () => {
    for (const bad of ['', '123', '770708389', '77070838930', '770708389a', '7707083893000']) {
      expect(isValidInn(bad)).toBe(false);
    }
    expect(completeInn('123')).toBeNull();
  });

  it('innCheckDigit computes (sum % 11) % 10', () => {
    expect(innCheckDigit('770708389', [2, 4, 10, 3, 5, 9, 4, 6, 8])).toBe(3);
  });
});

describe('СНИЛС', () => {
  it('accepts a known valid number and rejects a broken one', () => {
    expect(isValidSnils('11223344595')).toBe(true);
    expect(isValidSnils('11223344596')).toBe(false);
  });

  it('completeSnils produces valid numbers including the 100/101 edge', () => {
    let seenZeroCase = false;
    for (let i = 0; i < 3000; i++) {
      const base = String(i * 104729).padStart(9, '0').slice(-9);
      const snils = completeSnils(base);
      expect(snils).toMatch(/^\d{11}$/);
      expect(isValidSnils(snils ?? '')).toBe(true);
      if (snils?.endsWith('00')) seenZeroCase = true;
    }
    expect(seenZeroCase).toBe(true);
    expect(completeSnils('12345')).toBeNull();
  });

  it('rejects wrong lengths', () => {
    expect(isValidSnils('1122334459')).toBe(false);
    expect(isValidSnils('112233445955')).toBe(false);
  });
});

describe('ОГРН / ОГРНИП', () => {
  it('accepts known valid numbers', () => {
    expect(isValidOgrn('1027700132195')).toBe(true);
    expect(isValidOgrn('304500116000157')).toBe(true);
    expect(isValidOgrn('1027700132196')).toBe(false);
    expect(isValidOgrn('304500116000158')).toBe(false);
  });

  it('completeOgrn produces valid 13- and 15-digit numbers', () => {
    for (let i = 0; i < 200; i++) {
      const body12 = String(100000000000 + i * 1000003).slice(0, 12);
      expect(isValidOgrn(completeOgrn(body12) ?? '')).toBe(true);
      const body14 = '3' + String(4000000000000 + i * 100003).slice(0, 13);
      expect(isValidOgrn(completeOgrn(body14) ?? '')).toBe(true);
    }
    expect(completeOgrn('123')).toBeNull();
  });
});

describe('corruptChecksum', () => {
  it('breaks the checksum of valid numbers', () => {
    const inn = completeInn('770708389') ?? '';
    expect(isValidInn(inn)).toBe(true);
    expect(isValidInn(corruptChecksum(inn))).toBe(false);

    const snils = completeSnils('112233445') ?? '';
    expect(isValidSnils(corruptChecksum(snils))).toBe(false);

    const ogrn = completeOgrn('102770013219') ?? '';
    expect(isValidOgrn(corruptChecksum(ogrn))).toBe(false);
  });
});

describe('other formats', () => {
  it('КПП and БИК', () => {
    expect(isValidKpp('770701001')).toBe(true);
    expect(isValidKpp('7701AB001')).toBe(true);
    expect(isValidKpp('77071001')).toBe(false);
    expect(isValidBik('044525225')).toBe(true);
    expect(isValidBik('04452522')).toBe(false);
  });

  it('RU phone', () => {
    expect(isValidRuPhone('+7 (999) 123-45-67')).toBe(true);
    expect(isValidRuPhone('8 999 123 45 67')).toBe(true);
    expect(isValidRuPhone('+7 999 123 45 6')).toBe(false);
    expect(isValidRuPhone('+1 999 123 45 67')).toBe(false);
  });

  it('calendar dates and leap years', () => {
    expect(isValidCalendarDate(2024, 2, 29)).toBe(true);
    expect(isValidCalendarDate(2023, 2, 29)).toBe(false);
    expect(isValidCalendarDate(1900, 2, 29)).toBe(false);
    expect(isValidCalendarDate(2000, 2, 29)).toBe(true);
    expect(isValidCalendarDate(2025, 4, 31)).toBe(false);
    expect(isValidCalendarDate(2025, 13, 1)).toBe(false);
    expect(isLeapYear(2024)).toBe(true);
    expect(isLeapYear(2023)).toBe(false);
    expect(isLeapYear(1900)).toBe(false);
    expect(isLeapYear(2000)).toBe(true);
  });
});
