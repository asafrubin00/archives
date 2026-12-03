import { get, set } from 'idb-keyval';

/** One work as Open Library's search returns it (only the fields we ask for). */
export interface OLDoc {
  key: string; // "/works/OL893414W"
  title: string;
  subtitle?: string;
  author_name?: string[];
  author_key?: string[];
  first_publish_year?: number;
  cover_i?: number;
  number_of_pages_median?: number;
  language?: string[];
  edition_count?: number;
}

export interface OLWork { description?: string | { value: string }; covers?: number[]; first_publish_date?: string; subjects?: string[] }
export interface OLAuthor { name?: string; birth_date?: string; death_date?: string; bio?: string | { value: string }; photos?: number[]; remote_ids?: { wikidata?: string } }

const FIELDS = 'key,title,subtitle,author_name,author_key,first_publish_year,cover_i,number_of_pages_median,language,edition_count';
const BASE = 'https://openlibrary.org';
const GAP = 1100; // Open Library asks for about one request a second

let last = 0;
let chain: Promise<unknown> = Promise.resolve();

/** Fetches JSON one request at a time, about a second apart, retrying when Open Library is busy. Results are kept on this device. */
async function getJSON<T>(url: string): Promise<T | null> {
  const cacheKey = `ol:${url}`;
  try {
    const hit = await get(cacheKey);
    if (hit) return hit as T;
  } catch { /* storage unavailable: just fetch */ }
  const run = async (): Promise<T | null> => {
    for (let attempt = 0; attempt < 4; attempt++) {
      const wait = last + GAP * (attempt + 1) - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      last = Date.now();
      try {
        const res = await fetch(url, { headers: { Accept: 'application/json' } });
        if (res.status === 404) return null;
        if (res.status === 429 || res.status >= 500) continue;
        if (!res.ok) return null;
        const data = (await res.json()) as T;
        void set(cacheKey, data).catch(() => undefined);
        return data;
      } catch { /* network blip or rate-limit without CORS headers: wait longer and retry */ }
    }
    throw new Error('Open Library isn’t answering right now');
  };
  const p = chain.then(run, run);
  chain = p.catch(() => undefined);
  return p;
}

export async function searchWorks(title: string, author?: string, limit = 6): Promise<OLDoc[]> {
  const q = new URLSearchParams({ title: title.split(':')[0].trim(), limit: String(limit), fields: FIELDS });
  if (author) q.set('author', author);
  const r = await getJSON<{ docs: OLDoc[] }>(`${BASE}/search.json?${q}`);
  return r?.docs ?? [];
}

/** Free-text search, for the Add book box. */
export async function searchAny(text: string, limit = 12): Promise<OLDoc[]> {
  const q = new URLSearchParams({ q: text, limit: String(limit), fields: FIELDS });
  const r = await getJSON<{ docs: OLDoc[] }>(`${BASE}/search.json?${q}`);
  return r?.docs ?? [];
}

/** An author's best-known works — used to catch misspelt titles. */
export async function searchByAuthor(author: string, limit = 60): Promise<OLDoc[]> {
  const q = new URLSearchParams({ author, limit: String(limit), fields: FIELDS, sort: 'editions' });
  const r = await getJSON<{ docs: OLDoc[] }>(`${BASE}/search.json?${q}`);
  return r?.docs ?? [];
}

export const getWork = (key: string) => getJSON<OLWork>(`${BASE}${key}.json`);
export const getAuthor = (key: string) => getJSON<OLAuthor>(`${BASE}/authors/${key}.json`);

/** Birthplace from Wikidata (P19), as a readable name. */
export async function wikidataBirthplace(qid: string): Promise<string | null> {
  const e = await getJSON<{ entities: Record<string, { claims?: Record<string, { mainsnak?: { datavalue?: { value?: { id?: string } } } }[]> }> }>(
    `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qid}&props=claims&format=json&origin=*`);
  const place = e?.entities?.[qid]?.claims?.P19?.[0]?.mainsnak?.datavalue?.value?.id;
  if (!place) return null;
  const l = await getJSON<{ entities: Record<string, { labels?: { en?: { value: string } } }> }>(
    `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${place}&props=labels&languages=en&format=json&origin=*`);
  return l?.entities?.[place]?.labels?.en?.value ?? null;
}

