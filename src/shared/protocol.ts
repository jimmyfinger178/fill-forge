// Message protocol between popup, service worker and content script.
import type { FillReport, UserErrorCode } from './result';

export const PROTOCOL_VERSION = 1;
export const CORE_VERSION = '0.1.0';

export interface PingRequest {
  type: 'ff:ping';
}

export interface FillRequest {
  type: 'ff:fill';
  profileId: string;
  seed: string;
}

/** Ask the content script to show the on-page confirmation overlay for a hostname. */
export interface ConfirmRequest {
  type: 'ff:confirm';
  hostname: string;
}

export type ContentRequest = PingRequest | FillRequest | ConfirmRequest;

export type ContentResponse =
  | { ok: true; kind: 'pong'; hostname: string; version: string }
  | { ok: true; kind: 'fill'; report: FillReport }
  | { ok: true; kind: 'confirm'; confirmed: boolean }
  | { ok: false; kind: 'error'; code: UserErrorCode; message: string };

/** Sent by the content script to the service worker after a fill started from the context menu. */
export interface ReportNotification {
  type: 'ff:report';
  report: FillReport;
}

export function isContentResponse(value: unknown): value is ContentResponse {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as { ok?: unknown; kind?: unknown };
  if (candidate.ok === true) return candidate.kind === 'pong' || candidate.kind === 'fill' || candidate.kind === 'confirm';
  if (candidate.ok === false) return candidate.kind === 'error';
  return false;
}

export function isContentRequest(value: unknown): value is ContentRequest {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as { type?: unknown };
  return candidate.type === 'ff:ping' || candidate.type === 'ff:fill' || candidate.type === 'ff:confirm';
}
