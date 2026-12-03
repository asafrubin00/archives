import type { Annotation, AnnotationKind, Book } from './types';
import type { Indexes } from './store';

// Highlights, quotes, notes and pins: shared bits for the Reader, the Notes section and book pages.

export const COLOURS = {
  yellow: { label: 'Yellow', hex: '#f2c94c' },
  green: { label: 'Green', hex: '#6fcf7a' },
  blue: { label: 'Blue', hex: '#62a8e8' },
  pink: { label: 'Pink', hex: '#ee8fb8' },
} as const;
export type Colour = keyof typeof COLOURS;
export const colourHex = (c: string | null) => COLOURS[(c ?? 'yellow') as Colour]?.hex ?? COLOURS.yellow.hex;
export const QUOTE_HEX = '#d4a24c';

export const KIND_LABEL: Record<Exclude<AnnotationKind, 'bookmark'>, string> = { highlight: 'Highlights', quote: 'Quotes', note: 'Notes', pin: 'Pins' };

/** Book order: where in the text, not when it was made. Unparseable positions go last. */
export function byPosition(compare: (a: string, b: string) => number) {
  return (a: Annotation, b: Annotation) => {
    if (!a.cfi_range || !b.cfi_range) return a.cfi_range ? -1 : b.cfi_range ? 1 : 0;
    try { return compare(a.cfi_range, b.cfi_range); } catch { return a.created_at.localeCompare(b.created_at); }
  };
}

/** Rough page number from a "p. 12" label, used only to order things when positions can't be compared. */
const pageNum = (a: Annotation) => Number(a.page_label?.match(/\d+/)?.[0] ?? 1e9);
export const byPage = (a: Annotation, b: Annotation) => pageNum(a) - pageNum(b) || a.created_at.localeCompare(b.created_at);

const authorLine = (b: Book, ix: Indexes) => (ix.authorsByBook.get(b.id) ?? []).map((a) => a.name).join(', ');
const where = (a: Annotation) => [a.chapter_label, a.page_label && `p. ${a.page_label}`].filter(Boolean).join(' · ');

/** Markdown, grouped by book and in reading order. Pastes cleanly into Notion. */
export function toMarkdown(items: Annotation[], ix: Indexes): string {
  const out: string[] = [];
  for (const [bookId, list] of groupByBook(items)) {
    const b = ix.books.get(bookId);
    if (!b) continue;
    out.push(`# ${b.title}${authorLine(b, ix) ? ` — ${authorLine(b, ix)}` : ''}`, '');
    for (const a of list) {
      if (a.kind === 'pin') out.push(`📌 **${a.pin_label || 'Pinned page'}** (${where(a) || 'page'})`);
      else if (a.text) out.push(`> ${a.text.replace(/\n+/g, '\n> ')}`, '', `— ${where(a)}${a.kind === 'quote' ? ' · quote' : ''}`);
      else out.push(`**Note** (${where(a) || 'page'})`);
      if (a.note) out.push('', a.note);
      out.push('');
    }
  }
  return out.join('\n').trim() + '\n';
}

export function toText(items: Annotation[], ix: Indexes): string {
  const out: string[] = [];
  for (const [bookId, list] of groupByBook(items)) {
    const b = ix.books.get(bookId);
    if (!b) continue;
    out.push(`${b.title.toUpperCase()}${authorLine(b, ix) ? ` by ${authorLine(b, ix)}` : ''}`, '');
    for (const a of list) {
      if (a.kind === 'pin') out.push(`[Pinned] ${a.pin_label || 'Pinned page'} (${where(a)})`);
      else if (a.text) out.push(`"${a.text}"`, `  ${where(a)}`);
      else out.push(`[Note] ${where(a)}`);
      if (a.note) out.push(`  Note: ${a.note}`);
      out.push('');
    }
  }
  return out.join('\n').trim() + '\n';
}

function groupByBook(items: Annotation[]) {
  const m = new Map<string, Annotation[]>();
  for (const a of items) m.set(a.book_id, [...(m.get(a.book_id) ?? []), a]);
  return m;
}

export function download(name: string, text: string, type = 'text/markdown') {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const a = document.createElement('a');
  a.href = url; a.download = name.replace(/[\\/:*?"<>|]+/g, '').slice(0, 120);
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const readLink = (a: Annotation) => `/read/${a.book_id}${a.cfi_range ? `?at=${encodeURIComponent(a.cfi_range)}` : ''}`;
