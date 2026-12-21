// Rule set exchange format "dummydeck.rules/v1": deterministic serialization for export
// and strict parsing for import. Pure and DOM-free.
// Fixed rule values belong to the exported file (it is the user's own data), but they are
// never logged, placed into error messages or rendered in the UI.
import { compactText } from '../../shared/text';
import {
  DEFAULT_RULE_SET_ID,
  RULE_SET_ID_RE,
  RULE_SET_NAME_MAX_LENGTH,
  RULE_VALUE_MAX_LENGTH,
  sanitizeFieldRule,
  type FieldRule,
} from './model';

export const RULES_FILE_FORMAT = 'dummydeck.rules/v1';
/** Legacy format marker written by FillForge <= 0.3.0; accepted on import only. */
export const LEGACY_RULES_FILE_FORMAT = 'fillforge.rules/v1';
export const DEFAULT_RULE_SET_NAME = 'Набор по умолчанию';
/** Upper bound for pasted/uploaded exchange text, in characters. */
export const RULES_FILE_MAX_LENGTH = 5_000_000;

export interface RuleSetFileData {
  /** 'default' for the always-present default set, otherwise a named set id. */
  id: string;
  name: string;
  rules: FieldRule[];
}

export interface RuleSetFile {
  format: typeof RULES_FILE_FORMAT;
  exportedAt: number;
  /** Hostname the set was exported from ('' when an imported file omits it). */
  hostname: string;
  ruleSet: RuleSetFileData;
}

export type ParseRuleSetFileResult = { ok: true; file: RuleSetFile } | { ok: false; message: string };

export interface ParseRuleSetFileOptions {
  /** Catalog check: generator rules referencing unknown generators are rejected. */
  isKnownGenerator?: (id: string) => boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Normalizes and validates a hostname stored in an exchange file. */
export function normalizeFileHostname(raw: string): string | null {
  const host = raw.trim().toLowerCase();
  if (host.length === 0 || host.length > 253) return null;
  if (host === 'file') return host;
  if (!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(host)) return null;
  if (host.includes('..')) return null;
  return host;
}

/**
 * Compacts a rule set name for the UI. Returns an empty string when nothing is left and
 * truncates to RULE_SET_NAME_MAX_LENGTH; callers that validate check the raw length first.
 */
export function normalizeRuleSetName(raw: string): string {
  return compactText(raw, RULE_SET_NAME_MAX_LENGTH);
}

/** True when a compacted name is non-empty and fits the limit. */
export function isValidRuleSetName(raw: string): boolean {
  const cleaned = compactText(raw, RULE_SET_NAME_MAX_LENGTH + 1);
  return cleaned.length > 0 && cleaned.length <= RULE_SET_NAME_MAX_LENGTH;
}

/** Copies a rule with only the known fields (unknown keys never reach an export). */
export function copyRuleForExport(rule: FieldRule): FieldRule {
  const base = {
    fieldKey: rule.fieldKey,
    ...(rule.selector !== undefined ? { selector: rule.selector } : {}),
    label: rule.label,
    enabled: rule.enabled,
  };
  // Destructuring keeps the whitelist explicit: only known rule properties are copied.
  const { mode, generatorId, value } = rule;
  if (mode === 'generator') return { ...base, mode: 'generator', generatorId: generatorId ?? '' };
  return { ...base, mode: 'fixed', value: value ?? '' };
}

/** Builds the file data for the default set (named = null) or for a named set. */
export function ruleSetFileData(named: { id: string; name: string; rules: readonly FieldRule[] } | null, defaultRules: readonly FieldRule[]): RuleSetFileData {
  if (named) return { id: named.id, name: named.name, rules: named.rules.map(copyRuleForExport) };
  return { id: DEFAULT_RULE_SET_ID, name: DEFAULT_RULE_SET_NAME, rules: defaultRules.map(copyRuleForExport) };
}

/** Serializes one rule set into the "dummydeck.rules/v1" document text. */
export function serializeRuleSetFile(data: RuleSetFileData, hostname: string, exportedAt: number = Date.now()): string {
  const file: RuleSetFile = {
    format: RULES_FILE_FORMAT,
    exportedAt: Math.max(0, Math.floor(Number.isFinite(exportedAt) ? exportedAt : 0)),
    hostname: normalizeFileHostname(hostname) ?? '',
    ruleSet: { id: data.id, name: data.name, rules: data.rules.map(copyRuleForExport) },
  };
  return JSON.stringify(file, null, 2) + '\n';
}

function parseError(message: string): { ok: false; message: string } {
  return { ok: false, message };
}

/**
 * Strictly parses exchange text: the format marker, set identity and name, and every rule
 * are validated. Unknown keys are discarded; any malformed rule rejects the whole file with
 * a readable message that never echoes rule values. Never throws.
 */
export function parseRuleSetFile(rawText: string, options: ParseRuleSetFileOptions = {}): ParseRuleSetFileResult {
  if (typeof rawText !== 'string') return parseError('Вставьте JSON набора правил.');
  const text = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText;
  if (text.trim().length === 0) return parseError('Вставьте JSON набора правил.');
  if (text.length > RULES_FILE_MAX_LENGTH) return parseError(`Файл слишком большой: допустимо не более ${RULES_FILE_MAX_LENGTH} символов.`);

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return parseError('Не удалось разобрать JSON: проверьте синтаксис файла.');
  }
  if (!isRecord(raw)) return parseError(`Ожидается JSON-объект формата ${RULES_FILE_FORMAT}.`);
  if (raw['format'] !== RULES_FILE_FORMAT && raw['format'] !== LEGACY_RULES_FILE_FORMAT) {
    return parseError(`Неизвестный формат файла. Ожидается «${RULES_FILE_FORMAT}».`);
  }

