// Local report export: JSON and CSV are built in memory and saved with Blob + a[download].
// No network, no chrome.downloads. Reports never contain field values; the export whitelists
// metadata fields explicitly and applies CSV formula-injection protection.
//
// SECURITY-ALLOWLIST: Blob and URL.createObjectURL are allowed in this module only.
import type { FieldReport, FillReport, FillStatus, ReasonCode } from '../shared/result';
import { REASON_TEXT } from '../shared/reasons.ru';

export const REPORT_EXPORT_FORMAT = 'fillforge.report/v1';
export type ReportExportFormat = 'json' | 'csv';

export const CSV_COLUMNS = ['fieldKey', 'label', 'dataType', 'status', 'reason', 'detail', 'frame', 'source'] as const;

export type DownloadResult = { ok: true; filename: string } | { ok: false; message: string };

export interface DownloadEnv {
  doc?: Document;
  createObjectURL?: (blob: Blob) => string;
  revokeObjectURL?: (url: string) => void;
  now?: () => number;
}

const STATUS_SET = new Set<string>(['filled', 'skipped', 'unknown']);

function bounded(value: unknown, maxLength: number): string {
  return typeof value === 'string' ? value.slice(0, maxLength) : '';
}

function safeReason(value: unknown): ReasonCode {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(REASON_TEXT, value) ? (value as ReasonCode) : 'unknown_error';
}

function safeStatus(value: unknown): FillStatus {
  return typeof value === 'string' && STATUS_SET.has(value) ? (value as FillStatus) : 'unknown';
}

/**
 * Whitelisted metadata-only copy of a report. Extra properties never reach the export,
 * and there are no value fields to leak: only field keys, captions, types, statuses,
 * reasons, details, frames and the rule source marker.
 */
export function sanitizeReportForExport(report: FillReport): FillReport {
  const rawFields: unknown = Array.isArray(report.fields) ? report.fields : [];
  const fields: FieldReport[] = [];
  for (const item of rawFields as unknown[]) {
    if (typeof item !== 'object' || item === null) continue;
    const raw = item as Partial<FieldReport> & Record<string, unknown>;
    const field: FieldReport = {
      fieldKey: bounded(raw.fieldKey, 300),
      label: bounded(raw.label, 300),
      dataType: typeof raw.dataType === 'string' ? raw.dataType.slice(0, 100) : null,
      status: safeStatus(raw.status),
      reason: safeReason(raw.reason),
      frame: raw.frame === 'iframe' ? 'iframe' : 'top',
    };
    if (typeof raw.detail === 'string') {
      const detail = bounded(raw.detail, 500).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
      if (detail.length > 0) field.detail = detail;
    }
    if (raw.source === 'rule') field.source = 'rule';
    fields.push(field);
  }
  const rawCounts = (report.counts ?? {}) as Partial<FillReport['counts']>;
  const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);
  const startedAt = typeof report.startedAt === 'number' && Number.isFinite(report.startedAt) ? Math.floor(report.startedAt) : 0;
  return {
    version: 1,
    hostname: bounded(report.hostname, 253),
    profileId: bounded(report.profileId, 100),
    profileTitle: bounded(report.profileTitle, 200),
    seed: bounded(report.seed, 64),
    startedAt,
    durationMs: count(report.durationMs),
    counts: { filled: count(rawCounts.filled), skipped: count(rawCounts.skipped), unknown: count(rawCounts.unknown) },
    fields,
    indicatorShown: report.indicatorShown === true,
  };
}

/** Serializes a report as pretty JSON of the "fillforge.report/v1" envelope. */
export function reportToJson(report: FillReport, nowMs: number = Date.now()): string {
  const clean = sanitizeReportForExport(report);
  const exportedAt = new Date(nowMs);
  const stamp = Number.isNaN(exportedAt.getTime()) ? new Date(0) : exportedAt;
  return JSON.stringify({ format: REPORT_EXPORT_FORMAT, exportedAt: stamp.toISOString(), report: clean }, null, 2) + '\n';
}

