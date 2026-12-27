/**
 * Plain CSV that Excel, Google Sheets and LibreOffice open as they are. Columns come from the first rows' keys, so a
 * list of records becomes one sheet. Nested objects are flattened one level ("user.name"); money in cents stays as
 * stored, with a KES column added beside it so nobody has to divide by 100 in their head.
 */
type Row = Record<string, unknown>;

function flatten(row: Row): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(row)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)) {
      for (const [k2, v2] of Object.entries(v as Row)) out[`${k}.${k2}`] = v2;
    } else {
      out[k] = v;
      if (/Cents$/.test(k) && typeof v === 'number') out[k.replace(/Cents$/, ' (KES)')] = (v / 100).toFixed(2);
    }
  }
  return out;
}

function cell(v: unknown): string {
  if (v == null) return '';
  const s = v instanceof Date ? v.toISOString() : Array.isArray(v) ? v.join('; ') : typeof v === 'object' ? JSON.stringify(v) : String(v);
  // A leading = + - @ would make a spreadsheet run the cell as a formula; a quote in front keeps it as text.
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(rows: Row[]): string {
  const flat = rows.map(flatten);
  const cols: string[] = [];
  for (const r of flat) for (const k of Object.keys(r)) if (!cols.includes(k)) cols.push(k);
  if (cols.length === 0) return '';
  return [cols.map(cell).join(','), ...flat.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\r\n');
}

/** Saves the rows as a .csv file. The byte-order mark makes Excel read Kiswahili and other non-English letters right. */
export function downloadCsv(filename: string, rows: Row[]): void {
  const blob = new Blob(['﻿' + toCsv(rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
