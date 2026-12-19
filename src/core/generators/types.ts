import type { FieldDescriptor } from '../../shared/fields';
import type { Persona } from '../persona';
import type { Rng } from '../rng';

export type Gender = 'male' | 'female';
export type Locale = 'ru-RU' | 'en-US';

export interface GeneratorContext {
  field: FieldDescriptor;
  rng: Rng;
  gender: Gender;
  /** Single persona for the valid profiles; null for edge-cases. */
  persona: Persona | null;
  /** Reference timestamp (ms) used for age and future dates. */
  now: number;
}

export interface ValueGenerator {
  id: string;
  title: string;
  /** Produces a string value for a field. Must not read anything from the page. */
  generate(ctx: GeneratorContext): string;
}

/** Cuts a generated value to fit the field's maxlength (valid profile only). */
export function fitMaxLength(value: string, field: FieldDescriptor): string {
  if (field.maxLength !== null && field.maxLength >= 0 && value.length > field.maxLength) {
    return value.slice(0, field.maxLength);
  }
  return value;
}

export const CYRILLIC_TO_LATIN: Readonly<Record<string, string>> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y',
  к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f',
  х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

export function transliterate(input: string): string {
  let out = '';
  for (const char of input.toLowerCase()) {
    out += CYRILLIC_TO_LATIN[char] ?? char;
  }
  return out;
}

export function capitalize(value: string): string {
  const first = value.charAt(0);
  return first ? first.toUpperCase() + value.slice(1) : value;
}

/** Title-cased Latin transliteration: "Александр" -> "Aleksandr". */
export function latinName(input: string): string {
  return transliterate(input)
    .split(/([\s-])/)
    .map((part) => (part === ' ' || part === '-' ? part : capitalize(part)))
    .join('');
}

/**
 * Formats a date for a field: YYYY-MM-DD for input[type=date]; DD.MM.YYYY for the RU
 * persona; MM/DD/YYYY for the EN persona.
 */
export function formatDate(day: number, month: number, year: number, field: FieldDescriptor, locale: Locale = 'ru-RU'): string {
  const dd = String(day).padStart(2, '0');
  const mm = String(month).padStart(2, '0');
  const yyyy = String(year).padStart(4, '0');
  if (field.inputType === 'date') return `${yyyy}-${mm}-${dd}`;
  if (locale === 'en-US') return `${mm}/${dd}/${yyyy}`;
  return `${dd}.${mm}.${yyyy}`;
}

/** Adds whole months to a timestamp (UTC) and returns the clamped calendar date. */
export function addMonths(now: number, months: number): { day: number; month: number; year: number } {
  const date = new Date(now);
  const total = date.getUTCMonth() + months;
  const year = date.getUTCFullYear() + Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12 + 1;
  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = Math.min(date.getUTCDate(), maxDay);
  return { day, month, year };
}

const CARD_MASK_RE = /^([0-9Xx•*#_]+)([ -])([0-9Xx•*#_]+)(?:\2([0-9Xx•*#_]+))?(?:\2([0-9Xx•*#_]+))?$/;

/**
 * Formats a card number to match the placeholder mask when the mask shows grouped
 * digits ("0000 0000 0000 0000" or "XXXX-XXXX-XXXX-XXXX") and maxlength allows the
 * separators. Digits only otherwise (the default).
 */
export function formatCardNumber(digits: string, field: FieldDescriptor): string {
  const placeholder = field.placeholder.trim();
  const match = CARD_MASK_RE.exec(placeholder);
  if (!match) return digits;
  const separator = match[2] ?? '';
  const groups = [match[1], match[3], match[4], match[5]]
    .filter((g): g is string => g !== undefined)
    .map((g) => g.length);
  if (groups.length < 3) return digits;
  const total = groups.reduce((sum, length) => sum + length, 0);
  if (total !== digits.length) return digits;
  let out = '';
  let offset = 0;
  for (const length of groups) {
    out += (out ? separator : '') + digits.slice(offset, offset + length);
    offset += length;
  }
  if (field.maxLength !== null && field.maxLength >= 0 && out.length > field.maxLength) return digits;
  return out;
}
