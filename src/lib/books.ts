import type { Book, Status } from './types';
import { now, sortTitle, today, uid } from './util';

export function newBook(p: Partial<Book> & { title: string }): Book {
  const t = now();
  return {
    id: uid(), subtitle: null, sort_title: sortTitle(p.title), pub_date: null, pub_year: null, pub_year_approx: false, pub_year_source: null, wikidata_id: null,
    status: 'unread', status_locked: false, rating: null, progress: 0, date_started: null, date_completed: null, last_opened_at: null,
    series_id: null, series_index: null, recommended_by: null, genre: null, form: null, description: null, pages: null, language: null,
    isbn13: null, ol_work_id: null, google_id: null, cover_url: null, cover_custom_key: null, epub_key: null, epub_size: null, epub_sha256: null,
    custom: {}, imported: {}, source: 'manual', created_at: t, updated_at: t,
    ...p,
  };
}

/**
 * Applies an edit to a book, with the status rules:
 * - setting status by hand locks it; "let progress decide" (status_locked: false) unlocks it
 * - unless locked, progress decides: > 0 is reading, 100 is finished, 0 leaves unread/on hold/dnf alone
 * - finishing fills date completed with today when it's empty
 */
export function applyBookPatch(b: Book, patch: Partial<Book>): Book {
  const next: Book = { ...b, ...patch };
  if (patch.title !== undefined && patch.sort_title === undefined) next.sort_title = sortTitle(next.title);
  if (patch.status !== undefined && patch.status_locked === undefined) next.status_locked = true;
  if (patch.progress !== undefined && !next.status_locked) {
    const p = next.progress;
    if (p >= 100) next.status = 'finished';
    else if (p > 0) next.status = 'reading';
    else if (b.status === 'reading' || b.status === 'finished') next.status = 'unread';
  }
  if (patch.status_locked === false && patch.status === undefined) {
    next.status = next.progress >= 100 ? 'finished' : next.progress > 0 ? 'reading' : 'unread';
  }
  if (next.status === 'finished' && b.status !== 'finished' && !next.date_completed) next.date_completed = today();
  return next;
}

/** True when a field's current value differs from the value it was imported with. */
export function isEdited(rec: { imported: Record<string, unknown> }, field: string, value: unknown): boolean {
  if (!(field in rec.imported)) return false;
  const a = rec.imported[field];
  return JSON.stringify(a ?? null) !== JSON.stringify(value ?? null);
}

export const statusFromSheet = (s: unknown): { status: Status; tag?: string } => {
  const v = String(s ?? '').trim();
  if (!v) return { status: 'unread' };
  const l = v.toLowerCase();
  if (l === 'finished' || l === 'read') return { status: 'finished' };
  if (l === 'reading') return { status: 'reading' };
  if (l === 'dnf') return { status: 'dnf' };
  if (l === 'on hold') return { status: 'on_hold' };
  if (l === 'unread' || l === 'to read') return { status: 'unread' };
  return { status: 'unread', tag: v };
};
