// User-defined field rules: model and strict sanitization.
// Pure and DOM-free: the content script matches rules to candidates, the engine applies them.
// A rule value is user data and is never written into reports, logs or overlays.
import { compactText } from '../../shared/text';

export type RuleMode = 'generator' | 'fixed';

export interface FieldRule {
  /** Stable field key produced by discovery (preferred identity). */
  fieldKey: string;
  /** CSS selector fallback: used when the field key changes after a page update. */
  selector?: string;
  /** Human-readable caption for the rules list (never a value secret). */
  label: string;
  mode: RuleMode;
  /** Generator id for `mode: 'generator'`. */
  generatorId?: string;
  /** Fixed value for `mode: 'fixed'` (up to RULE_VALUE_MAX_LENGTH characters). */
  value?: string;
  enabled: boolean;
}

export interface RuleSet {
  id: string;
  name: string;
  rules: FieldRule[];
}

export const RULE_VALUE_MAX_LENGTH = 5000;
export const RULE_LABEL_MAX_LENGTH = 120;
export const RULE_SELECTOR_MAX_LENGTH = 500;
export const RULE_FIELD_KEY_MAX_LENGTH = 200;
export const RULE_GENERATOR_ID_MAX_LENGTH = 100;
export const RULE_SET_ID_MAX_LENGTH = 40;
export const RULE_SET_NAME_MAX_LENGTH = 80;
export const DEFAULT_RULE_SET_ID = 'default';

const GENERATOR_ID_RE = /^[A-Za-z0-9_]+:[A-Za-z0-9_-]+$/;
export const RULE_SET_ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

export interface RuleSanitizeOptions {
  /** Optional catalog check: generator rules referencing unknown generators are rejected. */
  isKnownGenerator?: (id: string) => boolean;
  /** Import-style strictness: label and enabled must be present with exact types. */
  strict?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Compacts text and rejects it when it does not fit the limit (no silent truncation). */
function boundedText(raw: string, maxLength: number): string | null {
  const cleaned = compactText(raw, maxLength + 1);
  return cleaned.length > maxLength ? null : cleaned;
}

/**
 * Validates a CSS selector without collapsing its whitespace: descendant combinators and
 * attribute values may contain runs of spaces. Control characters are rejected outright.
 */
function boundedSelector(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > RULE_SELECTOR_MAX_LENGTH) return null;
  for (const ch of trimmed) {
    const code = ch.codePointAt(0) ?? 0;
    const allowedWhitespace = ch === '\n' || ch === '\t' || ch === '\r';
    if ((code < 32 && !allowedWhitespace) || code === 127) return null;
  }
  return trimmed;
}

/**
 * Validates an untrusted rule object. Unknown keys are discarded; a rule whose
 * identity, mode or payload is invalid is rejected entirely (returns null).
 */
export function sanitizeFieldRule(raw: unknown, options: RuleSanitizeOptions = {}): FieldRule | null {
  if (!isRecord(raw)) return null;
  const strict = options.strict === true;

  const rawFieldKey = raw['fieldKey'];
  if (typeof rawFieldKey !== 'string') return null;
  const fieldKey = boundedText(rawFieldKey, RULE_FIELD_KEY_MAX_LENGTH);
  if (fieldKey === null || fieldKey.length === 0) return null;

  const rawSelector = raw['selector'];
  if (strict && rawSelector !== undefined && typeof rawSelector !== 'string') return null;
  let selector: string | undefined;
  if (typeof rawSelector === 'string' && rawSelector.trim() !== '') {
    const cleaned = boundedSelector(rawSelector);
    if (cleaned === null) return null;
    selector = cleaned;
  } else if (strict && rawSelector !== undefined) {
    return null;
  }

  const rawLabel = raw['label'];
  if (strict && typeof rawLabel !== 'string') return null;
  const label = typeof rawLabel === 'string' ? compactText(rawLabel, RULE_LABEL_MAX_LENGTH) : '';

  const rawEnabled = raw['enabled'];
  if (strict && typeof rawEnabled !== 'boolean') return null;
  const enabled = typeof rawEnabled === 'boolean' ? rawEnabled : true;

  const mode = raw['mode'];
  if (mode !== 'generator' && mode !== 'fixed') return null;

  if (mode === 'generator') {
    const rawGenerator = raw['generatorId'];
    if (typeof rawGenerator !== 'string') return null;
    const generatorId = rawGenerator.trim();
    if (generatorId.length === 0 || generatorId.length > RULE_GENERATOR_ID_MAX_LENGTH) return null;
    if (!GENERATOR_ID_RE.test(generatorId)) return null;
    if (options.isKnownGenerator && !options.isKnownGenerator(generatorId)) return null;
    return { fieldKey, ...(selector !== undefined ? { selector } : {}), label, mode, generatorId, enabled };
  }

  const rawValue = raw['value'];
  if (typeof rawValue !== 'string') return null;
  if (rawValue.length > RULE_VALUE_MAX_LENGTH) return null;
  return { fieldKey, ...(selector !== undefined ? { selector } : {}), label, mode, value: rawValue, enabled };
}

/** Sanitizes a list of rules. There is no limit on the number of rules per domain. */
export function sanitizeRuleList(raw: unknown, options: RuleSanitizeOptions = {}): FieldRule[] {
  if (!Array.isArray(raw)) return [];
  const out: FieldRule[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const rule = sanitizeFieldRule(item, options);
    if (!rule || seen.has(rule.fieldKey)) continue;
    seen.add(rule.fieldKey);
    out.push(rule);
  }
  return out;
}

/** Validates a named rule set. The reserved default set id is rejected here. */
export function sanitizeRuleSet(raw: unknown, options: RuleSanitizeOptions = {}): RuleSet | null {
  if (!isRecord(raw)) return null;
  const strict = options.strict === true;
  const rawId = raw['id'];
  if (typeof rawId !== 'string' || !RULE_SET_ID_RE.test(rawId)) return null;
  const id = rawId;
  if (id === DEFAULT_RULE_SET_ID) return null;

  const rawName = raw['name'];
  if (strict && typeof rawName !== 'string') return null;
  const name = typeof rawName === 'string' ? compactText(rawName, RULE_SET_NAME_MAX_LENGTH) || 'Набор' : 'Набор';

  const rawRules = raw['rules'];
  if (strict && !Array.isArray(rawRules)) return null;
  const rules = sanitizeRuleList(rawRules, options);
  return { id, name, rules };
}

/** Sanitizes named rule sets of one domain (unique ids, default id excluded). */
export function sanitizeRuleSetList(raw: unknown, options: RuleSanitizeOptions = {}): RuleSet[] {
  if (!Array.isArray(raw)) return [];
  const out: RuleSet[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const set = sanitizeRuleSet(item, options);
    if (!set || seen.has(set.id)) continue;
    seen.add(set.id);
    out.push(set);
  }
  return out;
}

/** Rule identity for lists and conflict checks: fieldKey is the primary key. */
export function ruleIdentity(rule: Pick<FieldRule, 'fieldKey'>): string {
  return rule.fieldKey;
}
