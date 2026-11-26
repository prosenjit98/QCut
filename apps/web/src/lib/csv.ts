/**
 * Small RFC 4180-style CSV parser: quoted fields, escaped quotes (""), commas and newlines inside quotes,
 * CRLF / LF / CR line endings and a leading UTF-8 BOM. Blank lines are skipped.
 */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  const endField = () => {
    row.push(field);
    field = '';
  };
  const endRow = () => {
    endField();
    if (!(row.length === 1 && row[0].trim() === '')) rows.push(row);
    row = [];
  };
  while (i < src.length) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      field += c;
      i++;
      continue;
    }
    if (c === '"' && field.trim() === '') {
      field = '';
      inQuotes = true;
    } else if (c === ',') endField();
    else if (c === '\r') {
      endRow();
      if (src[i + 1] === '\n') i++;
    } else if (c === '\n') endRow();
    else field += c;
    i++;
  }
  if (field !== '' || row.length) endRow();
  return rows;
}

/** Parse with a header row → objects keyed by the (trimmed, case-preserved) header names. */
export function parseCsvObjects(text: string): { headers: string[]; rows: Record<string, string>[] } {
  const all = parseCsv(text);
  if (!all.length) return { headers: [], rows: [] };
  const headers = all[0].map((h) => h.trim());
  const rows = all.slice(1).map((r) => Object.fromEntries(headers.map((h, i) => [h, (r[i] ?? '').trim()])));
  return { headers, rows };
}

const needsQuote = (v: string) => /[",\r\n]/.test(v);
export function toCsv(rows: (string | number | boolean | null | undefined)[][]): string {
  return rows.map((r) => r.map((v) => (v === null || v === undefined ? '' : String(v))).map((v) => (needsQuote(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(',')).join('\r\n');
}

/** Trigger a browser download of text content. */
export function downloadText(filename: string, content: string, mime = 'text/csv;charset=utf-8') {
  const blob = new Blob(['﻿', content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
