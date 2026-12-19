// Small shared text helpers for untrusted page labels and user-supplied rule labels.
// Pure string functions: no DOM, no HTML.

/** Strips control characters, collapses whitespace and truncates untrusted text. */
export function compactText(raw: string | null | undefined, maxLength: number): string {
  if (!raw) return '';
  let out = '';
  for (const ch of raw) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 32 || code === 127) {
      if (ch === '\n' || ch === '\t' || ch === '\r') out += ' ';
      continue;
    }
    out += ch;
  }
  return out.replace(/\s+/g, ' ').trim().slice(0, maxLength);
}
