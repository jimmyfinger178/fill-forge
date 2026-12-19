// Russian control-digit algorithms. All functions are pure and unit-tested.

/** ИНН: 10 digits for organisations, 12 digits for individuals. */
export function innCheckDigit(digits: string, coefficients: readonly number[]): number {
  let sum = 0;
  for (let i = 0; i < coefficients.length; i++) {
    sum += (digits.charCodeAt(i) - 48) * (coefficients[i] ?? 0);
  }
  return (sum % 11) % 10;
}

export function isValidInn(value: string): boolean {
  if (!/^\d{10}$|^\d{12}$/.test(value)) return false;
  if (value.length === 10) {
    return innCheckDigit(value, [2, 4, 10, 3, 5, 9, 4, 6, 8]) === value.charCodeAt(9) - 48;
  }
  const n11 = innCheckDigit(value, [7, 2, 4, 10, 3, 5, 9, 4, 6, 8]);
  const n12 = innCheckDigit(value, [3, 7, 2, 4, 10, 3, 5, 9, 4, 6, 8]);
  return n11 === value.charCodeAt(10) - 48 && n12 === value.charCodeAt(11) - 48;
}

/** Appends the control digit(s) to a base: 9 digits -> ИНН-10, 10 digits -> ИНН-12. */
export function completeInn(base: string): string | null {
  if (!/^\d{9}$|^\d{10}$/.test(base)) return null;
  if (base.length === 9) {
    return base + String(innCheckDigit(base, [2, 4, 10, 3, 5, 9, 4, 6, 8]));
  }
  const n11 = innCheckDigit(base, [7, 2, 4, 10, 3, 5, 9, 4, 6, 8]);
  const withN11 = base + String(n11);
  const n12 = innCheckDigit(withN11, [3, 7, 2, 4, 10, 3, 5, 9, 4, 6, 8]);
  return withN11 + String(n12);
}

/** СНИЛС: 11 digits, checksum = sum of digit*position (9..1), compared with the last two digits. */
export function isValidSnils(value: string): boolean {
  if (!/^\d{11}$/.test(value)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += (value.charCodeAt(i) - 48) * (9 - i);
  let control = sum;
  if (control > 101) control = control % 101;
  if (control === 100 || control === 101) control = 0;
  return control === Number(value.slice(9, 11));
}

/** Builds a valid СНИЛС from 9 base digits (leading zeros allowed). */
export function completeSnils(base9: string): string | null {
  if (!/^\d{9}$/.test(base9)) return null;
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += (base9.charCodeAt(i) - 48) * (9 - i);
  let control = sum;
  if (control > 101) control = control % 101;
  if (control === 100 || control === 101) control = 0;
  return base9 + String(control).padStart(2, '0');
}

/** ОГРН (13 digits) / ОГРНИП (15 digits): the last digit is the remainder of (first N-1 digits) mod 11, mod 10. */
export function isValidOgrn(value: string): boolean {
  if (!/^\d{13}$|^\d{15}$/.test(value)) return false;
  const body = value.slice(0, -1);
  const control = (Number(body) % 11) % 10;
  return control === value.charCodeAt(value.length - 1) - 48;
}

export function completeOgrn(body: string): string | null {
  if (!/^\d{12}$|^\d{14}$/.test(body)) return null;
  const control = (Number(body) % 11) % 10;
  return body + String(control);
}

/** КПП: 4 digits + 2 digits reason code + 3 digits serial. */
export function isValidKpp(value: string): boolean {
  return /^\d{4}[0-9A-Z]{2}\d{3}$/.test(value);
}

/** БИК: exactly 9 digits. */
export function isValidBik(value: string): boolean {
  return /^\d{9}$/.test(value);
}

/** Российский номер: +7 и 10 цифр. */
export function isValidRuPhone(value: string): boolean {
  const digits = value.replace(/[\s()-]/g, '');
  return /^(\+7|8)\d{10}$/.test(digits);
}

/** Returns a copy of the string with one digit changed so that the checksum breaks. */
export function corruptChecksum(value: string): string {
  if (!/^\d+$/.test(value) || value.length < 2) return value + '0';
  const last = value.charCodeAt(value.length - 1) - 48;
  const broken = (last + 1 + ((value.charCodeAt(0) - 48) % 8)) % 10;
  return value.slice(0, -1) + String(broken);
}

/** Checks whether a date is real in the proleptic Gregorian calendar. */
export function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1) return false;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= daysInMonth;
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}
