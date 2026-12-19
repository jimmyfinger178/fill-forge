// Popup state. All page-provided strings are rendered with textContent only.
import type { FieldRule, RuleSet } from '../core/rules/model';
import type { AccessState } from '../pro/license';
import type { FillCounts, FillReport, UserErrorCode } from '../shared/result';
import type { LicenseView } from './license-view';

export type RulesImportMode = 'merge' | 'replace';

export interface PopupMessage {
  tone: 'ok' | 'error';
  text: string;
}

export interface ProfileView {
  id: string;
  title: string;
  description: string;
}

export interface PopupState {
  /** Active tab info. */
  hostname: string | null;
  restricted: boolean;
  confirmed: boolean;
  profiles: ProfileView[];
  selectedProfileId: string;
  seed: string;
  seedEdited: boolean;
  report: FillReport | null;
  sessionReport: FillReport | null;
  busy: boolean;
  /** Fatal user-facing error (storage, injection, etc.). */
  error: { code: UserErrorCode | 'seed'; message: string } | null;
  notice: string | null;
  showDomains: boolean;
  domains: { hostname: string; confirmedAt: number }[];
  /** Active user rules for the current hostname (values are never rendered in the popup). */
  rules: FieldRule[];
  showRules: boolean;
  /** Named rule sets of the current hostname (Pro); the default set is always present. */
  ruleSets: RuleSet[];
  /** Number of rules in the default set of the current hostname (shown next to its name). */
  defaultRulesCount: number;
  /** Id of the active named rule set, or null when the default set is active. */
  activeSetId: string | null;
  /** Draft for the new rule set name (kept in state so re-renders do not lose it). */
  ruleSetNameDraft: string;
  /** Named set currently being renamed inline, or null. */
  renamingSetId: string | null;
  renameDraft: string;
  /** Whether the import panel (textarea + mode) is expanded. */
  showImport: boolean;
  /** Pasted JSON for rule set import (never rendered as text, only as the textarea value). */
  importText: string;
  importMode: RulesImportMode;
  rulesMessage: PopupMessage | null;
  reportMessage: PopupMessage | null;
  /** License section view-model (null until the first refresh completes). */
  license: LicenseView | null;
  /** Current Pro access (license, demo key or local trial). Never blocks the free core. */
  access: AccessState;
  /** Draft of the license key input; never rendered as text, only as the input value. */
  licenseKeyDraft: string;
  licenseBusy: boolean;
  licenseMessage: { tone: 'ok' | 'error'; text: string } | null;
}

export function emptyCounts(): FillCounts {
  return { filled: 0, skipped: 0, unknown: 0 };
}
