/** Reading the customer list a shop exports from Excel or its old POS. */

export interface CsvRow {
  name: string;
  phone?: string;
  email?: string;
  creditLimit?: number;
  /** What they already owe, in shillings (from the old system's credit book). */
  owes?: string;
}

/** One CSV line into cells, honouring quotes: Excel writes "1,500" with the comma inside quotes. */
export function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

export function parseCsv(text: string): CsvRow[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const col = (...names: string[]) => headers.findIndex((h) => names.includes(h));
  const nameIdx = col('name');
  const phoneIdx = col('phone');
  const emailIdx = col('email');
  const creditIdx = col('credit_limit', 'credit limit');
  const owesIdx = col('owes', 'balance', 'debt', 'amount_owed', 'amount owed');

  return lines.slice(1).map((line) => {
    const cols = splitCsvLine(line);
    return {
      name: nameIdx >= 0 ? cols[nameIdx] ?? '' : '',
      phone: phoneIdx >= 0 ? cols[phoneIdx] || undefined : undefined,
      email: emailIdx >= 0 ? cols[emailIdx] || undefined : undefined,
      creditLimit: creditIdx >= 0 && cols[creditIdx] ? Number(cols[creditIdx].replace(/,/g, '')) : undefined,
      owes: owesIdx >= 0 && cols[owesIdx] ? cols[owesIdx] : undefined,
    };
  }).filter((r) => r.name);
}
