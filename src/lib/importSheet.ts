import { newBook, statusFromSheet } from './books';
import type { Author, Book, BookAuthor, BookTag, Status, Tag } from './types';
import { nameKey, norm, now, sortTitle, uid } from './util';

/** One book as read from a spreadsheet row, before it's matched against the library. */
export interface SheetBook {
  title: string;
  authors: string[];
  year: number | null;
  status: Status;
  tag?: string;
  form?: string;
  genre?: string;
  recommended_by?: string;
  subtitle?: string;
  flags: string[];
  sheet: string;
  row: number;
}

const SMALL = new Set(['a', 'an', 'the', 'of', 'and', 'in', 'on', 'to', 'for', 'at', 'by', 'or', 'nor', 'but', 'as', 'vs', 'from', 'with', 'into', 'over']);

const isAllCaps = (s: string) => /[A-Z]/.test(s) && s === s.toUpperCase();

/**
 * "THE SCHOOL OF LIFE: AN EMOTIONAL EDUCATION" → "The School of Life: An Emotional Education".
 * Only ALL CAPS text is changed; anything already in mixed case is left as typed.
 */
export function titleCase(s: string): string {
  const t = s.trim().replace(/\s+/g, ' ');
  if (!isAllCaps(t)) return t;
  let first = true;
  return t.toLowerCase().split(' ').map((w) => {
    const startsSentence = first;
    first = /[:.?!—–]$/.test(w);
    const bare = w.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
    if (!startsSentence && SMALL.has(bare)) return w;
    // Capitalise the start of each part ("Self-Help", "(Book"), but not after an apostrophe inside a word ("Man's", "Can't")
    return w.replace(/(^|[-‐/(“"‘]|(?<![a-z])['’])([a-z])/g, (_m, p: string, c: string) => p + c.toUpperCase());
  }).join(' ');
}

/** "Robert Jordan & Brandon Sanderson" → two authors; "N/A" and blanks → none. */
export function splitAuthors(s: unknown): string[] {
  const v = String(s ?? '').trim();
  if (!v || /^(n\/?a|unknown|anonymous|various|-)$/i.test(v)) return [];
  return v.split(/\s+(?:&|and)\s+|\s*;\s*/).map((x) => x.trim()).filter(Boolean);
}

const cell = (r: Record<string, unknown>, ...names: string[]) => {
  for (const n of names) {
    const k = Object.keys(r).find((x) => norm(x) === norm(n));
    if (k !== undefined && r[k] !== null && r[k] !== undefined && String(r[k]).trim() !== '') return r[k];
  }
  return undefined;
};

/** Reads one sheet's rows (objects keyed by header) into books. Works out which layout it is from the headers. */
export function readSheet(sheet: string, rows: Record<string, unknown>[]): SheetBook[] {
  const out: SheetBook[] = [];
  rows.forEach((r, i) => {
    const rawTitle = cell(r, 'Title', 'Book Title', 'Name');
    if (rawTitle === undefined) return;
    let title = titleCase(String(rawTitle));
    const flags: string[] = [];
    let form: string | undefined;
    if (/\s*\(collection\)\s*$/i.test(title)) { title = title.replace(/\s*\(collection\)\s*$/i, ''); form = 'Collection'; }
    const fic = cell(r, 'Fiction / Non-Fiction', 'Fiction/Non-Fiction', 'Form');
    if (fic !== undefined) form = form ?? String(fic).trim().replace(/^non-?fiction$/i, 'Non-fiction').replace(/^fiction$/i, 'Fiction');
    const rawYear = cell(r, 'Year', 'Year of publication', 'Published');
    let year: number | null = null;
    if (rawYear !== undefined) {
      const n = Number(rawYear);
      if (Number.isFinite(n) && n !== 0) year = Math.trunc(n);
      else flags.push('Year missing');
    } else if (cell(r, 'Year') === undefined && Object.keys(r).some((k) => norm(k) === 'year')) flags.push('Year missing');
    const { status, tag } = statusFromSheet(cell(r, 'Status'));
    const genre = cell(r, 'Genre');
    const rec = cell(r, 'Recommended by');
    out.push({
      title, authors: splitAuthors(cell(r, 'Author', 'Authors')), year, status, tag, form,
      genre: genre === undefined ? undefined : String(genre).split(/\s*\n\s*/).join(' ').replace(/,\s*,/g, ',').trim(),
      recommended_by: rec !== undefined ? String(rec).trim() : /modern wisdom/i.test(sheet) ? 'Modern Wisdom' : undefined,
      flags, sheet, row: i + 2,
    });
  });
  return out;
}

export const bookKey = (title: string, firstAuthor: string | undefined) => `${norm(sortTitle(title))}|${firstAuthor ? nameKey(firstAuthor) : ''}`;

/**
 * Rows for the same book (same title + first author), across sheets, merged into one: the first sheet's year and
 * status win. "The Alchemist" and "The Alchemist: A Fable About Following Your Dream" by the same author are one
 * book too — the short title stays and the rest becomes the subtitle. (Series like "The Dark Tower: The Gunslinger"
 * and "The Dark Tower: The Waste Lands" both have a part after the colon, so they stay separate.)
 */
export function mergeSheetBooks(list: SheetBook[]): SheetBook[] {
  const byKey = new Map<string, SheetBook>();
  const shortByMain = new Map<string, SheetBook>();
  const longByMain = new Map<string, SheetBook>();
  const mainKey = (t: string, a: string | undefined) => bookKey(t.split(':')[0], a);
  const absorb = (have: SheetBook, b: SheetBook) => {
    if (have.sheet === b.sheet && have.title === b.title) have.flags.push(`Listed twice in ${b.sheet} (rows ${have.row} and ${b.row})`);
    have.year = have.year ?? b.year;
    if (have.year !== null) have.flags = have.flags.filter((f) => f !== 'Year missing');
    if (have.status === 'unread' && b.status !== 'unread' && have.sheet === b.sheet) have.status = b.status;
    have.form = have.form ?? b.form;
    have.genre = have.genre ?? b.genre;
    have.recommended_by = have.recommended_by ?? b.recommended_by;
    have.subtitle = have.subtitle ?? b.subtitle;
    have.tag = have.tag ?? b.tag;
  };
  for (const raw of list) {
    const b: SheetBook = { ...raw, flags: [...raw.flags] };
    const k = bookKey(b.title, b.authors[0]);
    const hasSub = b.title.includes(':');
    const mk = mainKey(b.title, b.authors[0]);
    const exact = byKey.get(k);
    if (exact) { absorb(exact, b); continue; }
    if (hasSub && shortByMain.has(mk)) {
      const short = shortByMain.get(mk)!;
      absorb(short, { ...b, subtitle: b.title.slice(b.title.indexOf(':') + 1).trim() });
      continue;
    }
    if (!hasSub && longByMain.has(mk)) {
      const long = longByMain.get(mk)!;
      long.subtitle = long.subtitle ?? long.title.slice(long.title.indexOf(':') + 1).trim();
      long.title = b.title;
      absorb(long, b);
      longByMain.delete(mk);
      shortByMain.set(mk, long);
      continue;
    }
    byKey.set(k, b);
    if (hasSub) { if (!longByMain.has(mk)) longByMain.set(mk, b); } else shortByMain.set(mk, b);
  }
  return [...new Set(byKey.values())];
}

export interface Existing {
  books: Book[];
  authors: Author[];
  bookAuthors: BookAuthor[];
  tags: Tag[];
  bookTags: BookTag[];
}

export interface ImportPlan {
  newBooks: Book[];
  updates: { before: Book; after: Book }[];
  newAuthors: Author[];
  newBookAuthors: BookAuthor[];
  newTags: Tag[];
  newBookTags: BookTag[];
  unchanged: number;
  flags: { title: string; author: string; reason: string }[];
}

export function newAuthor(name: string): Author {
  const t = now();
  const parts = name.trim().split(/\s+/);
  const sort = parts.length > 1 ? `${parts[parts.length - 1]}, ${parts.slice(0, -1).join(' ')}` : name.trim();
  return { id: uid(), name: name.trim(), sort_name: sort, born: null, died: null, birthplace: null, bio: null, photo_url: null, ol_author_id: null, wikidata_id: null, links: {}, custom: {}, imported: { name: name.trim() }, created_at: t, updated_at: t };
}

/** The fields a spreadsheet can set, as they'd be written onto a book. */
function sheetFields(b: SheetBook): Partial<Book> {
  const f: Partial<Book> = { title: b.title, pub_year: b.year, status: b.status, progress: b.status === 'finished' ? 100 : 0 };
  if (b.year !== null) f.pub_year_source = 'sheet';
  if (b.form !== undefined) f.form = b.form;
  if (b.genre !== undefined) f.genre = b.genre;
  if (b.recommended_by !== undefined) f.recommended_by = b.recommended_by;
  if (b.subtitle !== undefined) f.subtitle = b.subtitle;
  return f;
}

/**
 * Works out what an import would do, without changing anything: which books are new, which existing ones change,
 * and which rows need a look. A field on an existing book is only updated if it still holds its imported value —
 * anything edited by hand is left alone.
 */
export function planImport(sheetBooks: SheetBook[], ex: Existing): ImportPlan {
  const merged = mergeSheetBooks(sheetBooks);
  const authorById = new Map(ex.authors.map((a) => [a.id, a]));
  const authorByKey = new Map(ex.authors.map((a) => [nameKey(a.name), a]));
  const firstAuthorOf = new Map<string, string>();
  for (const ba of [...ex.bookAuthors].sort((a, b) => a.position - b.position)) {
    if (ba.role === 'author' && !firstAuthorOf.has(ba.book_id)) { const a = authorById.get(ba.author_id); if (a) firstAuthorOf.set(ba.book_id, a.name); }
  }
  const bookByKey = new Map(ex.books.map((b) => [bookKey(b.title, firstAuthorOf.get(b.id)), b]));
  const tagByKey = new Map(ex.tags.map((t) => [norm(t.name), t]));
  const tagged = new Set(ex.bookTags.map((bt) => `${bt.book_id}|${bt.tag_id}`));
  const plan: ImportPlan = { newBooks: [], updates: [], newAuthors: [], newBookAuthors: [], newTags: [], newBookTags: [], unchanged: 0, flags: [] };

  const authorFor = (name: string) => {
    const k = nameKey(name);
    let a = authorByKey.get(k);
    if (!a) { a = newAuthor(name); authorByKey.set(k, a); plan.newAuthors.push(a); }
    return a;
  };
  const tagFor = (name: string) => {
    const k = norm(name);
    let t = tagByKey.get(k);
    if (!t) { const ts = now(); t = { id: uid(), name, color: null, position: ex.tags.length + plan.newTags.length, created_at: ts, updated_at: ts }; tagByKey.set(k, t); plan.newTags.push(t); }
    return t;
  };
  const linkAuthors = (bookId: string, names: string[]) => names.forEach((n, i) => {
    plan.newBookAuthors.push({ id: uid(), book_id: bookId, author_id: authorFor(n).id, role: 'author', position: i });
  });
  const linkTag = (bookId: string, name: string) => {
    const t = tagFor(name);
    if (tagged.has(`${bookId}|${t.id}`)) return;
    tagged.add(`${bookId}|${t.id}`);
    plan.newBookTags.push({ id: uid(), book_id: bookId, tag_id: t.id });
  };

  // Same title under different authors is worth a look (could be a typo in the author's name)
  const titles = new Map<string, Set<string>>();
  for (const b of merged) { const k = norm(sortTitle(b.title)); titles.set(k, (titles.get(k) ?? new Set()).add(b.authors[0] ?? '')); }

  for (const b of merged) {
    const author = b.authors.join(' & ');
    for (const reason of b.flags) plan.flags.push({ title: b.title, author, reason });
    if ((titles.get(norm(sortTitle(b.title)))?.size ?? 0) > 1) plan.flags.push({ title: b.title, author, reason: 'Same title as another book with a different author' });
    const fields = sheetFields(b);
    const existing = bookByKey.get(bookKey(b.title, b.authors[0]));
    if (!existing) {
      const book = newBook({ ...fields, title: b.title, source: 'sheet', imported: { ...fields } });
      plan.newBooks.push(book);
      linkAuthors(book.id, b.authors);
      if (b.tag) linkTag(book.id, b.tag);
      bookByKey.set(bookKey(b.title, b.authors[0]), book);
      continue;
    }
    const after: Book = { ...existing, imported: { ...existing.imported } };
    let changed = false;
    for (const [k, v] of Object.entries(fields) as [keyof Book, unknown][]) {
      const cur = existing[k];
      const untouched = k in existing.imported ? JSON.stringify(existing.imported[k] ?? null) === JSON.stringify(cur ?? null) : (cur === null || cur === undefined || cur === '' || (k === 'status' && cur === 'unread') || (k === 'progress' && cur === 0));
      // A blank in the sheet never wipes a value that's there (e.g. a year filled in from Open Library)
      const blank = v === null || v === undefined || v === '';
      if (untouched && !blank && JSON.stringify(cur ?? null) !== JSON.stringify(v ?? null)) { (after as unknown as Record<string, unknown>)[k] = v; changed = true; }
      if (untouched && !blank && JSON.stringify(after.imported[k] ?? null) !== JSON.stringify(v ?? null)) { after.imported[k] = v; changed = true; }
    }
    if (!firstAuthorOf.has(existing.id) && b.authors.length) linkAuthors(existing.id, b.authors);
    if (b.tag) linkTag(existing.id, b.tag);
    if (changed) { after.updated_at = now(); plan.updates.push({ before: existing, after }); } else plan.unchanged++;
  }
  return plan;
}
