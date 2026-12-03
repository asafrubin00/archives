import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { applyBookPatch } from './books';
import { fillPatch, judge, pickFirstAppeared, rankCandidates, splitSeries, yearNeedsReview, type Candidate, type FirstAppeared } from './match';
import { authorPhotoUrl, getAuthor, getWork, searchAny as searchAnyText, searchByAuthor, searchWorks, textOf, wikidataBirthplace, wikidataWorks } from './openlibrary';
import { useStore, type Change } from './store';
import type { Author, Book, CacheRow, Series } from './types';
import { nameKey, norm, now, sortTitle, uid } from './util';

export interface ReviewItem {
  bookId: string;
  kind: 'match' | 'year' | 'wdyear';
  fa?: FirstAppeared;
  cand: Candidate | null;
  others: Candidate[];
  titleFix?: string;
  authorFix?: { from: string; to: string };
  /** "Series: Book" title: the book's own name and its series. */
  series?: { series: string; name: string };
  heldYear?: number;
}

/** A year the Wikidata check changed, kept so you can see it and put it back. */
export interface YearChange { bookId: string; from: { year: number | null; approx: boolean; source: string | null }; to: { year: number; approx: boolean }; label: string; qid: string }

interface RunState { running: boolean; phase: 'books' | 'years' | 'authors' | 'idle'; done: number; total: number; applied: number; review: number; none: number; error: string | null; current: string }
interface Enricher {
  state: RunState;
  start(): void;
  pause(): void;
  /** Search results for one book, best first. */
  candidatesFor(b: Book): Promise<Candidate[]>;
  /** Fill a book in from a chosen result; optionally take the suggested title / author spelling too. */
  applyCandidate(b: Book, c: Candidate, opts?: { fixTitle?: string; fixAuthor?: { from: string; to: string }; year?: number | null; series?: { series: string; name: string } }): Promise<void>;
  /** Free search (what you type), for when the right book isn't among the suggestions. */
  searchFor(b: Book, text: string): Promise<Candidate[]>;
  dismissReview(bookId: string): Promise<void>;
  /** When this book first appeared, per Wikidata (null if Wikidata doesn't know it). */
  firstAppearedFor(b: Book): Promise<FirstAppeared | null>;
  /** Puts Wikidata's year on a book (from a review), or puts back the year it replaced. */
  acceptYear(bookId: string, fa: FirstAppeared): Promise<void>;
  undoYearChange(c: YearChange): Promise<void>;
  keepYearChanges(bookIds: string[]): Promise<void>;
}

const Ctx = createContext<Enricher | null>(null);
export const useEnricher = () => {
  const e = useContext(Ctx);
  if (!e) throw new Error('useEnricher outside EnrichProvider');
  return e;
};

const idle: RunState = { running: false, phase: 'idle', done: 0, total: 0, applied: 0, review: 0, none: 0, error: null, current: '' };
const cacheRow = (id: string, source: string, payload: unknown): CacheRow => ({ id, source, query: id, payload, fetched_at: now() });

