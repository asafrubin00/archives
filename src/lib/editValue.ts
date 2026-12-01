import { parseWhen } from './dates';
import type { Col } from './columns';
import type { Book, Status } from './types';

/** What an inline edit starts from: the raw value as you'd type it. */
export function editText(b: Book, col: Col): string {
  const f = col.edit!;
  if (f.startsWith('custom.')) {
    const v = b.custom[f.slice(7)];
    return v === undefined || v === null ? '' : Array.isArray(v) ? v.join(', ') : String(v);
  }
  if (f === 'pub_year') return b.pub_year === null ? '' : `${b.pub_year_approx ? 'c. ' : ''}${b.pub_year < 0 ? `${-b.pub_year} BC` : b.pub_year}`;
  const v = (b as unknown as Record<string, unknown>)[f];
  return v === null || v === undefined ? '' : String(v);
}

/**
 * Turns typed text into a patch for the book, or an error message.
 * Year accepts "1989", "750 BC", "c. 750 BC"; dates accept "16 May 1989", "May 1989", "1989-05-16".
 * A full date of publication also fills the year.
 */
export function parseEdit(b: Book, col: Col, text: string): { patch: Partial<Book> } | { error: string } {
  const f = col.edit!;
  const t = text.trim();
  if (f.startsWith('custom.')) {
    const id = f.slice(7);
    let v: unknown = t || null;
    if (t && col.kind === 'number') { const n = Number(t); if (!Number.isFinite(n)) return { error: 'Not a number' }; v = n; }
    if (t && col.kind === 'date') { const p = parseWhen(t); if (!p?.date && !p?.year) return { error: 'Not a date' }; v = p.date ?? String(p.year); }
    if (col.kind === 'boolean') v = /^(y|yes|true|1)$/i.test(t);
    return { patch: { custom: { ...b.custom, [id]: v } } };
  }
  switch (f) {
    case 'title': return t ? { patch: { title: t } } : { error: 'A book needs a title' };
    case 'pub_year': {
      if (!t) return { patch: { pub_year: null, pub_year_approx: false } };
      const approx = /^(c\.?|circa|ca\.?)\s*/i.test(t);
      const p = parseWhen(t.replace(/^(c\.?|circa|ca\.?)\s*/i, ''));
      if (!p || p.year === null) return { error: 'Not a year' };
      return { patch: { pub_year: p.year, pub_year_approx: approx } };
    }
    case 'pub_date': {
      const p = parseWhen(t);
      if (!p) return { error: 'Not a date' };
      return { patch: p.date ? { pub_date: p.date, pub_year: p.year } : { pub_date: null, ...(p.year !== null ? { pub_year: p.year } : {}) } };
    }
    case 'date_completed': case 'date_started': {
      const p = parseWhen(t);
      if (!p) return { error: 'Not a date' };
      if (t && (!p.date || p.date.length !== 10)) return { error: 'Use a full date, e.g. 19 Jan 2026' };
      return { patch: { [f]: p.date } as Partial<Book> };
    }
    case 'progress': {
      const n = t ? Number(t.replace('%', '')) : 0;
      if (!Number.isFinite(n)) return { error: 'Not a number' };
      return { patch: { progress: Math.max(0, Math.min(100, n)) } };
    }
    case 'pages': {
      if (!t) return { patch: { pages: null } };
      const n = Number(t);
      return Number.isInteger(n) && n > 0 ? { patch: { pages: n } } : { error: 'Not a page count' };
    }
    case 'status': return { patch: { status: t as Status } };
    default: return { patch: { [f]: t || null } as Partial<Book> };
  }
}
