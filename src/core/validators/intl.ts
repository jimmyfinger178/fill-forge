// International control-digit algorithms and format checks. Pure, unit-tested.
// All values produced by Dummy Deck are synthetic test data.

/** Luhn check digit for a digit string without the trailing check digit. */
export function luhnCheckDigit(body: string): number {
  let sum = 0;
  let double = true;
  for (let i = body.length - 1; i >= 0; i--) {
    let digit = body.charCodeAt(i) - 48;
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    double = !double;
  }
  return (10 - (sum % 10)) % 10;
}

/** Appends the Luhn check digit to a digits-only body. */
export function completeLuhn(body: string): string {
  return body + String(luhnCheckDigit(body));
}

/** Validates a card-like number (spaces and dashes are ignored). */
export function isValidLuhn(value: string): boolean {
  const digits = value.replace(/[\s-]/g, '');
  if (!/^\d{12,19}$/.test(digits)) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let digit = digits.charCodeAt(i) - 48;
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    double = !double;
  }
  return sum % 10 === 0;
}

// ---- VIN (ISO 3779) ----
const VIN_TRANSLITERATION: Readonly<Record<string, number>> = {
  A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, J: 1, K: 2, L: 3, M: 4, N: 5,
  P: 7, R: 9, S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9,
};
const VIN_WEIGHTS = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2] as const;
export const VIN_CHARS = 'ABCDEFGHJKLMNPRSTUVWXYZ0123456789';

/** Computes the check character (position 9) for a 17-character VIN whose 9th char is a placeholder. */
export function vinCheckDigit(vin: string): string | null {
  const upper = vin.toUpperCase();
  if (upper.length !== 17 || /[IOQ]/.test(upper) || !/^[A-HJ-NPR-Z0-9]{17}$/.test(upper)) return null;
  let sum = 0;
  for (let i = 0; i < 17; i++) {
    if (i === 8) continue;
    const ch = upper[i] ?? '';
    const value = ch >= '0' && ch <= '9' ? ch.charCodeAt(0) - 48 : VIN_TRANSLITERATION[ch];
    if (value === undefined) return null;
    sum += value * (VIN_WEIGHTS[i] ?? 0);
  }
  const mod = sum % 11;
  return mod === 10 ? 'X' : String(mod);
}

/** True when the 17-character VIN has a valid ISO 3779 check character in position 9. */
export function isValidVin(value: string): boolean {
  const upper = value.toUpperCase();
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(upper)) return false;
  const check = vinCheckDigit(upper);
  return check !== null && check === upper[8];
}

// ---- IBAN (mod 97) ----
function mod97(numeric: string): number {
  let remainder = 0;
  for (let i = 0; i < numeric.length; i++) {
    remainder = (remainder * 10 + (numeric.charCodeAt(i) - 48)) % 97;
  }
  return remainder;
}

function ibanToNumeric(iban: string): string {
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let out = '';
  for (const ch of rearranged.toUpperCase()) {
    if (ch >= '0' && ch <= '9') out += ch;
    else out += String(ch.charCodeAt(0) - 55);
  }
  return out;
}

/** Two check digits that make a BBAN valid for the given country code. */
export function ibanCheckDigits(countryCode: string, bban: string): string {
  const rearranged = `${bban.toUpperCase()}${countryCode.toUpperCase()}00`;
  let numeric = '';
  for (const ch of rearranged) {
    if (ch >= '0' && ch <= '9') numeric += ch;
    else numeric += String(ch.charCodeAt(0) - 55);
  }
  return String(98 - mod97(numeric)).padStart(2, '0');
}

/** Builds a full IBAN with valid check digits from a country code and BBAN. */
export function buildIban(countryCode: string, bban: string): string {
  return `${countryCode.toUpperCase()}${ibanCheckDigits(countryCode, bban)}${bban.toUpperCase()}`;
}

/** Validates IBAN structure and mod-97 checksum. */
export function isValidIban(value: string): boolean {
  const compact = value.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(compact)) return false;
  return mod97(ibanToNumeric(compact)) === 1;
}

// ---- SWIFT / BIC ----
export function isValidSwift(value: string): boolean {
  const compact = value.replace(/\s+/g, '').toUpperCase();
  return /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(compact);
}

// ---- US ABA routing number (9 digits) ----
export function routingCheckDigit(first8: string): number | null {
  if (!/^\d{8}$/.test(first8)) return null;
  const d = (i: number): number => first8.charCodeAt(i) - 48;
  const sum = 3 * (d(0) + d(3) + d(6)) + 7 * (d(1) + d(4) + d(7)) + (d(2) + d(5));
  return (10 - (sum % 10)) % 10;
}

export function completeRouting(first8: string): string | null {
  const check = routingCheckDigit(first8);
  return check === null ? null : first8 + String(check);
}

export function isValidRouting(value: string): boolean {
  if (!/^\d{9}$/.test(value)) return false;
  const first8 = value.slice(0, 8);
  const d = (i: number): number => first8.charCodeAt(i) - 48;
  const sum = 3 * (d(0) + d(3) + d(6)) + 7 * (d(1) + d(4) + d(7)) + (d(2) + d(5)) + (value.charCodeAt(8) - 48);
  return sum % 10 === 0;
}

// ---- US SSN (format only; synthetic values) ----
export function isValidSsnFormat(value: string): boolean {
  if (!/^\d{3}-\d{2}-\d{4}$/.test(value)) return false;
  const area = Number(value.slice(0, 3));
  const group = Number(value.slice(4, 6));
  const serial = Number(value.slice(7, 11));
  if (area === 0 || area === 666 || area >= 900) return false;
  return group !== 0 && serial !== 0;
}

// ---- UK National Insurance number (format only; synthetic values) ----
const NINO_EXCLUDED_FIRST = new Set(['D', 'F', 'I', 'Q', 'U', 'V']);
const NINO_EXCLUDED_SECOND = new Set(['D', 'F', 'I', 'Q', 'U', 'V', 'O']);
const NINO_PREFIXES = ['AB', 'CE', 'EH', 'GJ', 'JX', 'KP', 'MN', 'PR', 'SW', 'YZ'] as const;

export function isValidUkNino(value: string): boolean {
  const compact = value.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{6}[A-D]$/.test(compact)) return false;
  const first = compact[0] ?? '';
  const second = compact[1] ?? '';
  return !NINO_EXCLUDED_FIRST.has(first) && !NINO_EXCLUDED_SECOND.has(second) && NINO_PREFIXES.includes((first + second) as (typeof NINO_PREFIXES)[number]);
}

export { NINO_PREFIXES };

// ---- US phone (reserved 555-01xx range) ----
export function isValidUsPhone(value: string): boolean {
  const digits = value.replace(/[^\d+]/g, '');
  return /^\+1\d{10}$/.test(digits);
}

// ---- US passport (9 digits) ----
export function isValidUsPassport(value: string): boolean {
  return /^\d{9}$/.test(value);
}
