// Shared candidate model for the content engine.
import type { FieldDescriptor } from '../shared/fields';
import type { ReasonCode } from '../shared/result';

export interface Candidate {
  /** Stable structural key: scope + signature + occurrence index. */
  key: string;
  element: Element;
  frame: 'top' | 'iframe';
  descriptor: FieldDescriptor;
  /** Human-readable label for the report (derived from attributes/labels only). */
  label: string;
  /** Hard skip reason detected before classification; null for fillable candidates. */
  guard: ReasonCode | null;
  detail: string | null;
  /** For radio groups: every radio in the group (the representative is `element`). */
  members?: Element[];
  /** True for structural skips (CAPTCHA container, closed shadow host, unreachable frame): not a form field. */
  structural?: boolean;
}