export function EnrichProvider({ children }: { children: ReactNode }) {
  const st = useStore();
  const ref = useRef(st);
  ref.current = st;
  const [state, setState] = useState<RunState>(idle);
  const stop = useRef(false);

  const authorsOf = (bookId: string) => (ref.current.ix.authorsByBook.get(bookId) ?? []);

  const candidatesFor = useCallback(async (b: Book): Promise<Candidate[]> => {
    const names = authorsOf(b.id).map((a) => a.name);
    const ours = { title: b.title, authors: names };
    let docs = await searchWorks(b.title, names[0]);
    const sp = splitSeries(b.title);
    if (sp) docs = docs.concat(await searchWorks(sp.name, names[0]));
    let cands = rankCandidates(docs, ours);
    if (!cands.length || cands[0].score < 0.85) {
      docs = docs.concat(await searchWorks(b.title));
      if (names[0]) docs = docs.concat(await searchByAuthor(names[0])); // catches misspelt titles
    }
    const seen = new Set<string>();
    return rankCandidates(docs.filter((d) => !seen.has(d.key) && seen.add(d.key)), ours);
  }, []);

  const searchFor = useCallback(async (b: Book, text: string): Promise<Candidate[]> => {
    const names = authorsOf(b.id).map((a) => a.name);
    const docs = await searchAnyText(text);
    // Keep Open Library's own order for what you typed, but fold duplicate works together
    return rankCandidates(docs, { title: text, authors: names });
  }, []);

  /** Changes that put a book in a series (reusing one with the same name). */
  const seriesChanges = (seriesName: string): { changes: Change[]; id: string } => {
    const have = ref.current.data.bk_series.find((x) => norm(x.name) === norm(seriesName));
    if (have) return { changes: [], id: have.id };
    const t = now();
    const row: Series = { id: uid(), name: seriesName, description: null, created_at: t, updated_at: t };
    return { changes: [{ table: 'bk_series', before: null, after: row }], id: row.id };
  };

  /** Changes that link our authors to Open Library's, and fix an author's spelling if asked. */
  const authorChanges = (b: Book, c: Candidate, fixAuthor?: { from: string; to: string }): Change[] => {
    const out: Change[] = [];
    for (const a of authorsOf(b.id)) {
      let next: Author = a;
      if (fixAuthor && nameKey(a.name) === nameKey(fixAuthor.from)) {
        const parts = fixAuthor.to.trim().split(/\s+/);
        next = { ...next, name: fixAuthor.to.trim(), sort_name: parts.length > 1 ? `${parts[parts.length - 1]}, ${parts.slice(0, -1).join(' ')}` : fixAuthor.to.trim() };
      }
      if (!next.ol_author_id) {
        const i = c.authors.findIndex((n) => nameKey(n) === nameKey(next.name) || n.split(' ').pop()?.toLowerCase() === next.name.split(' ').pop()?.toLowerCase());
        if (i >= 0 && c.authorKeys[i]) next = { ...next, ol_author_id: c.authorKeys[i] };
      }
      if (next !== a) out.push({ table: 'bk_authors', before: a, after: { ...next, updated_at: now() } });
    }
    return out;
  };

  const bookChange = (b: Book, patch: Partial<Book>): Change => {
    const imported = { ...b.imported };
    for (const [k, v] of Object.entries(patch)) if (k !== 'imported') imported[k] = v;
    return { table: 'bk_books', before: b, after: { ...applyBookPatch(b, patch), imported, status: b.status, status_locked: b.status_locked, updated_at: now() } };
  };

  const removeRow = (id: string): Change[] => {
    const r = ref.current.data.bk_cache.find((x) => x.id === id);
    return r ? [{ table: 'bk_cache', before: r, after: null }] : [];
  };
  const putRow = (row: CacheRow): Change => ({ table: 'bk_cache', before: ref.current.data.bk_cache.find((x) => x.id === row.id) ?? null, after: row });

  const firstAppearedFor = useCallback(async (b: Book): Promise<FirstAppeared | null> => {
    const names = authorsOf(b.id).map((a) => a.name);
    const sp = splitSeries(b.title);
    if (sp && names.length) {
      const named = pickFirstAppeared({ title: sp.name, authors: names }, await wikidataWorks(sp.name, true));
      if (named) return named;
    }
    const main = b.title.split(':')[0].trim();
    let fa = pickFirstAppeared({ title: b.title, authors: names }, await wikidataWorks(main, names.length > 0));
    if (!fa && sortTitle(main) !== main) fa = pickFirstAppeared({ title: b.title, authors: names }, await wikidataWorks(sortTitle(main), names.length > 0));
    return fa;
  }, []);

  /** The year patch for a Wikidata result. A full date only comes with it when Wikidata has one; a date that no longer fits the year is cleared. */
  const yearPatch = (b: Book, fa: FirstAppeared): Partial<Book> => {
    const p: Partial<Book> = { wikidata_id: fa.qid, pub_year: fa.year, pub_year_approx: fa.approx, pub_year_source: 'wikidata' };
    if (fa.date) p.pub_date = fa.date;
    else if (b.pub_date && !b.pub_date.startsWith(String(fa.year))) p.pub_date = null;
    return p;
  };

  /** Checks one book's year against Wikidata and applies the rule (your own years are never touched). */
  const checkYear = async (b0: Book): Promise<'set' | 'changed' | 'review' | 'kept' | 'none'> => {
    const fa = await firstAppearedFor(b0);
    const b = ref.current.ix.books.get(b0.id) ?? b0;
    const mark = (status: string) => putRow(cacheRow(`wd:${b.id}`, 'wd', { status, qid: fa?.qid ?? null }));
    if (!fa) { await ref.current.commit('Year check', [mark('none')], { quiet: true, noUndo: true }); return 'none'; }
    if (b.pub_year_source === 'you') {
      await ref.current.commit('Year check', [...(b.wikidata_id ? [] : [bookChange(b, { wikidata_id: fa.qid })]), mark('kept')], { quiet: true, noUndo: true });
      return 'kept';
    }
    const same = b.pub_year === fa.year && b.pub_year_approx === fa.approx;
    if (!same && !fa.strong) {
      const item: ReviewItem = { bookId: b.id, kind: 'wdyear', cand: null, others: [], fa };
      await ref.current.commit('Year check', [putRow(cacheRow(`review:${b.id}`, 'review', item)), mark('review')], { quiet: true, noUndo: true });
      return 'review';
    }
    const changes: Change[] = [bookChange(b, yearPatch(b, fa)), mark(same ? 'same' : 'changed')];
    if (!same && b.pub_year !== null) {
      const log: YearChange = { bookId: b.id, from: { year: b.pub_year, approx: b.pub_year_approx, source: b.pub_year_source }, to: { year: fa.year, approx: fa.approx }, label: fa.label, qid: fa.qid };
      changes.push(putRow(cacheRow(`wdlog:${b.id}`, 'wdlog', log)));
    }
    // An "ancient year" question from Open Library is answered now
    const pending = ref.current.data.bk_cache.find((r) => r.id === `review:${b.id}`);
    if (pending && (pending.payload as ReviewItem).kind === 'year') changes.push({ table: 'bk_cache', before: pending, after: null });
    await ref.current.commit('Year check', changes, { quiet: true, noUndo: true });
    return same ? 'set' : 'changed';
  };

  const acceptYear = useCallback(async (bookId: string, fa: FirstAppeared) => {
    const b = ref.current.ix.books.get(bookId);
    if (!b) return;
    await ref.current.commit(`Year set for “${b.title}”`, [bookChange(b, yearPatch(b, fa)), ...removeRow(`review:${bookId}`), putRow(cacheRow(`wd:${bookId}`, 'wd', { status: 'accepted', qid: fa.qid }))]);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const undoYearChange = useCallback(async (c: YearChange) => {
    const b = ref.current.ix.books.get(c.bookId);
    if (!b) return;
    await ref.current.commit(`Year put back for “${b.title}”`, [
      bookChange(b, { pub_year: c.from.year, pub_year_approx: c.from.approx, pub_year_source: 'you' }), ...removeRow(`wdlog:${c.bookId}`),
    ]);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const keepYearChanges = useCallback(async (ids: string[]) => {
    await ref.current.commit('Kept', ids.flatMap((id) => removeRow(`wdlog:${id}`)), { quiet: true, noUndo: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const applyCandidate = useCallback(async (b0: Book, c: Candidate, opts: { fixTitle?: string; fixAuthor?: { from: string; to: string }; year?: number | null; series?: { series: string; name: string } } = {}) => {
    const b = ref.current.ix.books.get(b0.id) ?? b0;
    const work = await getWork(c.key).catch(() => null);
    // Picking a result by hand replaces what an earlier (wrong) match filled in
    const { patch } = fillPatch({ ...b, ol_work_id: null }, c, { description: textOf(work?.description) });
    if (opts.fixTitle) patch.title = opts.fixTitle;
    const extra: Change[] = [];
    if (opts.series) {
      const sc = seriesChanges(opts.series.series);
      extra.push(...sc.changes);
      patch.title = opts.series.name;
      patch.series_id = sc.id;
    }
    if (opts.year !== undefined && b.pub_year === null) patch.pub_year = opts.year;
    // Picking a result by hand replaces the cover even if there was one (unless you set your own)
    if (c.cover && !b.cover_custom_key) patch.cover_url = c.cover;
    await ref.current.commit(`Filled in “${patch.title ?? b.title}”`, [
      ...extra, bookChange(b, patch), ...authorChanges(b, c, opts.fixAuthor),
      ...removeRow(`review:${b.id}`), putRow(cacheRow(`match:${b.id}`, 'match', { status: 'applied', key: c.key })),
    ]);
    // Check the year with the book as it is now (its title may just have been corrected)
    if (opts.year === undefined) await checkYear(ref.current.ix.books.get(b.id) ?? { ...b, ...patch }).catch(() => undefined);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const dismissReview = useCallback(async (bookId: string) => {
    await ref.current.commit('Skipped', [...removeRow(`review:${bookId}`), putRow(cacheRow(`match:${bookId}`, 'match', { status: 'skipped' }))], { quiet: true });
  }, []);

  /** Looks up one book and files the result: filled in, waiting for review, or not found. */
  const processBook = async (b: Book): Promise<'applied' | 'review' | 'none'> => {
    const names = authorsOf(b.id).map((a) => a.name);
    const cands = await candidatesFor(b);
    const v = judge({ title: b.title, authors: names }, cands);
    if (v.kind === 'none') {
      await ref.current.commit('Looked up', [putRow(cacheRow(`match:${b.id}`, 'match', { status: 'none' }))], { quiet: true, noUndo: true });
      return 'none';
    }
    if (v.kind === 'review') {
      const item: ReviewItem = { bookId: b.id, kind: 'match', cand: v.cand, others: v.others, titleFix: v.titleFix, authorFix: v.authorFix, series: v.series };
      await ref.current.commit('Looked up', [putRow(cacheRow(`review:${b.id}`, 'review', item)), putRow(cacheRow(`match:${b.id}`, 'match', { status: 'review' }))], { quiet: true, noUndo: true });
      return 'review';
    }
    const work = await getWork(v.cand.key).catch(() => null);
    const held = yearNeedsReview(b);
    const fresh = ref.current.ix.books.get(b.id) ?? b;
    const { patch, heldYear } = fillPatch(fresh, v.cand, { description: textOf(work?.description) }, { yearNeedsReview: held });
    const seriesExtra: Change[] = [];
    if (v.series) {
      // "The Dark Tower: The Gunslinger" becomes "The Gunslinger", in the series "The Dark Tower"
      const sc = seriesChanges(v.series.series);
      seriesExtra.push(...sc.changes);
      patch.title = v.series.name;
      patch.series_id = sc.id;
    }
    const changes: Change[] = [...seriesExtra, bookChange(fresh, patch), ...authorChanges(fresh, v.cand), putRow(cacheRow(`match:${b.id}`, 'match', { status: 'applied', key: v.cand.key }))];
    if (held) changes.push(putRow(cacheRow(`review:${b.id}`, 'review', { bookId: b.id, kind: 'year', cand: v.cand, others: [], heldYear: heldYear ?? undefined } satisfies ReviewItem)));
    await ref.current.commit('Filled in details', changes, { quiet: true, noUndo: true });
    return held ? 'review' : 'applied';
  };

  const processAuthor = async (a: Author) => {
    const d = await getAuthor(a.ol_author_id!);
    const qid = d?.remote_ids?.wikidata;
    const birthplace = qid && !a.birthplace ? await wikidataBirthplace(qid).catch(() => null) : null;
    const fresh = ref.current.ix.authors.get(a.id) ?? a;
    const patch: Partial<Author> = {};
    if (!fresh.born && d?.birth_date) patch.born = d.birth_date;
    if (!fresh.died && d?.death_date) patch.died = d.death_date;
    if (!fresh.bio && textOf(d?.bio)) patch.bio = textOf(d?.bio);
    if (!fresh.photo_url && d?.photos?.find((p) => p > 0)) patch.photo_url = authorPhotoUrl(d.photos.find((p) => p > 0)!);
    if (!fresh.wikidata_id && qid) patch.wikidata_id = qid;
    if (!fresh.birthplace && birthplace) patch.birthplace = birthplace;
    const imported = { ...fresh.imported, ...patch };
    await ref.current.commit('Author details', [
      ...(Object.keys(patch).length ? [{ table: 'bk_authors' as const, before: fresh, after: { ...fresh, ...patch, imported, updated_at: now() } }] : []),
      putRow(cacheRow(`author:${a.id}`, 'author', { status: d ? 'done' : 'none' })),
    ], { quiet: true, noUndo: true });
  };

  /**
   * One-off repair (Dec 2026): before the lookups understood "Series: Book" titles, all 13 Wheel of Time books (and the
   * Dark Tower, Lord of the Rings) were matched to the SERIES and given its cover and year. This clears those matches,
   * puts back the years that were replaced, and re-queues every unanswered suggestion under the new rules.
   */
  const repairOnce = async () => {
    const cur = ref.current;
    if (cur.setting('repair.series.v1', false)) return;
    const groups = new Map<string, Book[]>();
    for (const b of cur.data.bk_books) if (b.ol_work_id && b.title.includes(':')) groups.set(b.ol_work_id, [...(groups.get(b.ol_work_id) ?? []), b]);
    const bad = [...groups.values()].filter((g) => g.length >= 3).flat();
    const changes: Change[] = [];
    const rowById = new Map(cur.data.bk_cache.map((r) => [r.id, r]));
    const drop = (id: string) => { const r = rowById.get(id); if (r) { changes.push({ table: 'bk_cache', before: r, after: null }); rowById.delete(id); } };
    for (const b of bad) {
      const log = rowById.get(`wdlog:${b.id}`)?.payload as YearChange | undefined;
      const imported = { ...b.imported };
      for (const k of ['ol_work_id', 'wikidata_id', 'cover_url', 'pages', 'description', 'language', 'subtitle', 'pub_date']) delete imported[k];
      const after: Book = {
        ...b, ol_work_id: null, wikidata_id: null, cover_url: null, pages: null, description: null, language: null, subtitle: null, pub_date: null,
        pub_year_source: b.pub_year_source === 'wikidata' ? 'sheet' : b.pub_year_source, imported, updated_at: now(),
      };
      if (log) { after.pub_year = log.from.year; after.pub_year_approx = log.from.approx; after.pub_year_source = log.from.source; imported.pub_year = log.from.year; }
      changes.push({ table: 'bk_books', before: b, after });
      for (const k of ['wdlog', 'wd', 'match', 'review']) drop(`${k}:${b.id}`);
    }
    for (const r of [...rowById.values()]) {
      if (r.source === 'review' && (r.payload as ReviewItem).kind === 'match') { drop(r.id); drop(`match:${(r.payload as ReviewItem).bookId}`); }
    }
    if (changes.length) await cur.commit('Repaired series matches', changes, { quiet: true, noUndo: true });
    cur.saveSetting('repair.series.v1', true);
  };

  const start = useCallback(() => {
    if (state.running) return;
    stop.current = false;
    void (async () => {
      await repairOnce();
      const looked = () => new Set(ref.current.data.bk_cache.filter((r) => r.source === 'match').map((r) => r.id.slice(6)));
      const todo = ref.current.data.bk_books.filter((b) => !looked().has(b.id) && !b.ol_work_id);
      setState({ ...idle, running: true, phase: 'books', total: todo.length });
      let applied = 0, review = 0, none = 0;
      try {
        for (let i = 0; i < todo.length; i++) {
          if (stop.current) break;
          const b = ref.current.ix.books.get(todo[i].id);
          if (!b) continue;
          setState((s) => ({ ...s, current: b.title }));
          let r: 'applied' | 'review' | 'none';
          try { r = await processBook(b); } catch (e) {
            if (String((e as Error).message).includes('isn’t answering')) throw e;
            console.warn('Lookup failed for', b.title, e);
            continue;
          }
          if (r === 'applied') applied++; else if (r === 'review') review++; else none++;
          setState((s) => ({ ...s, done: i + 1, applied, review, none }));
        }
        if (!stop.current) {
          const checked = new Set(ref.current.data.bk_cache.filter((r) => r.source === 'wd').map((r) => r.id.slice(3)));
          const books = ref.current.data.bk_books.filter((b) => !checked.has(b.id));
          setState((s) => ({ ...s, phase: 'years', done: 0, total: books.length }));
          for (let i = 0; i < books.length; i++) {
            if (stop.current) break;
            const b = ref.current.ix.books.get(books[i].id);
            if (!b) continue;
            setState((s) => ({ ...s, current: b.title }));
            try { await checkYear(b); } catch (e) {
              // Skip a book that trips up (bad data, a timeout) rather than stopping the whole run; it's retried next time
              if (String((e as Error).message).includes('isn’t answering')) throw e;
              console.warn('Year check failed for', b.title, e);
            }
            setState((s) => ({ ...s, done: i + 1 }));
          }
        }
        if (!stop.current) {
          const doneAuthors = new Set(ref.current.data.bk_cache.filter((r) => r.source === 'author').map((r) => r.id.slice(7)));
          const authors = ref.current.data.bk_authors.filter((a) => a.ol_author_id && !doneAuthors.has(a.id));
          setState((s) => ({ ...s, phase: 'authors', done: 0, total: authors.length }));
          for (let i = 0; i < authors.length; i++) {
            if (stop.current) break;
            setState((s) => ({ ...s, current: authors[i].name }));
            await processAuthor(authors[i]);
            setState((s) => ({ ...s, done: i + 1 }));
          }
        }
        setState((s) => ({ ...s, running: false, phase: stop.current ? s.phase : 'idle', current: '' }));
      } catch (e) {
        setState((s) => ({ ...s, running: false, error: (e as Error).message, current: '' }));
      }
    })();
  }, [state.running]); // eslint-disable-line react-hooks/exhaustive-deps

  const pause = useCallback(() => { stop.current = true; }, []);

  return <Ctx.Provider value={{ state, start, pause, candidatesFor, searchFor, applyCandidate, dismissReview, firstAppearedFor, acceptYear, undoYearChange, keepYearChanges }}>{children}</Ctx.Provider>;
}
