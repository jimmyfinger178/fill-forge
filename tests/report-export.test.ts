import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CSV_COLUMNS,
  REPORT_EXPORT_FORMAT,
  defuseCsvCell,
  downloadReport,
  reportFilename,
  reportToCsv,
  reportToJson,
  sanitizeReportForExport,
} from '../src/pro/report-export';
import type { FillReport } from '../src/shared/result';

function sample(overrides: Partial<FillReport> = {}): FillReport {
  return {
    version: 1,
    hostname: 'example.test',
    profileId: 'ru-valid',
    profileTitle: 'Валидный пользователь RU',
    seed: 'seed-1',
    startedAt: 1_700_000_000_000,
    durationMs: 42,
    counts: { filled: 1, skipped: 1, unknown: 0 },
    fields: [
      { fieldKey: '0:email', label: 'Email', dataType: 'email', status: 'filled', reason: 'ok', detail: 'noted', frame: 'top', source: 'rule' },
      { fieldKey: '1:avatar', label: 'Фото, "аватар"', dataType: null, status: 'skipped', reason: 'file_input', frame: 'iframe' },
    ],
    indicatorShown: true,
    ...overrides,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('report export: sanitization and JSON', () => {
  it('whitelists metadata only and drops any extra properties (including injected values)', () => {
    const hostile = sample({
      fields: [
        {
          fieldKey: '0:email', label: 'Email', dataType: 'email', status: 'filled', reason: 'ok', frame: 'top', source: 'rule',
          // Simulated leak attempt: extra properties on a field must never survive export.
          ...({ value: 'leaked-secret@example.test', text: 'leaked-text' } as Record<string, unknown>),
        } as FillReport['fields'][number],
        { fieldKey: '1:x', label: 'X', dataType: 'weird', status: 'bogus' as never, reason: 'not_a_reason' as never, frame: 'weird' as never },
        null as never,
      ],
    });
    (hostile as unknown as Record<string, unknown>)['extra'] = 'top-level-extra';
    const clean = sanitizeReportForExport(hostile);
    const serialized = JSON.stringify(clean);
    expect(serialized).not.toContain('leaked-secret');
    expect(serialized).not.toContain('leaked-text');
    expect(serialized).not.toContain('top-level-extra');
    expect(clean.fields[0]).toEqual({ fieldKey: '0:email', label: 'Email', dataType: 'email', status: 'filled', reason: 'ok', detail: undefined, frame: 'top', source: 'rule' });
    // Unknown statuses/reasons/frames fall back to safe values.
    expect(clean.fields[1]).toEqual({ fieldKey: '1:x', label: 'X', dataType: 'weird', status: 'unknown', reason: 'unknown_error', frame: 'top' });
  });

  it('serializes a fillforge.report/v1 JSON envelope with a fixed export timestamp', () => {
    const text = reportToJson(sample(), 1_800_000_000_000);
    const parsed = JSON.parse(text) as { format: string; exportedAt: string; report: FillReport };
    expect(parsed.format).toBe(REPORT_EXPORT_FORMAT);
    expect(parsed.exportedAt).toBe('2027-01-15T08:00:00.000Z');
    expect(parsed.report).toEqual(sanitizeReportForExport(sample()));
    expect(parsed.report.fields[0]?.source).toBe('rule');
    expect(text.endsWith('\n')).toBe(true);
  });
});

describe('report export: CSV', () => {
  it('writes a header row and metadata cells with CRLF line endings', () => {
    const csv = reportToCsv(sample());
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe(CSV_COLUMNS.join(','));
    expect(lines[1]).toBe('"0:email","Email","email","filled","ok","noted","top","rule"');
    expect(lines[2]).toBe('"1:avatar","Фото, ""аватар""","","skipped","file_input","","iframe",""');
    expect(csv.endsWith('\r\n')).toBe(true);
  });

  it('defuses formula injection for every dangerous leading character', () => {
    for (const prefix of ['=', '+', '-', '@', '\t', '\r']) {
      expect(defuseCsvCell(`${prefix}SUM(A1)`)).toBe(`'${prefix}SUM(A1)`);
    }
    expect(defuseCsvCell('normal')).toBe('normal');
    expect(defuseCsvCell(' =not-leading')).toBe(' =not-leading');
    const csv = reportToCsv(sample({
      fields: [
        { fieldKey: '=HYPERLINK("http://evil")', label: '+cmd|calc', dataType: '@SUM(1)', status: 'filled', reason: 'ok', detail: '-2+3', frame: 'top' },
        { fieldKey: '\tTAB', label: '\rCR', dataType: null, status: 'skipped', reason: 'hidden', frame: 'top' },
      ],
    }));
    const rows = csv.split('\r\n');
    expect(rows[1]).toBe(`"'=HYPERLINK(""http://evil"")","'+cmd|calc","'@SUM(1)","filled","ok","'-2+3","top",""`);
    // Tabs become 'tab; CR must not create a new CSV record: it is quoted and apostrophe-prefixed.
    expect(rows[2]).toBe('"\'\tTAB","\'\rCR","","skipped","hidden","","top",""');
    expect(rows).toHaveLength(4);
    expect(csv).not.toContain(',=HYPERLINK');
  });
});

describe('report export: filenames and local download', () => {
  it('builds a safe filename from the hostname and UTC timestamp', () => {
    expect(reportFilename(sample(), 'json', 1_700_000_000_000)).toBe('fillforge-report-example.test-20231114-221320.json');
    expect(reportFilename(sample({ hostname: '../../etc/passwd' }), 'csv', 1_700_000_000_000)).toBe('fillforge-report-etcpasswd-20231114-221320.csv');
    expect(reportFilename(sample({ hostname: '' }), 'csv', 0)).toBe('fillforge-report-site-19700101-000000.csv');
  });

  it('downloads through a Blob URL and a temporary anchor, then revokes the URL', () => {
    const created: Blob[] = [];
    const createObjectURL = vi.fn((blob: Blob) => {
      created.push(blob);
      return 'blob:local/1';
    });
    const revokeObjectURL = vi.fn();
    let clicked: { download: string; href: string; rel: string; connected: boolean } | null = null;
    const originalCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
      const el = originalCreateElement(tag);
      if (tag === 'a') {
        (el as HTMLAnchorElement).click = () => {
          const anchor = el as HTMLAnchorElement;
          clicked = { download: anchor.download, href: anchor.href, rel: anchor.rel, connected: anchor.isConnected };
        };
      }
      return el;
    }) as typeof document.createElement);

    const result = downloadReport(sample(), 'csv', { createObjectURL, revokeObjectURL, now: () => 1_700_000_000_000 });
    expect(result).toEqual({ ok: true, filename: 'fillforge-report-example.test-20231114-221320.csv' });
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:local/1');
    expect(created).toHaveLength(1);
    expect(created[0]?.type).toBe('text/csv;charset=utf-8');
    expect(clicked).toEqual({ download: 'fillforge-report-example.test-20231114-221320.csv', href: 'blob:local/1', rel: 'noopener', connected: true });
    // The temporary anchor is removed after the click.
    expect(document.querySelectorAll('a')).toHaveLength(0);
  });

  it('reports a readable error instead of throwing when the environment cannot download', () => {
    const result = downloadReport(sample(), 'json', { doc: { body: null } as unknown as Document, createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain('Не удалось сохранить файл');
    const throwing = downloadReport(sample(), 'json', { doc: document, createObjectURL: () => { throw new Error('quota'); } });
    expect(throwing).toEqual({ ok: false, message: 'Не удалось сохранить файл отчёта. Попробуйте ещё раз.' });
  });
});
