import { describe, expect, it } from 'vitest';
import { applyBookPatch, isEdited, newBook } from './books';
import { BUILTIN, matchFilter, sortBooks, type Col } from './columns';
import { dateLabel, parseWhen, yearLabel } from './dates';
import { mergeSheetBooks, planImport, readSheet, splitAuthors, titleCase, type Existing } from './importSheet';
import { applyStates, type Indexes } from './store';
import type { DataSet } from './types';
import { nameKey, sortTitle } from './util';

const emptyIx = (): Indexes => ({
  books: new Map(), authors: new Map(), authorByKey: new Map(), authorsByBook: new Map(), booksByAuthor: new Map(),
  tagsByBook: new Map(), booksByTag: new Map(), itemsByList: new Map(), listsByBook: new Map(), settings: new Map(), series: new Map(), readingState: new Map(), annotationsByBook: new Map(),
});
const none: Existing = { books: [], authors: [], bookAuthors: [], tags: [], bookTags: [] };

describe('importing the spreadsheet', () => {
  const lib = readSheet('Library', [
    { Year: 0, Title: 'The Illiad', Author: 'Homer', Status: 'Finished' },
    { Year: 1978, Title: 'Night Shift (Collection)', Author: 'Stephen King', Status: null },
    { Year: 2005, Title: 'Freakonomics', Author: 'Stephen J. Dubner & Steven D. Levitt', Status: 'Finished' },
    { Year: 1844, Title: 'The Count of Monte Cristo', Author: 'Alexandre Dumas', Status: 'Reading' },
    { Year: 1949, Title: 1984, Author: 'George Orwell', Status: 'Finished' },
    { Year: 2015, Title: 'Children of Time', Author: 'Adrian Tchaikovsky', Status: null },
    { Year: 1990, Title: 'Beowulf', Author: 'N/A', Status: 'Abandoned' },
  ]);
  const mw = readSheet('Modern Wisdom Reading List', [
    { 'Book Title': 'CHILDREN OF TIME', Status: null, Author: 'Adrian Tchaikovsky', Genre: 'Evolution', 'Fiction / Non-Fiction': 'Fiction' },
    { 'Book Title': 'THE SCHOOL OF LIFE: AN EMOTIONAL EDUCATION', Status: null, Author: 'Alain De Botton', Genre: 'Emotional Intelligence,\nSelf-Understanding, Psychology', 'Fiction / Non-Fiction': 'Non-Fiction' },
  ]);

  it('maps statuses', () => {
    expect(lib.map((b) => b.status)).toEqual(['finished', 'unread', 'finished', 'reading', 'finished', 'unread', 'unread']);
    expect(lib[6].tag).toBe('Abandoned');
  });
  it('treats year 0 as missing and flags it', () => {
    expect(lib[0].year).toBeNull();
    expect(lib[0].flags).toContain('Year missing');
    expect(lib[1].year).toBe(1978);
  });
  it('strips "(Collection)" into the form', () => {
    expect(lib[1].title).toBe('Night Shift');
    expect(lib[1].form).toBe('Collection');
  });
  it('splits co-authors and drops N/A', () => {
    expect(lib[2].authors).toEqual(['Stephen J. Dubner', 'Steven D. Levitt']);
    expect(lib[6].authors).toEqual([]);
    expect(splitAuthors('Robert Jordan and Brandon Sanderson')).toEqual(['Robert Jordan', 'Brandon Sanderson']);
  });
  it('keeps numeric titles as text', () => {
    expect(lib[4].title).toBe('1984');
  });
  it('title-cases ALL CAPS titles, with small words and subtitles', () => {
    expect(mw[1].title).toBe('The School of Life: An Emotional Education');
    expect(titleCase('IRRESISTIBLE: WHY WE CAN’T STOP CHECKING, SCROLLING, CLICKING AND WATCHING')).toBe('Irresistible: Why We Can’t Stop Checking, Scrolling, Clicking and Watching');
    expect(titleCase('THE LORD OF THE RINGS')).toBe('The Lord of the Rings');
    expect(titleCase("MAN'S SEARCH FOR MEANING")).toBe("Man's Search for Meaning");
    expect(titleCase('THE WORLD’S LONGEST STUDY')).toBe('The World’s Longest Study');
    expect(titleCase("'TIS THE SEASON")).toBe("'Tis the Season");
    expect(titleCase('Already Mixed Case of Text')).toBe('Already Mixed Case of Text');
  });
  it('reads Modern Wisdom extras', () => {
    expect(mw[1].recommended_by).toBe('Modern Wisdom');
    expect(mw[1].form).toBe('Non-fiction');
    expect(mw[1].genre).toBe('Emotional Intelligence, Self-Understanding, Psychology');
  });
  it('matches the same book across sheets', () => {
    const merged = mergeSheetBooks([...lib, ...mw]);
    const cot = merged.filter((b) => b.title.toLowerCase() === 'children of time');
    expect(cot).toHaveLength(1);
    expect(cot[0].year).toBe(2015);
    expect(cot[0].recommended_by).toBe('Modern Wisdom');
  });
  it('plans a fresh import', () => {
    const plan = planImport([...lib, ...mw], none);
    expect(plan.newBooks).toHaveLength(8);
    expect(plan.newAuthors.map((a) => a.name)).toContain('Steven D. Levitt');
    expect(plan.newBookAuthors.filter((l) => plan.newBooks.find((b) => b.title === 'Freakonomics')!.id === l.book_id)).toHaveLength(2);
    expect(plan.newTags.map((t) => t.name)).toEqual(['Abandoned']);
    const fin = plan.newBooks.find((b) => b.title === 'Freakonomics')!;
    expect(fin.progress).toBe(100);
    expect(fin.date_completed).toBeNull();
    expect(plan.flags.some((f) => f.reason === 'Year missing')).toBe(true);
  });
  it('re-import updates untouched fields but never overwrites edits', () => {
    const first = planImport(lib, none);
    const books = first.newBooks.map((b) => (b.title === 'The Count of Monte Cristo' ? { ...b, pub_year: 1846 } : b));
    const ex: Existing = { books, authors: first.newAuthors, bookAuthors: first.newBookAuthors, tags: first.newTags, bookTags: first.newBookTags };
    const again = readSheet('Library', [
      { Year: 1845, Title: 'The Count of Monte Cristo', Author: 'Alexandre Dumas', Status: 'Finished' },
      { Year: 1979, Title: 'Night Shift (Collection)', Author: 'Stephen King', Status: null },
    ]);
    const plan = planImport(again, ex);
    expect(plan.newBooks).toHaveLength(0);
    const mc = plan.updates.find((u) => u.after.title === 'The Count of Monte Cristo')!.after;
    expect(mc.pub_year).toBe(1846); // edited by hand — kept
    expect(mc.status).toBe('finished'); // untouched — updated
    const ns = plan.updates.find((u) => u.after.title === 'Night Shift')!.after;
    expect(ns.pub_year).toBe(1979);
    expect(plan.newAuthors).toHaveLength(0);
  });
});

