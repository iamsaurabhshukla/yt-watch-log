// CSV writer: RFC 4180 quoting + protection against spreadsheet formula injection.
// Text cells beginning with = + - @ TAB or CR are prefixed with a single quote so
// Excel/Sheets/LibreOffice show them as text instead of evaluating them.

const DANGEROUS = /^[=+\-@\t\r]/;

export function cell(v) {
  if (v === null || v === undefined) return '';
  let s;
  let isText = false;
  if (typeof v === 'number') s = Number.isFinite(v) ? String(v) : '';
  else if (typeof v === 'boolean') s = v ? '1' : '0';
  else { s = String(v); isText = true; }
  if (isText && DANGEROUS.test(s)) s = "'" + s;
  if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

/** columns: [{key,label?,get?}]; rows: array of objects. Returns CSV text (CRLF, trailing newline). */
export function toCSV(columns, rows) {
  const head = columns.map((c) => cell(c.label ?? c.key)).join(',');
  const lines = rows.map((r) => columns.map((c) => cell(c.get ? c.get(r) : r[c.key])).join(','));
  return [head, ...lines].join('\r\n') + '\r\n';
}

/** Prepends a UTF-8 BOM so Excel reads non-English titles (e.g. Hindi) correctly. */
export const withBOM = (text) => '\ufeff' + text;
