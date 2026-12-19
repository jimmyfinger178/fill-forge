import type { FieldDescriptor } from '../../shared/fields';
import type { Rng } from '../rng';

export type Gender = 'male' | 'female';

export interface GeneratorContext {
  field: FieldDescriptor;
  rng: Rng;
  gender: Gender;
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

/** Formats a date as DD.MM.YYYY (text date fields) or YYYY-MM-DD (input[type=date]). */
export function formatDate(day: number, month: number, year: number, field: FieldDescriptor): string {
  const dd = String(day).padStart(2, '0');
  const mm = String(month).padStart(2, '0');
  const yyyy = String(year).padStart(4, '0');
  if (field.inputType === 'date') return `${yyyy}-${mm}-${dd}`;
  return `${dd}.${mm}.${yyyy}`;
}