describe('names and titles', () => {
  it('treats initials the same however they are written', () => {
    expect(nameKey('J.R.R. Tolkien')).toBe(nameKey('J. R. R. Tolkien'));
    expect(nameKey('JRR Tolkien')).toBe(nameKey('J.R.R. Tolkien'));
    expect(nameKey('Stephen King')).not.toBe(nameKey('Stephen Kings'));
  });
  it('sorts titles without a leading article', () => {
    expect(sortTitle('The Road')).toBe('Road');
    expect(sortTitle('A Tale of Two Cities')).toBe('Tale of Two Cities');
    expect(sortTitle('Anna Karenina')).toBe('Anna Karenina');
  });
});

describe('dates', () => {
  it('reads what you type', () => {
    expect(parseWhen('16 May 1989')).toEqual({ date: '1989-05-16', year: 1989 });
    expect(parseWhen('1989-05-16')).toEqual({ date: '1989-05-16', year: 1989 });
    expect(parseWhen('May 1989')).toEqual({ date: '1989-05', year: 1989 });
    expect(parseWhen('1989')).toEqual({ date: null, year: 1989 });
    expect(parseWhen('750 BC')).toEqual({ date: null, year: -750 });
    expect(parseWhen('')).toEqual({ date: null, year: null });
    expect(parseWhen('not a date')).toBeNull();
  });
  it('shows years, BC and approximate', () => {
    expect(yearLabel(1989)).toBe('1989');
    expect(yearLabel(-750)).toBe('750 BC');
    expect(yearLabel(-750, true)).toBe('c. 750 BC');
    expect(yearLabel(null)).toBe('');
    expect(dateLabel('1989-05-16')).toBe('16 May 1989');
    expect(dateLabel('1989-05')).toBe('May 1989');
  });
});

