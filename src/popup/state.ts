// Popup state. All page-provided strings are rendered with textContent only.
import type { FieldRule } from '../core/rules/model';
import type { FillCounts, FillReport, UserErrorCode } from '../shared/result';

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
}

export function emptyCounts(): FillCounts {
  return { filled: 0, skipped: 0, unknown: 0 };
}
