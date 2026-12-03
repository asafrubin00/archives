import type { OLDoc, WDWork } from './openlibrary';
import { coverUrl } from './openlibrary';
import type { Book } from './types';
import { nameKey, norm, sortTitle } from './util';

/** Edit distance between two strings (how many letters to change). */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

const mainTitle = (t: string) => norm(sortTitle(t.split(/[:(]/)[0]));

/** 1 = same title; ~0.8 = one small spelling slip; 0 = unrelated. Ignores subtitles and a leading "The". */
export function titleScore(ours: string, theirs: string): number {
  const a = mainTitle(ours), b = mainTitle(theirs);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const dist = levenshtein(a, b);
  const ratio = 1 - dist / Math.max(a.length, b.length);
  // "Shadow over Innsmouth" vs "The Shadow over Innsmouth" is handled by sortTitle; one side containing the other is a near-match
  if (a.length > 4 && b.length > 4 && (a.includes(b) || b.includes(a))) return Math.max(ratio, 0.8);
  return ratio;
}

/** Surname: the last word, or the part before the comma in "Collins, James C."; titles like "Dr." and "Jr." ignored. */
const lastName = (n: string) => {
  if (n.includes(',')) return norm(n.split(',')[0]);
  const p = norm(n).split(' ').filter((w) => !['dr', 'jr', 'sr', 'phd', 'md', 'sir', 'prof', 'ii', 'iii'].includes(w));
  return p[p.length - 1] ?? '';
};

/**
 * "The Dark Tower: The Gunslinger" → series "The Dark Tower", book "The Gunslinger". Only a guess from the shape of
 * the title: "Sapiens: A Brief History of Humankind" splits the same way, which is why the lookups only treat the part
 * after the colon as the book's own name when a work by that exact name (and author) turns up.
 */
export function splitSeries(title: string): { series: string; name: string } | null {
  const i = title.indexOf(':');
  if (i < 0) return null;
  const series = title.slice(0, i).trim(), name = title.slice(i + 1).trim();
  if (series.length < 2 || name.length < 2) return null;
  return { series, name };
}

/** 1 = same author; ~0.85 = same surname with a small slip ("Picketty" vs "Piketty"); 0 = different. No author on our side scores 0.6. */
export function authorScore(ours: string[], theirs: string[] | undefined): number {
  if (!ours.length) return 0.6;
  if (!theirs?.length) return 0.3;
  let best = 0;
  for (const a of ours) for (const b of theirs) {
    if (nameKey(a) === nameKey(b)) return 1;
    const la = lastName(a), lb = lastName(b);
    if (la && la === lb) best = Math.max(best, 0.9);
    else if (la && lb && la.length > 3 && levenshtein(la, lb) <= Math.max(1, Math.floor(la.length / 5))) best = Math.max(best, 0.8);
  }
  return best;
}

export interface Candidate {
  key: string;
  title: string;
  subtitle: string | null;
  authors: string[];
  authorKeys: string[];
  year: number | null;
  cover: string | null;
  pages: number | null;
  language: string | null;
  editions: number;
  score: number;
}

/** Title score against the full title or, for "Series: Book" titles, the book's own name — whichever fits better. */
export function bestTitleScore(ours: string, theirs: string): number {
  const sp = splitSeries(ours);
  return Math.max(titleScore(ours, theirs), sp ? titleScore(sp.name, theirs) : 0);
}

export function toCandidate(d: OLDoc, ours: { title: string; authors: string[] }): Candidate {
  const lang = d.language?.includes('eng') ? 'English' : null;
  return {
    key: d.key, title: d.title, subtitle: d.subtitle ?? null, authors: d.author_name ?? [], authorKeys: d.author_key ?? [],
    year: d.first_publish_year ?? null, cover: d.cover_i ? coverUrl(d.cover_i, 'M') : null, pages: d.number_of_pages_median ?? null,
    language: lang, editions: d.edition_count ?? 0,
    score: Math.round((bestTitleScore(ours.title, d.title) * 0.65 + authorScore(ours.authors, d.author_name) * 0.35) * 100) / 100,
  };
}

/**
 * Open Library often holds the same work several times over (reprint publishers create duplicates). Results with the
 * same title and first author are one work: their editions are added up, the earliest year and first cover kept.
 */
export function mergeDuplicates(cands: Candidate[]): Candidate[] {
  const out: Candidate[] = [];
  const byKey = new Map<string, Candidate>();
  for (const c of cands) {
    const k = `${norm(sortTitle(c.title))}|${c.authors[0] ? nameKey(c.authors[0]) : ''}`;
    const have = byKey.get(k);
    if (!have) { const copy = { ...c }; byKey.set(k, copy); out.push(copy); continue; }
    have.editions += c.editions;
    if (c.year !== null && (have.year === null || c.year < have.year)) have.year = c.year;
    have.cover = have.cover ?? c.cover;
    have.pages = have.pages ?? c.pages;
    have.score = Math.max(have.score, c.score);
  }
  return out;
}

/** Best candidates first: by match score, then by how many editions (the real work beats a one-off reprint record). */
export function rankCandidates(docs: OLDoc[], ours: { title: string; authors: string[] }): Candidate[] {
  const sorted = docs.map((d) => toCandidate(d, ours)).sort((a, b) => b.score - a.score || b.editions - a.editions);
  return mergeDuplicates(sorted);
}

export type Verdict =
  | { kind: 'apply'; cand: Candidate; others: Candidate[]; series?: { series: string; name: string } }
  | { kind: 'review'; cand: Candidate | null; others: Candidate[]; titleFix?: string; authorFix?: { from: string; to: string }; series?: { series: string; name: string } }
  | { kind: 'none' };

/**
 * Decides what to do with a book's search results:
 * - apply: same title and author — safe to fill in
 * - review: close but not certain, or our spelling looks off — ask first
 * - none: nothing plausible
 * For "Series: Book" titles, a work named exactly like the part after the colon (same author) wins: it's that book,
 * and the part before the colon is its series. Otherwise the part before the colon is matched as usual.
 * An author fix is only suggested when the SURNAME looks misspelt ("Colins" → "Collins"); a fuller or differently
 * written name with the same surname ("Victor Frankl" / "Viktor Emil Frankl") keeps your version.
 */
export function judge(ours: { title: string; authors: string[] }, cands: Candidate[]): Verdict {
  const sp = splitSeries(ours.title);
  if (sp) {
    const named = cands.find((c) => titleScore(sp.name, c.title) === 1 && authorScore(ours.authors, c.authors) >= 0.8);
    if (named && titleScore(sp.series, named.title) < 1) {
      const others = cands.filter((c) => c !== named).slice(0, 4);
      return authorScore(ours.authors, named.authors) >= 0.9 || !ours.authors.length
        ? { kind: 'apply', cand: named, others, series: sp }
        : { kind: 'review', cand: named, others, series: sp, authorFix: surnameFix(ours.authors, named.authors) };
    }
  }
  const top = cands[0];
  if (!top || top.score < 0.55) return { kind: 'none' };
  const others = cands.slice(1, 5).filter((c) => c.score >= 0.5);
  const ts = titleScore(ours.title, top.title), as = authorScore(ours.authors, top.authors);
  const titleFix = ts < 1 && ts >= 0.75 && mainTitle(top.title) !== mainTitle(ours.title) ? top.title : undefined;
  const authorFix = surnameFix(ours.authors, top.authors);
  if (ts === 1 && as >= 0.9) return { kind: 'apply', cand: top, others };
  if (ts === 1 && !ours.authors.length) return { kind: 'review', cand: top, others };
  return { kind: 'review', cand: top, others, titleFix, authorFix };
}

/** A suggested author spelling, only when our surname is a near-miss of theirs. */
function surnameFix(ours: string[], theirs: string[]): { from: string; to: string } | undefined {
  const a = ours[0];
  if (!a || !theirs.length) return undefined;
  const la = lastName(a);
  if (theirs.some((n) => lastName(n) === la)) return undefined; // same surname: keep yours
  const near = theirs.filter((n) => !n.includes(',')).find((n) => la.length > 3 && levenshtein(lastName(n), la) <= Math.max(1, Math.floor(la.length / 5)))
    ?? theirs.find((n) => la.length > 3 && levenshtein(lastName(n), la) <= Math.max(1, Math.floor(la.length / 5)));
  if (!near) return undefined;
  // Keep the shape of your name, fixing only the surname: "Jim Colins" → "Jim Collins", not "Collins, James C."
  const fixedSurname = near.includes(',') ? near.split(',')[0].trim() : near.trim().split(/\s+/).pop()!;
  const parts = a.trim().split(/\s+/);
  parts[parts.length - 1] = fixedSurname;
  return { from: a, to: parts.join(' ') };
}

/** What a match would fill in on a book: empty fields only, never anything already there. */
export function fillPatch(b: Book, c: Candidate, extra: { description?: string | null } = {}, opts: { yearNeedsReview?: boolean } = {}): { patch: Partial<Book>; heldYear: number | null } {
  const p: Partial<Book> = {};
  let heldYear: number | null = null;
  if (!b.ol_work_id) p.ol_work_id = c.key;
  if (b.pub_year === null && c.year !== null) {
    if (opts.yearNeedsReview) heldYear = c.year; else { p.pub_year = c.year; p.pub_year_source = 'openlibrary'; }
  }
  if (!b.subtitle && c.subtitle && norm(c.subtitle) !== norm(b.title)) p.subtitle = c.subtitle;
  if (!b.cover_url && c.cover) p.cover_url = c.cover;
  if (!b.pages && c.pages) p.pages = c.pages;
  if (!b.language && c.language) p.language = c.language;
  if (!b.description && extra.description) p.description = extra.description;
  return { patch: p, heldYear };
}

/**
 * Ancient and undated books from the Library sheet (year 0 there) get their year checked by hand:
 * Open Library's "first published" is the first PRINTED edition — 1946 for the Iliad.
 */
export function yearNeedsReview(b: Book): boolean {
  return b.source === 'sheet' && b.pub_year === null && !b.recommended_by;
}

// ——— When a work first appeared (Wikidata) ———


export interface FirstAppeared { qid: string; label: string; year: number; date: string | null; approx: boolean; basis: 'published' | 'written'; links: number; strong: boolean }

/** "1936-02-01T00:00:00Z" (or "+1936-…") → year 1936, date by precision (11 = day, 10 = month, 9 = year, 8 = decade, 7 = century). "-0800-…" → 800 BC. */
export function parseWDTime(time: string, prec: number): { year: number; date: string | null; approx: boolean } | null {
  // The query service writes AD dates without a sign ("1936-01-01T00:00:00Z") and BC ones with "-"
  const m = /^([+-]?)(\d+)-(\d{2})-(\d{2})/.exec(time);
  if (!m) return null;
  const year = (m[1] === '-' ? -1 : 1) * Number(m[2]);
  if (!year) return null;
  const date = year > 0 && prec >= 11 ? `${String(year).padStart(4, '0')}-${m[3]}-${m[4]}` : year > 0 && prec === 10 ? `${String(year).padStart(4, '0')}-${m[3]}` : null;
  return { year, date, approx: prec <= 8 };
}

const earliest = (xs: { time: string; prec: number }[]) => xs
  .map((x) => parseWDTime(x.time, x.prec)).filter((x): x is NonNullable<typeof x> => !!x)
  .sort((a, b) => a.year - b.year || (a.date ?? '').localeCompare(b.date ?? ''))[0] ?? null;

/**
 * The rule for every book: the year is when the text was FIRST AVAILABLE TO THE PUBLIC TO READ — the earliest
 * publication date Wikidata lists (a magazine serial counts, the original language counts). Works never "published"
 * in that sense (ancient texts) fall back to when they were written, marked "c.".
 * Needs the same title (subtitle and "The" aside) and, when we know the author, the same author.
 */
export function pickFirstAppeared(ours: { title: string; authors: string[] }, items: WDWork[]): FirstAppeared | null {
  let best: { w: WDWork; as: number } | null = null;
  for (const w of items) {
    if (/^Q\d+$/.test(w.label)) continue; // no English name: not something to trust
    if (titleScore(ours.title, w.label) < 1) continue;
    const as = ours.authors.length ? authorScore(ours.authors, w.authors) : 0.6;
    if (ours.authors.length && as < 0.8) continue;
    // Dates Wikidata marks as "unknown value", or year 0, don't parse — an item needs at least one real date
    if (!earliest(w.pubs) && !earliest(w.incs)) continue;
    if (!best || as > best.as || (as === best.as && w.links > best.w.links)) best = { w, as };
  }
  if (!best) return null;
  const pub = earliest(best.w.pubs);
  const inc = earliest(best.w.incs);
  const use = pub ?? inc;
  if (!use) return null;
  const basis = pub ? 'published' : 'written';
  return {
    qid: best.w.qid, label: best.w.label, year: use.year, date: use.date, approx: use.approx || basis === 'written', basis, links: best.w.links,
    strong: best.as >= 0.9 || (!ours.authors.length && best.w.links >= 10),
  };
}