describe('status rules', () => {
  const b = newBook({ title: 'Dune' });
  it('progress decides when not locked', () => {
    const r = applyBookPatch(b, { progress: 40 });
    expect(r.status).toBe('reading');
    const f = applyBookPatch(r, { progress: 100 });
    expect(f.status).toBe('finished');
    expect(f.date_completed).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it('a status set by hand locks it', () => {
    const h = applyBookPatch(b, { status: 'on_hold' });
    expect(h.status_locked).toBe(true);
    expect(applyBookPatch(h, { progress: 100 }).status).toBe('on_hold');
    expect(applyBookPatch(h, { status_locked: false }).status).toBe('unread');
  });
  it('keeps an existing completion date', () => {
    const d = applyBookPatch({ ...b, date_completed: '2020-01-01' }, { status: 'finished' });
    expect(d.date_completed).toBe('2020-01-01');
  });
  it('knows when a field was edited', () => {
    const x = { ...b, pub_year: 1966, imported: { pub_year: 1965 } };
    expect(isEdited(x, 'pub_year', x.pub_year)).toBe(true);
    expect(isEdited(x, 'title', x.title)).toBe(false);
  });
});

describe('sorting and filtering', () => {
  const ix = emptyIx();
  const cols = new Map<string, Col>(BUILTIN.map((c) => [c.key, c]));
  const books = [
    newBook({ title: 'The Road', pub_year: 2006, rating: 5 }),
    newBook({ title: 'Anna Karenina', pub_year: null }),
    newBook({ title: 'Beowulf', pub_year: -1000 }),
    newBook({ title: 'A Tale of Two Cities', pub_year: 1859, rating: 3 }),
  ];
  it('puts empty values last in both directions', () => {
    expect(sortBooks(books, [{ key: 'pub_year', dir: 1 }], cols, ix).map((b) => b.title)).toEqual(['Beowulf', 'A Tale of Two Cities', 'The Road', 'Anna Karenina']);
    expect(sortBooks(books, [{ key: 'pub_year', dir: -1 }], cols, ix).map((b) => b.title)).toEqual(['The Road', 'A Tale of Two Cities', 'Beowulf', 'Anna Karenina']);
  });
  it('sorts titles ignoring leading articles', () => {
    expect(sortBooks(books, [{ key: 'title', dir: 1 }], cols, ix).map((b) => b.title)).toEqual(['Anna Karenina', 'Beowulf', 'The Road', 'A Tale of Two Cities']);
  });
  it('filters by year range, BC included', () => {
    const f = { id: 'f', key: 'pub_year', op: 'between' as const, value: '1000 BC', value2: '1900' };
    expect(books.filter((b) => matchFilter(b, f, cols.get('pub_year')!, ix)).map((b) => b.title)).toEqual(['Beowulf', 'A Tale of Two Cities']);
  });
  it('filters by rating', () => {
    const f = { id: 'f', key: 'rating', op: 'gte' as const, value: '4' };
    expect(books.filter((b) => matchFilter(b, f, cols.get('rating')!, ix)).map((b) => b.title)).toEqual(['The Road']);
  });
});

describe('undo', () => {
  it('applying before-states restores exactly, including deletes and creates', () => {
    const a = newBook({ title: 'A' }), b = newBook({ title: 'B' });
    const base = { bk_books: [a, b], bk_authors: [], bk_book_authors: [], bk_series: [], bk_tags: [], bk_book_tags: [], bk_lists: [], bk_list_items: [], bk_fields: [], bk_settings: [], bk_cache: [], bk_reading_state: [], bk_annotations: [] } as DataSet;
    const c = newBook({ title: 'C' });
    const changes = [
      { table: 'bk_books' as const, id: a.id, before: a, after: { ...a, rating: 4 } },
      { table: 'bk_books' as const, id: b.id, before: b, after: null },
      { table: 'bk_books' as const, id: c.id, before: null, after: c },
    ];
    const done = applyStates(base, changes.map((x) => ({ table: x.table, id: x.id, row: x.after })));
    expect(done.bk_books.map((x) => x.title).sort()).toEqual(['A', 'C']);
    const undone = applyStates(done, changes.map((x) => ({ table: x.table, id: x.id, row: x.before })));
    expect(undone.bk_books.sort((x, y) => x.title.localeCompare(y.title))).toEqual([a, b]);
  });
});

describe('subtitles', () => {
  it('merges a short title with its long form by the same author, but keeps series apart', () => {
    const rows = readSheet('Library', [
      { Year: 1988, Title: 'The Alchemist', Author: 'Paulo Coelho', Status: 'Finished' },
      { Year: 1982, Title: 'The Dark Tower: The Gunslinger', Author: 'Stephen King', Status: 'Finished' },
      { Year: 1987, Title: 'The Dark Tower: The Drawing of the Three', Author: 'Stephen King', Status: 'Finished' },
    ]).concat(readSheet('Modern Wisdom Reading List', [
      { 'Book Title': 'THE ALCHEMIST: A FABLE ABOUT FOLLOWING YOUR DREAM', Author: 'Paulo Coelho', Genre: 'Fable' },
    ]));
    const m = mergeSheetBooks(rows);
    expect(m).toHaveLength(3);
    const a = m.find((b) => b.title === 'The Alchemist')!;
    expect(a.subtitle).toBe('A Fable About Following Your Dream');
    expect(a.recommended_by).toBe('Modern Wisdom');
    expect(a.year).toBe(1988);
  });
});
