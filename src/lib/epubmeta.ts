// What an EPUB says about itself: title, authors, language, year. Used to fill gaps and to match files to books.

type LangMap = string | Record<string, string> | undefined;
const pick = (x: LangMap): string => (!x ? '' : typeof x === 'string' ? x : x.en ?? Object.values(x)[0] ?? '');
type Contributor = string | { name?: LangMap } | (string | { name?: LangMap })[] | undefined;
const names = (x: Contributor): string[] => (Array.isArray(x) ? x : x ? [x] : []).map((c) => (typeof c === 'string' ? c : pick(c.name))).filter(Boolean);

export interface EpubMeta { title: string; subtitle: string | null; authors: string[]; language: string | null; year: number | null; cover: Blob | null }

export async function readEpubMeta(file: Blob): Promise<EpubMeta> {
  const { makeBook } = await import('../vendor/foliate/view.js');
  const book = await makeBook(file);
  const m = book.metadata ?? {};
  let cover: Blob | null = null;
  try { cover = (await book.getCover?.()) ?? null; } catch { /* no cover */ }
  const lang = Array.isArray(m.language) ? m.language[0] : m.language;
  const year = Number(String(m.published ?? '').match(/^\d{4}/)?.[0]) || null;
  const [title, ...rest] = pick(m.title).split(/:\s+/);
  return {
    title: title?.trim() || 'Untitled',
    subtitle: (pick(m.subtitle) || rest.join(': ')).trim() || null,
    authors: names(m.author),
    language: lang ? String(lang) : null,
    year,
    cover,
  };
}

/** Undoes "Surname, First" so names match the library's. */
export const normaliseAuthor = (n: string) => (/^[^,]+,\s*[^,]+$/.test(n) ? n.replace(/^([^,]+),\s*(.+)$/, '$2 $1') : n).trim();
