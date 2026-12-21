// Message protocol between popup, service worker and content script.
import type { FillReport, UserErrorCode } from './result';

export const PROTOCOL_VERSION = 1;

export interface PingRequest {
  type: 'ff:ping';
}

export interface FillRequest {
  type: 'ff:fill';
  profileId: string;
  seed: string;
  /**
   * popup: the popup UI already confirmed the domain, an unconfirmed domain is an error.
   * menu:  started from the context menu; the content script shows an on-page confirmation.
   */
  origin: 'popup' | 'menu';
}

/**
 * Starts the on-page field picker. The content script answers immediately; the user then
 * clicks a field on the page and saves the rule from the picker panel (the popup closes
 * as soon as the user interacts with the page).
 */
export interface PickRequest {
  type: 'ff:pick';
}

/** Dry-run: classify and plan without writing to the page or reading field values. */
export interface PreviewRequest {
  type: 'ff:preview';
  profileId: string;
  seed: string;
}

/** Clears only the fields written by the last fill on the current page. */
export interface ClearRequest {
  type: 'ff:clear';
}

export type ContentRequest = PingRequest | FillRequest | PickRequest | PreviewRequest | ClearRequest;

export type ContentResponse =
  | { ok: true; kind: 'pong'; hostname: string; version: string }
  | { ok: true; kind: 'fill'; report: FillReport }
  | { ok: true; kind: 'pending'; message: string }
  | { ok: true; kind: 'pick'; message: string }
  | { ok: true; kind: 'cleared'; cleared: number; total: number; message: string }
  | { ok: false; kind: 'error'; code: UserErrorCode; message: string };

/** Sent by the content script to the service worker after a fill (updates badge + session report). */
export interface ReportNotification {
  type: 'ff:report';
  report: FillReport;
}

/** Sent by the content script to the service worker when a domain was confirmed on the page. */
export interface ConfirmedNotification {
  type: 'ff:confirmed';
  hostname: string;
}

export type RuntimeNotification = ReportNotification | ConfirmedNotification;

export function isFillReportLike(value: unknown): value is FillReport {
  if (typeof value !== 'object' || value === null) return false;
  const report = value as Partial<FillReport>;
  return (
    report.version === 1 &&
    typeof report.hostname === 'string' &&
    typeof report.profileId === 'string' &&
    typeof report.profileTitle === 'string' &&
    typeof report.seed === 'string' &&
    typeof report.startedAt === 'number' &&
    typeof report.durationMs === 'number' &&
    typeof report.indicatorShown === 'boolean' &&
    Array.isArray(report.fields) &&
    typeof report.counts === 'object' &&
    report.counts !== null
  );
}

export function isContentRequest(value: unknown): value is ContentRequest {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as { type?: unknown; profileId?: unknown; seed?: unknown; origin?: unknown };
  if (candidate.type === 'ff:ping') return true;
  if (candidate.type === 'ff:pick') return true;
  if (candidate.type === 'ff:clear') return true;
  if (candidate.type === 'ff:preview') {
    return typeof candidate.profileId === 'string' && typeof candidate.seed === 'string';
  }
  if (candidate.type === 'ff:fill') {
    return (
      typeof candidate.profileId === 'string' &&
      typeof candidate.seed === 'string' &&
      (candidate.origin === 'popup' || candidate.origin === 'menu')
    );
  }
  return false;
}

export function isRuntimeNotification(value: unknown): value is RuntimeNotification {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as { type?: unknown; hostname?: unknown; report?: unknown };
  if (candidate.type === 'ff:confirmed') return typeof candidate.hostname === 'string';
  if (candidate.type === 'ff:report') return isFillReportLike(candidate.report);
  return false;
}

export function isContentResponse(value: unknown): value is ContentResponse {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as { ok?: unknown; kind?: unknown };
  if (candidate.ok === true) {
    return candidate.kind === 'pong' || candidate.kind === 'fill' || candidate.kind === 'pending' || candidate.kind === 'pick' || candidate.kind === 'cleared';
  }
  if (candidate.ok === false) return candidate.kind === 'error';
  return false;
}
