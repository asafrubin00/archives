const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * Reads what you type into a date: "16 May 1989", "1989-05-16", "May 1989", "1989", "750 BC".
 * Returns the date (ISO "YYYY-MM-DD", or "YYYY-MM" when only month and year are known) and the year.
 * Empty clears both; null means it couldn't be read.
 */
export function parseWhen(s: string): { date: string | null; year: number | null } | null {
  const t = s.trim();
  if (!t) return { date: null, year: null };
  const bc = /^(?:c\.?\s*)?(\d{1,4})\s*(bc|bce)$/i.exec(t);
  if (bc) return { date: null, year: -Number(bc[1]) };
  if (/^-?\d{1,4}$/.test(t)) return { date: null, year: Number(t) };
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return { date: t, year: Number(t.slice(0, 4)) };
  if (/^\d{4}-\d{2}$/.test(t)) return { date: t, year: Number(t.slice(0, 4)) };
  const my = /^([a-z]+)\.?\s+(\d{4})$/i.exec(t);
  if (my) {
    const m = MONTHS.findIndex((x) => x.toLowerCase().startsWith(my[1].toLowerCase().slice(0, 3)));
    if (m >= 0) return { date: `${my[2]}-${String(m + 1).padStart(2, '0')}`, year: Number(my[2]) };
  }
  const d = new Date(`${t} 12:00`);
  if (Number.isNaN(d.getTime())) return null;
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { date: iso, year: d.getFullYear() };
}

/** 1989 → "1989"; −750 → "750 BC"; approximate −750 → "c. 750 BC". */
export function yearLabel(year: number | null, approx = false): string {
  if (year === null || year === undefined) return '';
  const base = year < 0 ? `${-year} BC` : String(year);
  return approx ? `c. ${base}` : base;
}

/** "1989-05-16" → "16 May 1989"; "1989-05" → "May 1989". */
export function dateLabel(d: string | null): string {
  if (!d) return '';
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(d);
  if (!m) return d;
  const month = MONTHS[Number(m[2]) - 1]?.slice(0, 3) ?? '';
  return m[3] ? `${Number(m[3])} ${month} ${m[1]}` : `${month} ${m[1]}`;
}
