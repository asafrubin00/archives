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
