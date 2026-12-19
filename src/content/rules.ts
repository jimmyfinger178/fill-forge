// Matches user rules to discovered field candidates.
// Rules are matched by the stable field key first; an optional CSS selector is a
// fallback for a single candidate whose key changed after a page update.
import type { FieldRule } from '../core/rules/model';
import type { Candidate } from './model';

function selectorMatches(candidate: Candidate, selector: string): boolean {
  const elements = candidate.members && candidate.members.length > 0 ? candidate.members : [candidate.element];
  for (const el of elements) {
    try {
      if (el.matches(selector)) return true;
    } catch {
      // Invalid selector: a rule must never break filling.
      return false;
    }
  }
  return false;
}

/**
 * Resolves one rule per candidate (same index order as `candidates`).
 * Disabled rules are ignored. A selector fallback applies only when it matches exactly
 * one candidate without a key match, so a broad selector cannot mass-fill the page.
 */
export function matchRules(candidates: readonly Candidate[], rules: readonly FieldRule[]): (FieldRule | null)[] {
  const enabled = rules.filter((rule) => rule.enabled);
  const byKey = new Map<string, FieldRule>();
  for (const rule of enabled) {
    if (!byKey.has(rule.fieldKey)) byKey.set(rule.fieldKey, rule);
  }
  const result: (FieldRule | null)[] = candidates.map((candidate) => byKey.get(candidate.key) ?? null);

  for (const rule of enabled) {
    if (!rule.selector) continue;
    let matchedIndex = -1;
    let matchCount = 0;
    for (let i = 0; i < candidates.length; i++) {
      const candidate = candidates[i];
      if (!candidate) continue;
      if (selectorMatches(candidate, rule.selector)) {
        matchedIndex = i;
        matchCount++;
      }
    }
    if (matchCount !== 1 || matchedIndex < 0) continue;
    if (result[matchedIndex] === null || result[matchedIndex] === undefined) result[matchedIndex] = rule;
  }
  return result;
}
