// Fill strategy contract and registry.
import type { DataType, FieldDescriptor } from '../shared/fields';
import type { FillStatus, ReasonCode } from '../shared/result';
import type { Candidate } from './model';

export interface FillOutcome {
  status: FillStatus;
  reason: ReasonCode;
  detail?: string;
}

export interface StrategyContext {
  candidate: Candidate;
  dataType: DataType;
  /** Deterministic value generated for the field. */
  generated: string | null;
  /** Whether a checkbox should be ticked (consent fields). */
  checked: boolean | null;
  /** How a radio group is chosen: persona-linked ('persona') or a free deterministic pick ('free'). */
  choiceKind?: 'persona' | 'free';
  /** Persona salutation for title radio groups (persona-linked). */
  titleFromPersona?: string;
  /** True when the value comes from a user rule: list options must match it strictly. */
  ruleApplied?: boolean;
  /** Seed and profile for deterministic radio choices (the field stream is derived from them). */
  seed: string;
  profileId: string;
  /** Absolute timestamp (ms) after which the engine stops waiting. */
  deadlineAt: number;
  now: () => number;
}

export interface FillStrategy {
  id: string;
  supports(descriptor: FieldDescriptor, dataType: DataType): boolean;
  fill(ctx: StrategyContext): Promise<FillOutcome>;
}

export function remainingMs(ctx: Pick<StrategyContext, 'deadlineAt' | 'now'>): number {
  return Math.max(0, ctx.deadlineAt - ctx.now());
}

export function ok(detail?: string): FillOutcome {
  return detail === undefined ? { status: 'filled', reason: 'ok' } : { status: 'filled', reason: 'ok', detail };
}

export function skipped(reason: ReasonCode, detail?: string): FillOutcome {
  return detail === undefined ? { status: 'skipped', reason } : { status: 'skipped', reason, detail };
}

export function unknown(reason: ReasonCode, detail?: string): FillOutcome {
  return detail === undefined ? { status: 'unknown', reason } : { status: 'unknown', reason, detail };
}

/** Emit a synthetic Escape keydown to help a widget close itself. Best effort, never throws. */
export function pressEscape(el: Element): void {
  try {
    const view = el.ownerDocument.defaultView;
    const KeyboardCtor = view?.KeyboardEvent ?? KeyboardEvent;
    const event = new KeyboardCtor('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true, composed: true });
    el.dispatchEvent(event);
  } catch {
    // ignore
  }
}