/**
 * Defuses spreadsheet formula injection: text cells starting with = + - @ or a control
 * tab/CR get a leading apostrophe so Excel/Sheets treat them as plain text.
 */
export function defuseCsvCell(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function csvCell(value: string): string {
  const safe = defuseCsvCell(value);
  // Always quote: protects commas, quotes and line breaks regardless of locale.
  return `"${safe.replace(/"/g, '""')}"`;
}

/** Serializes a report as RFC 4180-style CSV with the fixed metadata column set (CRLF). */
export function reportToCsv(report: FillReport): string {
  const clean = sanitizeReportForExport(report);
  const lines: string[] = [CSV_COLUMNS.join(',')];
  for (const field of clean.fields) {
    const cells: string[] = [field.fieldKey, field.label, field.dataType ?? '', field.status, field.reason, field.detail ?? '', field.frame, field.source ?? ''];
    lines.push(cells.map(csvCell).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** UTC timestamp suffix for exported file names: YYYYMMDD-HHMMSS. */
export function fileTimestamp(ms: number): string {
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return 'file';
  return `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}-${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}`;
}

/** Reduces a hostname to safe filename characters (never contains paths or queries). */
export function safeHostForFilename(hostname: string): string {
  return bounded(hostname, 253).toLowerCase().replace(/[^a-z0-9.-]/g, '').replace(/^[.-]+|[.-]+$/g, '').slice(0, 60) || 'site';
}

/** Builds the download filename; the hostname is reduced to safe filename characters. */
export function reportFilename(report: FillReport, format: ReportExportFormat, nowMs: number = Date.now()): string {
  return `fillforge-report-${safeHostForFilename(report.hostname)}-${fileTimestamp(nowMs)}.${format}`;
}

/** Saves text locally through a Blob URL and a programmatic anchor click. */
export function downloadTextFile(filename: string, text: string, mime: string, env: DownloadEnv = {}): DownloadResult {
  try {
    const doc = env.doc ?? (typeof document !== 'undefined' ? document : undefined);
    const createObjectURL = env.createObjectURL ?? (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' ? URL.createObjectURL.bind(URL) : undefined);
    const revokeObjectURL = env.revokeObjectURL ?? (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function' ? URL.revokeObjectURL.bind(URL) : undefined);
    if (!doc || !doc.body || !createObjectURL) {
      return { ok: false, message: 'Не удалось сохранить файл в этом окружении.' };
    }
    const blob = new Blob([text], { type: mime });
    const url = createObjectURL(blob);
    try {
      const anchor = doc.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      anchor.rel = 'noopener';
      anchor.style.display = 'none';
      doc.body.append(anchor);
      anchor.click();
      anchor.remove();
    } finally {
      if (revokeObjectURL) revokeObjectURL(url);
    }
    return { ok: true, filename };
  } catch {
    return { ok: false, message: 'Не удалось сохранить файл. Попробуйте ещё раз.' };
  }
}

/**
 * Saves the report locally through a temporary Blob URL and a programmatic anchor click.
 * Never touches the network and never uses chrome.downloads.
 */
export function downloadReport(report: FillReport, format: ReportExportFormat, env: DownloadEnv = {}): DownloadResult {
  try {
    const at = env.now ? env.now() : Date.now();
    const filename = reportFilename(report, format, at);
    const text = format === 'csv' ? '\uFEFF' + reportToCsv(report) : reportToJson(report, at);
    const mime = format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8';
    const result = downloadTextFile(filename, text, mime, env);
    return result.ok ? result : { ok: false, message: 'Не удалось сохранить файл отчёта. Попробуйте ещё раз.' };
  } catch {
    return { ok: false, message: 'Не удалось сохранить файл отчёта. Попробуйте ещё раз.' };
  }
}
