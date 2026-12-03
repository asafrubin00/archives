import { describe, expect, it } from 'vitest';
import { byPage, toMarkdown, toText } from './notes';
import type { Annotation, Book } from './types';
import type { Indexes } from './store';

const t = '2026-12-01T00:00:00Z';
const a = (p: Partial<Annotation>): Annotation => ({ id: Math.random().toString(), book_id: 'b1', kind: 'highlight', cfi_range: null, text: null, note: null, color: null, chapter_label: 'One', page_label: '3', pin_label: null, created_at: t, updated_at: t, ...p });
const ix = { books: new Map([['b1', { id: 'b1', title: 'The Gunslinger' } as Book]]), authorsByBook: new Map([['b1', [{ name: 'Stephen King' }]]]) } as unknown as Indexes;

describe('notes export', () => {
  it('writes Markdown grouped by book with quotes, notes and pins', () => {
    const md = toMarkdown([a({ text: 'The man in black fled', note: 'Great opening' }), a({ kind: 'pin', pin_label: 'Map', page_label: '1' }), a({ kind: 'note', note: 'Page thought' })], ix);
    expect(md).toContain('# The Gunslinger — Stephen King');
    expect(md).toContain('> The man in black fled');
    expect(md).toContain('— One · p. 3');
    expect(md).toContain('Great opening');
    expect(md).toContain('📌 **Map**');
    expect(md).toContain('**Note** (One · p. 3)');
  });
  it('writes plain text', () => {
    expect(toText([a({ kind: 'quote', text: 'Q' })], ix)).toContain('"Q"');
  });
  it('orders by page when positions are missing', () => {
    const xs = [a({ page_label: '10' }), a({ page_label: '2' })].sort(byPage);
    expect(xs.map((x) => x.page_label)).toEqual(['2', '10']);
  });
});
