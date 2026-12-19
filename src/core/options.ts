// Semantic option matching shared by the native <select> and ARIA combobox strategies.
// Pure and DOM-free: callers pass the visible option texts and optional value attributes
// (read via getAttribute, never through the `.value` property).
import type { DataType } from '../shared/fields';
import { findCountry } from './data/countries';
import { findUsState } from './data/states';

export interface OptionItem {
  /** Visible option text (textContent). */
  text: string;
  /** Explicit value attribute, if the option has one. */
  valueAttr?: string;
  /** Disabled or hidden options are never chosen. */
  disabled?: boolean;
}

export type OptionMatch =
  | { kind: 'matched'; index: number; fallback: boolean }
  | { kind: 'no_options' }
  | { kind: 'not_found' };

/**
 * Types where a wrong option is worse than an honest skip: if the profile value is not
 * offered, the field is reported as `option_not_found` instead of picking a random option.
 * Other list types (city, date, addressLevel1, addressLevel3) keep the first real option
 * as a fallback with an explicit detail note.
 */
const STRICT_TYPES: ReadonlySet<DataType> = new Set<DataType>([
  'country',
  'countryName',
  'ccExpMonth',
  'ccExpYear',
  'ccType',
  'birthDay',
  'birthMonth',
  'birthYear',
  'gender',
  'title',
]);

export function isStrictOptionType(dataType: DataType): boolean {
  return STRICT_TYPES.has(dataType);
}

/** Lower-cases, unifies ё/е and collapses whitespace. */
export function normalizeOptionText(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase().replace(/ё/g, 'е');
}

const PLACEHOLDER_EXACT: ReadonlySet<string> = new Set([
  'select', 'choose', 'pick', 'none', 'month', 'day', 'year', 'mm', 'dd', 'yy', 'yyyy',
  'mm/yy', 'mm/yyyy', 'mm/dd/yyyy', 'dd/mm/yyyy', 'mm-dd-yyyy', 'dd.mm.yyyy',
  'выберите', 'выбрать', 'укажите', 'месяц', 'день', 'год', 'нет', 'не выбрано',
  'дд', 'мм', 'гг', 'гггг', 'дд/мм/гггг', 'дд.мм.гггг',
]);

const PLACEHOLDER_PREFIX = /^(?:select|choose|pick|please\s+(?:select|choose)|выберите|выбрать|укажите|пожалуйста,?\s+выберите)(?=$|[\s:.—–-])/i;

/**
 * True for hint/placeholder options that must never be selected:
 * empty text, explicit value="", "(Select Card Type)", "Select country",
 * "Выберите город", "Month"/"Day"/"Year", "-- Select --" and similar.
 */
export function isPlaceholderOption(text: string, valueAttr?: string): boolean {
  const raw = text.replace(/\s+/g, ' ').trim();
  if (raw === '') return true;
  if (valueAttr !== undefined && valueAttr.trim() === '') return true;
  const norm = normalizeOptionText(raw);
  if (PLACEHOLDER_EXACT.has(norm) || PLACEHOLDER_EXACT.has(norm.replace(/\s*\/\s*/g, '/'))) return true;
  if (PLACEHOLDER_PREFIX.test(norm)) return true;
  // A hint fully wrapped in brackets: "(Select Card Type)", "[choose country]".
  if (/^[([].*[)\]]$/.test(norm)) return true;
  // "-- Select --", "---", "— выберите город —".
  if (/^[-–—]/.test(norm) && /[-–—]$/.test(norm) && norm.length >= 2) return true;
  if (/^\.{2,}$/.test(norm) || norm === '…') return true;
  return false;
}

interface UsableOption {
  index: number;
  text: string;
  valueAttr: string | undefined;
}

const MONTH_NAMES: Readonly<Record<string, number>> = {
  // English
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
  // Russian (nominative and genitive)
  янв: 1, январь: 1, января: 1,
  фев: 2, февр: 2, февраль: 2, февраля: 2,
  мар: 3, март: 3, марта: 3,
  апр: 4, апрель: 4, апреля: 4,
  май: 5, мая: 5,
  июн: 6, июнь: 6, июня: 6,
  июл: 7, июль: 7, июля: 7,
  авг: 8, август: 8, августа: 8,
  сен: 9, сент: 9, сентябрь: 9, сентября: 9,
  окт: 10, октябрь: 10, октября: 10,
  ноя: 11, нояб: 11, ноябрь: 11, ноября: 11,
  дек: 12, декабрь: 12, декабря: 12,
};