/** Cover image: S ≈ 45px wide (table), M ≈ 180px (grid, details), L for the big screens. `default=false` makes a missing cover fail instead of showing a blank. */
export const coverUrl = (id: number, size: 'S' | 'M' | 'L' = 'M') => `https://covers.openlibrary.org/b/id/${id}-${size}.jpg?default=false`;
export const authorPhotoUrl = (id: number) => `https://covers.openlibrary.org/a/id/${id}-M.jpg?default=false`;
export const textOf = (v: string | { value: string } | undefined) => (typeof v === 'string' ? v : v?.value ?? '').replace(/\r\n/g, '\n').replace(/\(\[source\].*?\)|\[source\]\[\d+\]|-{3,}[\s\S]*$/g, '').trim() || null;

/** One Wikidata item for a written work (editions and translations are left out), with every publication and "written" date it lists. */
export interface WDWork { qid: string; label: string; authors: string[]; links: number; pubs: { time: string; prec: number }[]; incs: { time: string; prec: number }[] }

/**
 * Searches Wikidata for works with this title. With requireAuthor, only items that list an author (P50) — that
 * keeps out films, albums and places with the same name.
 */
export async function wikidataWorks(title: string, requireAuthor: boolean): Promise<WDWork[]> {
  const safe = title.replace(/["\\]/g, ' ').trim();
  if (!safe) return [];
  const query = `SELECT ?item ?itemLabel ?authorLabel ?links ?pub ?pubPrec ?inc ?incPrec WHERE {
  SERVICE wikibase:mwapi { bd:serviceParam wikibase:endpoint "www.wikidata.org"; wikibase:api "EntitySearch"; mwapi:search "${safe}"; mwapi:language "en"; mwapi:limit "25". ?item wikibase:apiOutputItem mwapi:item. }
  FILTER NOT EXISTS { ?item wdt:P629 ?editionOf }
  ${requireAuthor ? '?item wdt:P50 ?author .' : 'OPTIONAL { ?item wdt:P50 ?author }'}
  OPTIONAL { ?item p:P577/psv:P577 [ wikibase:timeValue ?pub; wikibase:timePrecision ?pubPrec ] }
  OPTIONAL { ?item p:P571/psv:P571 [ wikibase:timeValue ?inc; wikibase:timePrecision ?incPrec ] }
  ?item wikibase:sitelinks ?links .
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
} LIMIT 120`;
  const r = await getJSON<{ results: { bindings: Record<string, { value: string }>[] } }>(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(query)}`);
  const byId = new Map<string, WDWork>();
  for (const b of r?.results.bindings ?? []) {
    const qid = b.item.value.split('/').pop()!;
    const w = byId.get(qid) ?? { qid, label: b.itemLabel?.value ?? qid, authors: [], links: Number(b.links?.value ?? 0), pubs: [], incs: [] };
    if (b.authorLabel && !w.authors.includes(b.authorLabel.value)) w.authors.push(b.authorLabel.value);
    if (b.pub && !w.pubs.some((x) => x.time === b.pub.value)) w.pubs.push({ time: b.pub.value, prec: Number(b.pubPrec?.value ?? 9) });
    if (b.inc && !w.incs.some((x) => x.time === b.inc.value)) w.incs.push({ time: b.inc.value, prec: Number(b.incPrec?.value ?? 9) });
    byId.set(qid, w);
  }
  return [...byId.values()];
}

export interface OLAuthorHit { key: string; name: string; birth_date?: string; death_date?: string; top_work?: string; work_count?: number }

/** Authors by name, for linking an author to Open Library when the book lookups didn't. */
export async function searchAuthors(name: string): Promise<OLAuthorHit[]> {
  const r = await getJSON<{ docs: OLAuthorHit[] }>(`${BASE}/search/authors.json?q=${encodeURIComponent(name)}&limit=8`);
  return r?.docs ?? [];
}

/** Everything Open Library has by an author, best-known first (most editions). */
export async function worksByAuthor(authorKey: string): Promise<OLDoc[]> {
  const out: OLDoc[] = [];
  for (let page = 1; page <= 3; page++) {
    const q = new URLSearchParams({ author_key: authorKey, limit: '500', page: String(page), fields: FIELDS, sort: 'editions' });
    const r = await getJSON<{ docs: OLDoc[]; numFound?: number }>(`${BASE}/search.json?${q}`);
    const docs = r?.docs ?? [];
    out.push(...docs);
    if (docs.length < 500) break;
  }
  return out;
}
