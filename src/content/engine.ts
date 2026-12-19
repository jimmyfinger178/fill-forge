// Fill engine: discovery -> guards -> classification -> planning -> strategies -> report.
// Every field is processed in isolation; nothing is thrown out of fillPage().
import { buildPlan } from '../core/plan/plan';
import type { CoreCatalog } from '../core/catalog';
import type { Registry } from '../core/registry';
import type { FillCounts, FillReport, FieldReport, ReasonCode } from '../shared/result';
import { countStatuses } from '../shared/result';
import { discoverFields, type DiscoveryOptions } from './discover';
import { mountBadge, type OverlayController } from './overlay';
import type { Candidate } from './model';
import { findStrategy } from './strategies/index';
import type { FillOutcome, FillStrategy } from './strategy';
import { ok, skipped, unknown } from './strategy';

export interface EngineTimeouts {
  /** Whole-run budget in milliseconds. */
  totalMs: number;
  /** Budget reserved for one ARIA combobox interaction (also bounded by the run budget). */
  comboboxMs: number;
}

export const DEFAULT_ENGINE_TIMEOUTS: EngineTimeouts = { totalMs: 12_000, comboboxMs: 4_000 };

export interface FillPageRequest {
  doc: Document;
  hostname: string;
  catalog: CoreCatalog;
  strategies: Registry<FillStrategy>;
  profileId: string;
  seed: string;
  /** True only after the user explicitly confirmed this domain. */
  isDomainConfirmed: (hostname: string) => boolean;
  now?: () => number;
  timeouts?: Partial<EngineTimeouts>;
  discovery?: DiscoveryOptions;
  /** Skip mounting the on-page badge (unit tests). */
  silent?: boolean;
}

class StrategyTimeout extends Error {}

function remaining(now: () => number, deadlineAt: number): number {
  return deadlineAt - now();
}

/** Hard upper bound for any strategy, even a buggy one that never resolves. */
function withTimeout<T>(promise: Promise<T>, ms: number, _label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new StrategyTimeout('strategy timeout'));
    }, Math.max(0, ms));
    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

function fieldReport(candidate: Candidate, dataType: string | null, outcome: FillOutcome): FieldReport {
  const base: FieldReport = {
    fieldKey: candidate.key,
    label: candidate.label,
    dataType,
    status: outcome.status,
    reason: outcome.reason,
    frame: candidate.frame,
  };
  return outcome.detail !== undefined ? { ...base, detail: outcome.detail } : base;
}

function guardToOutcome(candidate: Candidate): FillOutcome {
  const reason: ReasonCode = candidate.guard ?? 'unknown_error';
  return skipped(reason, candidate.detail ?? undefined);
}

export async function fillPage(request: FillPageRequest): Promise<FillReport> {
  const now = request.now ?? (() => Date.now());
  const startedAt = now();
  const timeouts: EngineTimeouts = { ...DEFAULT_ENGINE_TIMEOUTS, ...request.timeouts };
  const deadlineAt = startedAt + Math.max(0, timeouts.totalMs);
  let indicator: OverlayController | null = null;
  let indicatorShown = false;
  const fields: FieldReport[] = [];

  const profile = request.catalog.profiles.get(request.profileId);
  const profileTitle = profile?.title ?? '';

  try {
    if (!request.isDomainConfirmed(request.hostname)) {
      return {
        version: 1, hostname: request.hostname, profileId: request.profileId, profileTitle, seed: request.seed,
        startedAt, durationMs: now() - startedAt, counts: { filled: 0, skipped: 0, unknown: 0 }, fields: [], indicatorShown: false,
      };
    }

    // 1. Discovery (never throws).
    const discovery = discoverFields(request.doc, request.discovery);

    // 2. Planning for the whole set. Plan keys follow the candidate order.
    let plan;
    try {
      plan = buildPlan(request.catalog, request.profileId, request.seed, discovery.candidates.map((c) => c.descriptor), {
        now: startedAt,
      });
    } catch {
      plan = null;
    }

    // 3. Show the visible test-data indicator before touching anything.
    if (!request.silent) {
      try {
        indicator = mountBadge(request.doc, 'ТЕСТОВЫЕ ДАННЫЕ · FillForge — заполнение…');
        indicatorShown = true;
      } catch {
        indicatorShown = false;
      }
    }

    // 4. Per-field processing with individual error handling.
    for (let i = 0; i < discovery.candidates.length; i++) {
      const candidate = discovery.candidates[i];
      if (!candidate) continue;
      const planned = plan?.fields[i] ?? null;
      const dataType = planned?.dataType ?? null;

      try {
        if (candidate.guard !== null) {
          fields.push(fieldReport(candidate, dataType, guardToOutcome(candidate)));
          continue;
        }
        if (!planned || dataType === null) {
          fields.push(fieldReport(candidate, null, skipped('unclassified')));
          continue;
        }
        const strategy = findStrategy(request.strategies, candidate, dataType);
        if (!strategy) {
          fields.push(fieldReport(candidate, dataType, skipped('unsupported_control')));
          continue;
        }
        if (planned?.skipReason === 'profile_missing') {
          fields.push(fieldReport(candidate, dataType, skipped('profile_missing')));
          continue;
        }
        if (now() >= deadlineAt) {
          fields.push(fieldReport(candidate, dataType, unknown('deadline_exceeded')));
          continue;
        }
        const ctx = {
          candidate,
          dataType,
          generated: planned.generated,
          checked: planned.checked,
          ...(planned.choiceKind !== undefined ? { choiceKind: planned.choiceKind } : {}),
          ...(planned.titleFromPersona !== undefined ? { titleFromPersona: planned.titleFromPersona } : {}),
          seed: request.seed,
          profileId: request.profileId,
          deadlineAt: strategy.id === 'aria-combobox' ? Math.min(deadlineAt, now() + timeouts.comboboxMs) : deadlineAt,
          now,
        };
        let outcome: FillOutcome;
        try {
          outcome = await withTimeout(strategy.fill(ctx), timeouts.totalMs + 500, 'strategy');
        } catch (error) {
          if (error instanceof StrategyTimeout) {
            outcome = unknown(remaining(now, deadlineAt) <= 0 ? 'deadline_exceeded' : 'widget_timeout');
          } else {
            outcome = unknown('unknown_error', error instanceof Error ? error.message : undefined);
          }
        }
        fields.push(fieldReport(candidate, dataType, outcome));
      } catch (error) {
        fields.push(fieldReport(candidate, dataType, unknown('unknown_error', error instanceof Error ? error.message : undefined)));
      }
    }
  } catch (error) {
    // Absolute last resort: an empty-but-honest report, still typed.
    const fallback: FieldReport = { fieldKey: 'engine', label: 'Движок заполнения', dataType: null, status: 'unknown', reason: 'unknown_error', frame: 'top' };
    if (error instanceof Error && error.message) fallback.detail = error.message;
    fields.push(fallback);
  } finally {
    if (indicator) {
      try {
        // Keep a neutral test-data badge on the page after filling (visible mode indication).
        indicator.setBadge('ТЕСТОВЫЕ ДАННЫЕ · FillForge');
      } catch {
        // ignore
      }
    }
  }

  const counts: FillCounts = countStatuses(fields);
  const report: FillReport = {
    version: 1,
    hostname: request.hostname,
    profileId: request.profileId,
    profileTitle,
    seed: request.seed,
    startedAt,
    durationMs: Math.max(0, now() - startedAt),
    counts,
    fields,
    indicatorShown,
  };
  return report;
}

export { ok, skipped, unknown };
