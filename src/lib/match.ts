import type { OLDoc } from './openlibrary';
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

const lastName = (n: string) => { const p = norm(n).split(' '); return p[p.length - 1] ?? ''; };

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

export function toCandidate(d: OLDoc, ours: { title: string; authors: string[] }): Candidate {
  const lang = d.language?.includes('eng') ? 'English' : null;
  return {
    key: d.key, title: d.title, subtitle: d.subtitle ?? null, authors: d.author_name ?? [], authorKeys: d.author_key ?? [],
    year: d.first_publish_year ?? null, cover: d.cover_i ? coverUrl(d.cover_i, 'M') : null, pages: d.number_of_pages_median ?? null,
    language: lang, editions: d.edition_count ?? 0,
    score: Math.round((titleScore(ours.title, d.title) * 0.65 + authorScore(ours.authors, d.author_name) * 0.35) * 100) / 100,
  };
}

/** Best candidates first: by match score, then by how many editions (the real work beats a one-off reprint record). */
export function rankCandidates(docs: OLDoc[], ours: { title: string; authors: string[] }): Candidate[] {
  return docs.map((d) => toCandidate(d, ours))
    .sort((a, b) => b.score - a.score || b.editions - a.editions);
}

export type Verdict =
  | { kind: 'apply'; cand: Candidate; others: Candidate[] }
  | { kind: 'review'; cand: Candidate | null; others: Candidate[]; titleFix?: string; authorFix?: { from: string; to: string } }
  | { kind: 'none' };

/**
 * Decides what to do with a book's search results:
 * - apply: same title and author — safe to fill in
 * - review: close but not certain, or our spelling looks off — ask first
 * - none: nothing plausible
 */
export function judge(ours: { title: string; authors: string[] }, cands: Candidate[]): Verdict {
  const top = cands[0];
  if (!top || top.score < 0.55) return { kind: 'none' };
  const others = cands.slice(1, 5).filter((c) => c.score >= 0.5);
  const ts = titleScore(ours.title, top.title), as = authorScore(ours.authors, top.authors);
  const titleFix = ts < 1 && ts >= 0.75 && mainTitle(top.title) !== mainTitle(ours.title) ? top.title : undefined;
  let authorFix: { from: string; to: string } | undefined;
  if (as < 1 && as >= 0.8 && ours.authors[0] && top.authors[0] && nameKey(ours.authors[0]) !== nameKey(top.authors[0])) {
    authorFix = { from: ours.authors[0], to: top.authors.find((n) => lastName(n) === lastName(ours.authors[0]) || levenshtein(lastName(n), lastName(ours.authors[0])) <= 2) ?? top.authors[0] };
  }
  if (ts === 1 && (as === 1 || (as >= 0.9 && !authorFix))) return { kind: 'apply', cand: top, others };
  if (ts === 1 && !ours.authors.length) return { kind: 'review', cand: top, others };
  return { kind: 'review', cand: top, others, titleFix, authorFix };
}

/** What a match would fill in on a book: empty fields only, never anything already there. */
export function fillPatch(b: Book, c: Candidate, extra: { description?: string | null } = {}, opts: { yearNeedsReview?: boolean } = {}): { patch: Partial<Book>; heldYear: number | null } {
  const p: Partial<Book> = {};
  let heldYear: number | null = null;
  if (!b.ol_work_id) p.ol_work_id = c.key;
  if (b.pub_year === null && c.year !== null) {
    if (opts.yearNeedsReview) heldYear = c.year; else p.pub_year = c.year;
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
