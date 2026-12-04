import { levenshtein, titleScore, type Candidate } from './match';
import type { ReviewItem } from './enrich';
import { norm } from './util';

// Accepting held matches without looking. Only when it's clearly the same book and the only differences are slips
// of spelling: "Farenheit 451" → Fahrenheit 451, "Charles Bukowksi" → Charles Bukowski. Anything that turns the book
// into something else (a study guide, a box set, a translation, a different author) stays for you to decide.

export interface Pick { cand: Candidate; fixTitle?: string; fixAuthor?: { from: string; to: string } }

const digits = (s: string) => s.replace(/\D/g, '');
/** Drops a trailing "(… Book 2)" or "[12 stories]" that Open Library adds to some titles. */
const bare = (t: string) => t.replace(/\s*[([][^)\]]*[)\]]\s*$/, '').trim();
const key = (t: string) => norm(t).replace(/^(the|a|an) /, '');

/** Same title, allowing small spelling slips but never a different number (Fight Club vs Fight Club 2). */
export function sameTitle(ours: string, theirs: string): boolean {
  const a = key(ours.split(':')[0]), b = key(bare(theirs).split(':')[0]);
  if (!a || !b) return false;
  if (digits(a) !== digits(b)) return false;
  if (a === b || titleScore(ours, theirs) >= 0.97) return true;
  return levenshtein(a, b) <= Math.max(1, Math.min(3, Math.round(a.length * 0.12)));
}

const surname = (n: string) => norm(n).split(' ').filter(Boolean).pop() ?? '';
const initial = (n: string) => norm(n).replace(/^(dr|mr|mrs|ms|sir|prof) /, '')[0] ?? '';

/** Same person, allowing a slip in the surname: Bukowksi/Bukowski, Stryton/Styron. */
export function samePerson(ours: string, theirs: string): boolean {
  const a = surname(ours);
  if (!a) return false;
  // Any of their names can carry our surname: "Miguel Cervantes" is "Miguel de Cervantes Saavedra"
  const parts = norm(theirs).split(' ').filter((t) => t.length > 1);
  const d = Math.min(...parts.map((t) => levenshtein(a, t)));
  if (!parts.length || d > (a.length <= 4 ? 0 : 2)) return false;
  const oi = ours.trim().split(/\s+/).length > 1 ? initial(ours) : '';
  return !oi || oi === initial(theirs);
}

export function confidentPick(item: ReviewItem, title: string, authors: string[]): Pick | null {
  if (item.kind !== 'match' || item.series || !authors.length) return null;
  const cands = [item.cand, ...item.others].filter((c): c is Candidate => !!c);
  for (const c of cands) {
    if ((c.editions ?? 0) < 3 || !c.authors?.length) continue;
    if (!sameTitle(title, c.title)) continue;
    const matched = authors.map((a) => c.authors.find((x) => samePerson(a, x)));
    if (matched.some((m) => !m)) continue;
    const pick: Pick = { cand: c };
    let clean = bare(c.title);
    // Keep your "The" if Open Library leaves it off (The War of the Worlds, not War of the Worlds)
    const art = title.match(/^(the|a|an)\s/i)?.[0];
    if (art && !/^(the|a|an)\s/i.test(clean)) clean = art + clean;
    if (key(title.split(':')[0]) !== key(clean.split(':')[0])) pick.fixTitle = clean;
    const i = authors.findIndex((a, k) => norm(a) !== norm(matched[k]!));
    if (i >= 0 && !norm(matched[i]!).split(' ').includes(surname(authors[i]))) pick.fixAuthor = { from: authors[i], to: matched[i]! };
    return pick;
  }
  return null;
}
