import { dateLabel, yearLabel } from './dates';
import type { Indexes } from './store';
import { STATUS_LABEL, type Book, type Field, type Status } from './types';

export type ColKind = 'text' | 'number' | 'year' | 'date' | 'status' | 'rating' | 'progress' | 'tags' | 'lists' | 'boolean' | 'select' | 'url' | 'cover';

export interface Col {
  key: string;
  label: string;
  kind: ColKind;
  width: number;
  /** Value used to sort and filter (null/'' sorts last). */
  get(b: Book, ix: Indexes): string | number | boolean | null;
  /** Plain text shown in the cell, when the cell is plain text. */
  text?(b: Book, ix: Indexes): string;
  /** Book field (or custom.<id>) an inline edit writes to. */
  edit?: string;
  options?: string[];
}

export const YEAR_SOURCE: Record<string, string> = { wikidata: 'Wikidata', openlibrary: 'Open Library', sheet: 'Your sheet', you: 'You' };

const authorsOf = (b: Book, ix: Indexes) => (ix.authorsByBook.get(b.id) ?? []).map((a) => a.name);

export const BUILTIN: Col[] = [
  { key: 'cover', label: 'Cover', kind: 'cover', width: 32, get: () => null },
  { key: 'title', label: 'Title', kind: 'text', width: 160, get: (b) => (b.sort_title ?? b.title).toLowerCase(), text: (b) => b.title, edit: 'title' },
  { key: 'author', label: 'Author', kind: 'text', width: 150, get: (b, ix) => (ix.authorsByBook.get(b.id)?.[0]?.sort_name ?? '').toLowerCase() || null, text: (b, ix) => authorsOf(b, ix).join(', ') },
  { key: 'pub_date', label: 'Published', kind: 'date', width: 112, get: (b) => b.pub_date, text: (b) => dateLabel(b.pub_date), edit: 'pub_date' },
  { key: 'pub_year', label: 'Year', kind: 'year', width: 76, get: (b) => b.pub_year, text: (b) => yearLabel(b.pub_year, b.pub_year_approx), edit: 'pub_year' },
  { key: 'pub_year_source', label: 'Year source', kind: 'text', width: 104, get: (b) => b.pub_year_source, text: (b) => YEAR_SOURCE[b.pub_year_source ?? ''] ?? '' },
  { key: 'rating', label: 'Rating', kind: 'rating', width: 84, get: (b) => b.rating, edit: 'rating' },
  { key: 'progress', label: '% Complete', kind: 'progress', width: 92, get: (b) => b.progress || null, edit: 'progress' },
  { key: 'epub', label: 'EPUB', kind: 'text', width: 64, get: (b) => (b.epub_key ? 'epub' : null), text: (b) => (b.epub_key ? 'EPUB' : '') },
  { key: 'status', label: 'Status', kind: 'status', width: 104, get: (b) => b.status, text: (b) => STATUS_LABEL[b.status], edit: 'status', options: Object.keys(STATUS_LABEL) },
  { key: 'date_completed', label: 'Date completed', kind: 'date', width: 124, get: (b) => b.date_completed, text: (b) => dateLabel(b.date_completed), edit: 'date_completed' },
  { key: 'date_started', label: 'Date started', kind: 'date', width: 116, get: (b) => b.date_started, text: (b) => dateLabel(b.date_started), edit: 'date_started' },
  { key: 'tags', label: 'Tags', kind: 'tags', width: 180, get: (b, ix) => (ix.tagsByBook.get(b.id) ?? []).length || null },
  { key: 'lists', label: 'Lists', kind: 'lists', width: 160, get: (b, ix) => (ix.listsByBook.get(b.id) ?? []).length || null },
  { key: 'series', label: 'Series', kind: 'text', width: 160, get: (b, ix) => (b.series_id ? ix.series.get(b.series_id)?.name.toLowerCase() ?? null : null) || null,
    text: (b, ix) => (b.series_id ? `${ix.series.get(b.series_id)?.name ?? ''}${b.series_index !== null ? ` #${b.series_index}` : ''}` : '') },
  { key: 'recommended_by', label: 'Recommended by', kind: 'text', width: 140, get: (b) => b.recommended_by?.toLowerCase() || null, text: (b) => b.recommended_by ?? '', edit: 'recommended_by' },
  { key: 'genre', label: 'Genre', kind: 'text', width: 180, get: (b) => b.genre?.toLowerCase() || null, text: (b) => b.genre ?? '', edit: 'genre' },
  { key: 'form', label: 'Form', kind: 'text', width: 104, get: (b) => b.form?.toLowerCase() || null, text: (b) => b.form ?? '', edit: 'form' },
  { key: 'pages', label: 'Pages', kind: 'number', width: 72, get: (b) => b.pages, text: (b) => (b.pages ? String(b.pages) : ''), edit: 'pages' },
  { key: 'language', label: 'Language', kind: 'text', width: 96, get: (b) => b.language?.toLowerCase() || null, text: (b) => b.language ?? '', edit: 'language' },
  { key: 'isbn13', label: 'ISBN', kind: 'text', width: 130, get: (b) => b.isbn13, text: (b) => b.isbn13 ?? '', edit: 'isbn13' },
  { key: 'created_at', label: 'Added', kind: 'date', width: 110, get: (b) => b.created_at, text: (b) => dateLabel(b.created_at.slice(0, 10)) },
];

export const DEFAULT_COLS = ['cover', 'title', 'author', 'pub_date', 'pub_year', 'rating', 'progress'];

const FIELD_KIND: Record<Field['type'], ColKind> = { text: 'text', number: 'number', date: 'date', select: 'select', multiselect: 'select', boolean: 'boolean', url: 'url' };

export function customCols(fields: Field[]): Col[] {
  return [...fields].sort((a, b) => a.position - b.position).map((f) => ({
    key: `custom.${f.id}`, label: f.name, kind: FIELD_KIND[f.type], width: f.type === 'boolean' ? 80 : 150, options: f.options,
    edit: `custom.${f.id}`,
    get: (b: Book) => {
      const v = b.custom[f.id];
      if (v === undefined || v === null || v === '') return null;
      if (Array.isArray(v)) return v.join(', ').toLowerCase();
      return typeof v === 'string' ? v.toLowerCase() : (v as number | boolean);
    },
    text: (b: Book) => {
      const v = b.custom[f.id];
      if (v === undefined || v === null) return '';
      if (f.type === 'date') return dateLabel(String(v));
      if (f.type === 'boolean') return v ? 'Yes' : '';
      return Array.isArray(v) ? v.join(', ') : String(v);
    },
  }));
}

export interface SortKey { key: string; dir: 1 | -1 }

/** Sorts by one or more columns; empty values always go last, whichever direction. */
export function sortBooks(books: Book[], sort: SortKey[], cols: Map<string, Col>, ix: Indexes): Book[] {
  const keys = sort.filter((s) => cols.has(s.key));
  if (!keys.length) return books;
  const vals = new Map(books.map((b) => [b.id, keys.map((k) => cols.get(k.key)!.get(b, ix))]));
  return [...books].sort((a, b) => {
    const va = vals.get(a.id)!, vb = vals.get(b.id)!;
    for (let i = 0; i < keys.length; i++) {
      const x = va[i], y = vb[i];
      const xe = x === null || x === '' || x === undefined, ye = y === null || y === '' || y === undefined;
      if (xe && ye) continue;
      if (xe) return 1;
      if (ye) return -1;
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en', { numeric: true });
      if (c) return c * keys[i].dir;
    }
    return 0;
  });
}

export type Op = 'contains' | 'is' | 'is_not' | 'empty' | 'not_empty' | 'eq' | 'ne' | 'lt' | 'gt' | 'between' | 'before' | 'after' | 'gte';
export interface Filter { id: string; key: string; op: Op; value: string; value2?: string }

export function opsFor(kind: ColKind): { op: Op; label: string }[] {
  const empty = [{ op: 'empty' as Op, label: 'is empty' }, { op: 'not_empty' as Op, label: 'is not empty' }];
  switch (kind) {
    case 'number': case 'year': case 'progress':
      return [{ op: 'eq', label: '=' }, { op: 'ne', label: '≠' }, { op: 'lt', label: '<' }, { op: 'gt', label: '>' }, { op: 'between', label: 'between' }, ...empty];
    case 'rating': return [{ op: 'gte', label: 'at least' }, { op: 'eq', label: 'exactly' }, ...empty];
    case 'date': return [{ op: 'before', label: 'before' }, { op: 'after', label: 'after' }, { op: 'between', label: 'between' }, ...empty];
    case 'status': case 'select': case 'boolean': return [{ op: 'is', label: 'is' }, { op: 'is_not', label: 'is not' }, ...empty];
    case 'tags': case 'lists': return [{ op: 'is', label: 'includes' }, { op: 'is_not', label: 'excludes' }, ...empty];
    default: return [{ op: 'contains', label: 'contains' }, { op: 'is', label: 'is' }, { op: 'is_not', label: 'is not' }, ...empty];
  }
}

const yearOf = (s: string) => { const m = /^(-?\d+)\s*(bc)?$/i.exec(s.trim()); return m ? (m[2] ? -Number(m[1]) : Number(m[1])) : Number(s); };

export function matchFilter(b: Book, f: Filter, col: Col, ix: Indexes): boolean {
  if (col.kind === 'tags' || col.kind === 'lists') {
    const ids = (col.kind === 'tags' ? ix.tagsByBook.get(b.id) : ix.listsByBook.get(b.id)) ?? [];
    if (f.op === 'empty') return !ids.length;
    if (f.op === 'not_empty') return ids.length > 0;
    return f.op === 'is' ? ids.includes(f.value) : !ids.includes(f.value);
  }
  const raw = col.kind === 'text' || col.kind === 'url' || col.kind === 'select' ? (col.text?.(b, ix) ?? String(col.get(b, ix) ?? '')) : col.get(b, ix);
  const isEmpty = raw === null || raw === '' || raw === undefined;
  if (f.op === 'empty') return isEmpty;
  if (f.op === 'not_empty') return !isEmpty;
  if (col.kind === 'status' || col.kind === 'boolean') {
    const v = String(col.kind === 'boolean' ? !!raw : raw);
    return f.op === 'is' ? v === f.value : v !== f.value;
  }
  if (isEmpty) return f.op === 'is_not' || f.op === 'ne';
  if (col.kind === 'number' || col.kind === 'year' || col.kind === 'progress' || col.kind === 'rating') {
    const n = Number(raw);
    const a = col.kind === 'year' ? yearOf(f.value) : Number(f.value);
    const z = col.kind === 'year' ? yearOf(f.value2 ?? '') : Number(f.value2);
    switch (f.op) {
      case 'eq': return n === a; case 'ne': return n !== a; case 'lt': return n < a; case 'gt': return n > a; case 'gte': return n >= a;
      case 'between': return n >= Math.min(a, z) && n <= Math.max(a, z);
      default: return true;
    }
  }
  if (col.kind === 'date') {
    const v = String(raw);
    switch (f.op) {
      case 'before': return v < f.value; case 'after': return v > f.value;
      case 'between': return v >= f.value && v <= (f.value2 ?? f.value) + '￿';
      default: return true;
    }
  }
  const v = String(raw).toLowerCase(), q = f.value.toLowerCase().trim();
  switch (f.op) {
    case 'contains': return v.includes(q); case 'is': return v === q; case 'is_not': return v !== q;
    default: return true;
  }
}

export function statusLabel(s: Status) { return STATUS_LABEL[s]; }