/** Parses a month option ("03", "3", "Mar", "March", "март", "03 - Март") into 1..12. */
export function parseMonth(input: string): number | null {
  const s = normalizeOptionText(input);
  if (s === '') return null;
  const exact = /^0?([1-9]|1[0-2])$/.exec(s);
  if (exact) return Number(exact[1]);
  const leading = /^(\d{1,2})(?=$|[\s(.,\-–—/])/.exec(s);
  if (leading) {
    const n = Number(leading[1]);
    if (n >= 1 && n <= 12) return n;
  }
  for (const word of s.split(/[^a-zа-я]+/)) {
    const month = MONTH_NAMES[word];
    if (month !== undefined) return month;
  }
  return null;
}

function matchesYear(text: string, valueAttr: string | undefined, preferred: string): boolean {
  const prefMatch = /(?:19|20)\d{2}/.exec(preferred) ?? /^\d{2}$/.exec(preferred.trim());
  if (!prefMatch) return false;
  const pref = prefMatch[0].length === 2 ? 2000 + Number(prefMatch[0]) : Number(prefMatch[0]);
  for (const raw of [text, valueAttr ?? '']) {
    const s = normalizeOptionText(raw);
    if (s === '') continue;
    const four = /(?:^|[^\d])((?:19|20)\d{2})(?=$|[^\d])/.exec(s);
    if (four) {
      if (Number(four[1]) === pref) return true;
      continue;
    }
    // Two-digit option ("27" or value="27") matches the same last two digits.
    if (/^\d{2}$/.test(s) && Number(s) === pref % 100) return true;
  }
  return false;
}

/** Parses a day-of-month option ("07", "7", "07 (Mon)", "1st") into 1..31. */
export function parseDay(input: string): number | null {
  const s = normalizeOptionText(input);
  if (s === '') return null;
  const leading = /^0?([1-9]|[12]\d|3[01])(?=$|[\s(.,\-–—/])/.exec(s);
  if (leading) return Number(leading[1]);
  const any = /(?:^|[^\d])(0?[1-9]|[12]\d|3[01])(?=$|[^\d])/.exec(s);
  return any ? Number(any[1]) : null;
}

const CARD_BRAND_ALIASES: Readonly<Record<string, string>> = {
  visa: 'visa',
  mastercard: 'mastercard',
  'master card': 'mastercard',
  'master-card': 'mastercard',
  maestro: 'maestro',
  amex: 'amex',
  'american express': 'amex',
  americanexpress: 'amex',
  discover: 'discover',
  'diners club': 'diners',
  dinersclub: 'diners',
  diners: 'diners',
  jcb: 'jcb',
  unionpay: 'unionpay',
  'union pay': 'unionpay',
  mir: 'mir',
  мир: 'mir',
};

function brandKey(input: string): string | null {
  const cleaned = normalizeOptionText(input)
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[®™]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned === '') return null;
  const direct = CARD_BRAND_ALIASES[cleaned];
  if (direct) return direct;
  const compact = cleaned.replace(/[\s-]+/g, '');
  for (const [alias, key] of Object.entries(CARD_BRAND_ALIASES)) {
    if (alias.replace(/[\s-]+/g, '') === compact) return key;
  }
  // "Visa Debit", "MasterCard Credit": a known brand followed by a word.
  for (const [alias, key] of Object.entries(CARD_BRAND_ALIASES)) {
    if (cleaned.startsWith(`${alias} `) || cleaned.startsWith(`${alias}-`)) return key;
  }
  return null;
}

const GENDER_ALIASES: Readonly<Record<string, 'male' | 'female'>> = {
  male: 'male', m: 'male', man: 'male', men: 'male', masculine: 'male',
  мужской: 'male', муж: 'male', мужчина: 'male', м: 'male',
  female: 'female', f: 'female', woman: 'female', women: 'female', feminine: 'female',
  женский: 'female', жен: 'female', женщина: 'female', ж: 'female',
};

function genderKey(input: string): 'male' | 'female' | null {
  const cleaned = normalizeOptionText(input)
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[.\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const direct = GENDER_ALIASES[cleaned];
  if (direct) return direct;
  const first = cleaned.split(/[\s,/]+/)[0] ?? '';
  return GENDER_ALIASES[first] ?? null;
}

const TITLE_ALIASES: Readonly<Record<string, 'mr' | 'ms' | 'mrs' | 'miss'>> = {
  mr: 'mr', mister: 'mr', 'г-н': 'mr', гн: 'mr', господин: 'mr', мистер: 'mr',
  ms: 'ms', 'г-жа': 'ms', гжа: 'ms', госпожа: 'ms',
  mrs: 'mrs', missus: 'mrs', миссис: 'mrs',
  miss: 'miss', мисс: 'miss',
};

function titleKey(input: string): 'mr' | 'ms' | 'mrs' | 'miss' | null {
  const cleaned = normalizeOptionText(input)
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[.\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const direct = TITLE_ALIASES[cleaned];
  if (direct) return direct;
  const first = cleaned.split(/[\s,/]+/)[0] ?? '';
  return TITLE_ALIASES[first] ?? null;
}

/** 2 = exact semantic match, 1 = acceptable but less precise match, 0 = no match. */
function semanticScore(dataType: DataType, option: UsableOption, preferred: string): number {
  const { text, valueAttr } = option;
  switch (dataType) {
    case 'ccExpMonth':
    case 'birthMonth': {
      const want = parseMonth(preferred);
      if (want === null) return 0;
      return parseMonth(text) === want || (valueAttr !== undefined && parseMonth(valueAttr) === want) ? 2 : 0;
    }
    case 'ccExpYear':
    case 'birthYear':
      return matchesYear(text, valueAttr, preferred) ? 2 : 0;
    case 'birthDay': {
      const want = parseDay(preferred);
      if (want === null) return 0;
      return parseDay(text) === want || (valueAttr !== undefined && parseDay(valueAttr) === want) ? 2 : 0;
    }
    case 'ccType': {
      const want = brandKey(preferred);
      if (want === null) return 0;
      return brandKey(text) === want || (valueAttr !== undefined && brandKey(valueAttr) === want) ? 2 : 0;
    }
    case 'country':
    case 'countryName': {
      const want = findCountry(preferred);
      if (!want) return 0;
      const got = findCountry(text) ?? (valueAttr !== undefined ? findCountry(valueAttr) : null);
      return got?.code === want.code ? 2 : 0;
    }
    case 'gender': {
      const want = genderKey(preferred);
      if (want === null) return 0;
      return genderKey(text) === want || (valueAttr !== undefined && genderKey(valueAttr) === want) ? 2 : 0;
    }
    case 'title': {
      const want = titleKey(preferred);
      if (want === null) return 0;
      const got = titleKey(text) ?? (valueAttr !== undefined ? titleKey(valueAttr) : null);
      if (got === null) return 0;
      if (got === want) return 2;
      // "Ms." prefers an explicit "Ms" option, but "Mrs"/"Miss" is still a female title.
      return want === 'ms' && (got === 'mrs' || got === 'miss') ? 1 : 0;
    }
    default:
      return 0;
  }
}

function findSemantic(dataType: DataType, usable: readonly UsableOption[], preferred: string): UsableOption | undefined {
  let best: UsableOption | undefined;
  let bestScore = 0;
  for (const option of usable) {
    const score = semanticScore(dataType, option, preferred);
    if (score > bestScore) {
      best = option;
      bestScore = score;
      if (score === 2) break;
    }
  }
  return best;
}

/** Non-strict semantic help for addressLevel1: a US state code matches its full name and vice versa. */
function stateMatch(option: UsableOption, preferred: string): boolean {
  const want = findUsState(preferred);
  if (!want) return false;
  const fromText = findUsState(option.text);
  if (fromText?.code === want.code) return true;
  return option.valueAttr !== undefined && findUsState(option.valueAttr)?.code === want.code;
}

/** Whole-word (or whole-hyphenated-part) containment used for non-strict partial matches. */
function containsWord(text: string, word: string): boolean {
  if (word === '') return false;
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^a-zа-я0-9])${escaped}(?=$|[^a-zа-я0-9])`, 'u').test(text);
}

/**
 * Matches a profile value against list options.
 * 1. Placeholder/hint options and disabled options are never chosen.
 * 2. Exact text or value-attribute match wins.
 * 3. Strict semantic types (country, card brand, month/year/day, gender, title) accept
 *    synonyms and formats; if nothing matches they return `not_found` honestly.
 * 4. Other types accept a word-boundary partial match, then fall back to the first real
 *    option with `fallback: true`.
 */
export interface MatchOptionOptions {
  /** Rule-driven match: only a real exact/semantic/partial match is accepted, never the first usable fallback. */
  noFallback?: boolean;
}

export function matchOption(
  options: readonly OptionItem[],
  preferred: string | null,
  dataType: DataType,
  matchOptions: MatchOptionOptions = {},
): OptionMatch {
  const usable: UsableOption[] = [];
  options.forEach((option, index) => {
    if (option.disabled === true) return;
    if (isPlaceholderOption(option.text, option.valueAttr)) return;
    usable.push({
      index,
      text: normalizeOptionText(option.text),
      valueAttr: option.valueAttr !== undefined ? normalizeOptionText(option.valueAttr) : undefined,
    });
  });
  if (usable.length === 0) return { kind: 'no_options' };

  const strict = isStrictOptionType(dataType);
  const target = preferred !== null ? normalizeOptionText(preferred) : '';

  if (target !== '') {
    const exact = usable.find((o) => o.text === target || (o.valueAttr !== undefined && o.valueAttr === target));
    if (exact) return { kind: 'matched', index: exact.index, fallback: false };

    if (strict) {
      if (preferred !== null) {
        const semantic = findSemantic(dataType, usable, preferred);
        if (semantic) return { kind: 'matched', index: semantic.index, fallback: false };
      }
      return { kind: 'not_found' };
    }

    if (dataType === 'addressLevel1' && preferred !== null) {
      const state = usable.find((o) => stateMatch(o, preferred));
      if (state) return { kind: 'matched', index: state.index, fallback: false };
    }

    const firstWord = target.split(' ')[0] ?? target;
    const partial = usable.find((o) => containsWord(o.text, target) || (firstWord.length >= 3 && containsWord(o.text, firstWord)));
    if (partial) return { kind: 'matched', index: partial.index, fallback: false };
  } else if (strict || matchOptions.noFallback === true) {
    return { kind: 'not_found' };
  }

  if (matchOptions.noFallback === true) return { kind: 'not_found' };

  const first = usable[0];
  return first ? { kind: 'matched', index: first.index, fallback: true } : { kind: 'no_options' };
}
