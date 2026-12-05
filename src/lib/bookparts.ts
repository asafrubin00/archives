/** Book structure helpers for the reader: where the main text ends, and footnotes shown in place. */

interface Section { linear?: string; size?: number; createDocument?(): Promise<Document> }
interface Landmark { href?: string | null; type?: string[] | null }
export interface BookLike {
  sections: Section[];
  landmarks?: Landmark[] | null;
  resolveHref?(href: string): { index: number; anchor(doc: Document): Element | null } | null;
}

// Landmark types that mark the end of the text you read: notes, index and the like
const BACK = new Set(['backmatter', 'endnotes', 'rearnotes', 'footnotes', 'bibliography', 'index', 'glossary', 'colophon', 'loi', 'lot']);

/**
 * How far through the file (0–1, by size, as foliate counts it) the main text runs. Gibbon's notes are nearly half
 * the file, so without this you'd be at "50%" with the notes still to go. 1 when the book doesn't say.
 */
export function mainEnd(book: BookLike): number {
  const sizes = book.sections.map((s) => (s.linear === 'no' ? 0 : s.size ?? 0));
  const total = sizes.reduce((a, b) => a + b, 0);
  if (!total) return 1;
  let first = Infinity;
  for (const l of book.landmarks ?? []) {
    if (!l.href || !l.type?.some((t) => BACK.has(t))) continue;
    const r = book.resolveHref?.(l.href);
    if (r && r.index >= 0) first = Math.min(first, r.index);
  }
  if (!Number.isFinite(first) || first <= 0) return 1;
  const before = sizes.slice(0, first).reduce((a, b) => a + b, 0);
  const end = before / total;
  return end > 0.2 ? end : 1; // a landmark near the start is more likely a mistake than a real end
}

/** Percent through the main text. Past the end (reading the notes) counts as 100. */
export function mainPct(fraction: number, end: number): number {
  return Math.max(0, Math.min(100, Math.round((fraction / (end || 1)) * 100)));
}

const KEEP = new Set(['I', 'EM', 'B', 'STRONG', 'SUP', 'SUB', 'SMALL', 'CITE', 'ABBR', 'BR', 'P', 'Q', 'SPAN', 'A', 'BLOCKQUOTE']);
const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A note's text as safe HTML: only simple inline tags, no attributes, no links back to the text. */
export function noteHtml(el: Element): string {
  const walk = (n: Node): string => {
    if (n.nodeType === 3) return esc(n.textContent ?? '');
    if (n.nodeType !== 1) return '';
    const e = n as Element;
    const types = `${e.getAttribute('role') ?? ''} ${e.getAttributeNS('http://www.idpf.org/2007/ops', 'type') ?? ''}`;
    if (/backlink/.test(types)) return '';
    if (/^(script|style|template)$/i.test(e.localName)) return '';
    const inner = [...e.childNodes].map(walk).join('');
    const tag = e.tagName.toUpperCase().replace(/^.*:/, '');
    if (tag === 'BR') return '<br>';
    if (tag === 'A' || tag === 'SPAN' || !KEEP.has(tag)) return inner;
    return `<${tag.toLowerCase()}>${inner}</${tag.toLowerCase()}>`;
  };
  return walk(el).replace(/(\s*↩\s*)+$/u, '').trim();
}
