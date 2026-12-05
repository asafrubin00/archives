// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { mainEnd, mainPct, noteHtml } from './bookparts';

describe('mainEnd', () => {
  const sections = [{ size: 10 }, { size: 40 }, { size: 40 }, { size: 10 }];
  const resolveHref = (h: string) => ({ index: ['a', 'b', 'c', 'notes'].indexOf(h), anchor: () => null });
  it('stops at the first back-matter landmark', () => {
    expect(mainEnd({ sections, resolveHref, landmarks: [{ href: 'b', type: ['bodymatter'] }, { href: 'notes', type: ['backmatter', 'endnotes'] }] })).toBe(0.9);
  });
  it('is 1 when the book has no landmarks', () => { expect(mainEnd({ sections })).toBe(1); });
  it('ignores a back-matter landmark right at the start', () => {
    expect(mainEnd({ sections, resolveHref, landmarks: [{ href: 'a', type: ['index'] }] })).toBe(1);
  });
});

describe('mainPct', () => {
  it('scales to the main text and caps at 100', () => {
    expect(mainPct(0.27, 0.54)).toBe(50);
    expect(mainPct(0.8, 0.54)).toBe(100);
  });
});

describe('noteHtml', () => {
  it('keeps italics, drops attributes, links back and scripts', () => {
    const li = new DOMParser().parseFromString('<ol><li id="n1"><p class="x">See <i>Annals</i> <script>bad()</script><a href="#r1" role="doc-backlink">↩</a></p></li></ol>', 'text/html').querySelector('li')!;
    expect(noteHtml(li)).toBe('<p>See <i>Annals</i> </p>');
  });
});