  let hostname = '';
  const rawHost = raw['hostname'];
  if (rawHost !== undefined) {
    if (typeof rawHost !== 'string') return parseError('Некорректный домен в файле (hostname).');
    const host = normalizeFileHostname(rawHost);
    if (host === null) return parseError('Некорректный домен в файле (hostname).');
    hostname = host;
  }

  let exportedAt = 0;
  const rawExportedAt = raw['exportedAt'];
  if (rawExportedAt !== undefined) {
    if (typeof rawExportedAt !== 'number' || !Number.isFinite(rawExportedAt) || rawExportedAt < 0) {
      return parseError('Некорректная дата экспорта в файле (exportedAt).');
    }
    exportedAt = Math.floor(rawExportedAt);
  }

  const rawSet = raw['ruleSet'];
  if (!isRecord(rawSet)) return parseError('В файле нет описания набора правил (ruleSet).');

  const rawId = rawSet['id'];
  if (typeof rawId !== 'string') return parseError('Не указан идентификатор набора правил (id).');
  if (rawId !== DEFAULT_RULE_SET_ID && !RULE_SET_ID_RE.test(rawId)) {
    return parseError('Некорректный идентификатор набора правил (id): допустимы латинские буквы, цифры, «_» и «-», до 40 символов.');
  }

  const rawName = rawSet['name'];
  if (typeof rawName !== 'string') return parseError('Не указано имя набора правил (name).');
  const name = compactText(rawName, RULE_SET_NAME_MAX_LENGTH + 1);
  if (name.length === 0) return parseError('Имя набора правил (name) пустое.');
  if (name.length > RULE_SET_NAME_MAX_LENGTH) {
    return parseError(`Имя набора правил (name) длиннее ${RULE_SET_NAME_MAX_LENGTH} символов.`);
  }

  const rawRules = rawSet['rules'];
  if (!Array.isArray(rawRules)) return parseError('Список правил (rules) должен быть массивом.');

  const isKnownGenerator = options.isKnownGenerator;
  const sanitizeOptions = isKnownGenerator
    ? { strict: true, isKnownGenerator }
    : { strict: true };
  const rules: FieldRule[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < rawRules.length; index++) {
    const rawRule: unknown = rawRules[index];
    const number = index + 1;
    if (!isRecord(rawRule)) return parseError(`Правило №${number}: ожидается объект.`);
    if (rawRule['mode'] === 'fixed') {
      const rawValue = rawRule['value'];
      if (typeof rawValue !== 'string') return parseError(`Правило №${number}: не указано фиксированное значение (value).`);
      if (rawValue.length > RULE_VALUE_MAX_LENGTH) {
        return parseError(`Правило №${number}: значение длиннее ${RULE_VALUE_MAX_LENGTH} символов.`);
      }
    }
    if (rawRule['mode'] === 'generator' && isKnownGenerator) {
      const rawGenerator = rawRule['generatorId'];
      if (typeof rawGenerator !== 'string' || rawGenerator.trim().length === 0) {
        return parseError(`Правило №${number}: не указан генератор (generatorId).`);
      }
      const generatorId = rawGenerator.trim();
      if (!isKnownGenerator(generatorId)) {
        return parseError(`Правило №${number}: неизвестный генератор «${compactText(generatorId, 60)}».`);
      }
    }
    const rule = sanitizeFieldRule(rawRule, sanitizeOptions);
    if (!rule) return parseError(`Правило №${number}: некорректный формат или недопустимая длина полей.`);
    if (seen.has(rule.fieldKey)) return parseError(`Правило №${number}: повторяющийся fieldKey.`);
    seen.add(rule.fieldKey);
    rules.push(rule);
  }

  return {
    ok: true,
    file: {
      format: RULES_FILE_FORMAT,
      exportedAt,
      hostname,
      ruleSet: { id: rawId, name, rules },
    },
  };
}

/**
 * Merges imported rules into existing ones: a rule with the same fieldKey replaces the
 * existing rule in place, new rules are appended in import order. Inputs are not mutated.
 */
export function mergeRuleLists(existing: readonly FieldRule[], incoming: readonly FieldRule[]): FieldRule[] {
  const incomingByKey = new Map<string, FieldRule>();
  for (const rule of incoming) incomingByKey.set(rule.fieldKey, rule);
  const out: FieldRule[] = [];
  const used = new Set<string>();
  for (const rule of existing) {
    const replacement = incomingByKey.get(rule.fieldKey);
    if (replacement) {
      if (!used.has(rule.fieldKey)) out.push({ ...replacement });
      used.add(rule.fieldKey);
    } else {
      out.push({ ...rule });
    }
  }
  for (const rule of incoming) {
    if (used.has(rule.fieldKey)) continue;
    used.add(rule.fieldKey);
    out.push({ ...rule });
  }
  return out;
}
