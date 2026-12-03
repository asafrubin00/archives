import { describe, expect, it } from 'vitest';
import { newBook } from './books';
import { planImport, readSheet } from './importSheet';
import { authorScore, fillPatch, judge, rankCandidates, titleScore, yearNeedsReview } from './match';
import type { OLDoc } from './openlibrary';

const doc = (p: Partial<OLDoc> & { title: string }): OLDoc => ({ key: '/works/OL1W', ...p });

describe('title and author scores', () => {
  it('scores titles, ignoring subtitles and a leading article', () => {
    expect(titleScore('Dune', 'Dune')).toBe(1);
    expect(titleScore('The Shadow over Innsmouth', 'Shadow over Innsmouth')).toBe(1);
    expect(titleScore('Sapiens', 'Sapiens: A Brief History of Humankind')).toBe(1);
    expect(titleScore('Necrinomicon', 'Necronomicon')).toBeGreaterThan(0.85);
    expect(titleScore('Dune', 'Dune Messiah')).toBeLessThan(1);
    expect(titleScore('Dune', 'Emma')).toBeLessThan(0.5);
  });
  it('scores authors, catching small slips in the surname', () => {
    expect(authorScore(['Frank Herbert'], ['Frank Herbert'])).toBe(1);
    expect(authorScore(['J.R.R. Tolkien'], ['J. R. R. Tolkien'])).toBe(1);
    expect(authorScore(['Thomas Picketty'], ['Thomas Piketty'])).toBe(0.8);
    expect(authorScore(['H.P. Lovecraft'], ['Howard Phillips Lovecraft'])).toBe(0.9);
    expect(authorScore(['Frank Herbert'], ['Brian Herbert'])).toBe(0.9);
    expect(authorScore(['Jane Austen'], ['Charles Dickens'])).toBe(0);
  });
});

describe('judging matches', () => {
  it('applies an exact title + author match, preferring the work with more editions', () => {
    const c = rankCandidates([
      doc({ key: '/works/A', title: 'Dune', author_name: ['Frank Herbert'], first_publish_year: 2005, edition_count: 2 }),
      doc({ key: '/works/B', title: 'Dune', author_name: ['Frank Herbert'], first_publish_year: 1965, edition_count: 155, cover_i: 11481354 }),
      doc({ key: '/works/C', title: 'Dune Messiah', author_name: ['Frank Herbert'], edition_count: 101 }),
    ], { title: 'Dune', authors: ['Frank Herbert'] });
    const v = judge({ title: 'Dune', authors: ['Frank Herbert'] }, c);
    expect(v.kind).toBe('apply');
    if (v.kind === 'apply') { expect(v.cand.key).toBe('/works/B'); expect(v.cand.year).toBe(1965); }
  });
  it('asks before fixing a misspelt title', () => {
    const ours = { title: 'Necrinomicon', authors: ['H.P. Lovecraft'] };
    const v = judge(ours, rankCandidates([doc({ title: 'Necronomicon', author_name: ['H. P. Lovecraft'], edition_count: 30 })], ours));
    expect(v.kind).toBe('review');
    if (v.kind === 'review') expect(v.titleFix).toBe('Necronomicon');
  });
  it('asks before fixing a misspelt author', () => {
    const ours = { title: 'Capital in the Twenty-First Century', authors: ['Thomas Picketty'] };
    const v = judge(ours, rankCandidates([doc({ title: 'Capital in the Twenty-First Century', author_name: ['Thomas Piketty'] })], ours));
    expect(v.kind).toBe('review');
    if (v.kind === 'review') expect(v.authorFix).toEqual({ from: 'Thomas Picketty', to: 'Thomas Piketty' });
  });
  it('gives up when nothing is close', () => {
    const ours = { title: 'The Obscure Pamphlet', authors: ['Nobody Known'] };
    expect(judge(ours, rankCandidates([doc({ title: 'Something Else', author_name: ['Other Person'] })], ours)).kind).toBe('none');
    expect(judge(ours, []).kind).toBe('none');
  });
});

describe('filling in', () => {
  const cand = rankCandidates([doc({ key: '/works/B', title: 'Dune', author_name: ['Frank Herbert'], first_publish_year: 1965, cover_i: 7, number_of_pages_median: 605, language: ['eng'] })], { title: 'Dune', authors: ['Frank Herbert'] })[0];
  it('fills only empty fields', () => {
    const b = newBook({ title: 'Dune', pages: 412 });
    const { patch } = fillPatch(b, cand, { description: 'Desert planet.' });
    expect(patch).toMatchObject({ pub_year: 1965, ol_work_id: '/works/B', language: 'English', description: 'Desert planet.' });
    expect(patch.cover_url).toContain('/b/id/7-M.jpg');
    expect(patch.pages).toBeUndefined();
  });
  it('holds the year back for ancient books from the Library sheet', () => {
    const iliad = newBook({ title: 'The Iliad', source: 'sheet', pub_year: null });
    expect(yearNeedsReview(iliad)).toBe(true);
    expect(yearNeedsReview(newBook({ title: 'Children of Time', source: 'sheet', recommended_by: 'Modern Wisdom' }))).toBe(false);
    const { patch, heldYear } = fillPatch(iliad, cand, {}, { yearNeedsReview: true });
    expect(patch.pub_year).toBeUndefined();
    expect(heldYear).toBe(1965);
  });
});

describe('re-import after filling in', () => {
  it('a blank year in the sheet does not wipe a year filled in online', () => {
    const rows = readSheet('Modern Wisdom Reading List', [{ 'Book Title': 'CHILDREN OF TIME', Author: 'Adrian Tchaikovsky' }]);
    const first = planImport(rows, { books: [], authors: [], bookAuthors: [], tags: [], bookTags: [] });
    const filled = first.newBooks.map((b) => ({ ...b, pub_year: 2015, imported: { ...b.imported, pub_year: 2015 } }));
    const again = planImport(rows, { books: filled, authors: first.newAuthors, bookAuthors: first.newBookAuthors, tags: [], bookTags: [] });
    const after = again.updates[0]?.after ?? filled[0];
    expect(after.pub_year).toBe(2015);
  });
});

describe('duplicate works', () => {
  it('folds Open Library duplicates of the same work into one', () => {
    const ours = { title: 'At The Mountains of Madness', authors: ['H.P. Lovecraft'] };
    const c = rankCandidates([
      doc({ key: '/works/A', title: 'At the Mountains of Madness', author_name: ['H.P. Lovecraft'], first_publish_year: 2018, edition_count: 33 }),
      doc({ key: '/works/B', title: 'At the Mountains of Madness', author_name: ['H.P. Lovecraft'], first_publish_year: 2018, edition_count: 26 }),
      doc({ key: '/works/C', title: 'At the mountains of madness', author_name: ['H.P. Lovecraft'], first_publish_year: 1971, edition_count: 2, cover_i: 9 }),
      doc({ key: '/works/D', title: 'At the Mountains of Madness, and Other Novels', author_name: ['H.P. Lovecraft'], first_publish_year: 1964, edition_count: 3 }),
    ], ours);
    expect(c).toHaveLength(2);
    expect(c[0]).toMatchObject({ key: '/works/A', editions: 61, year: 1971 });
    expect(c[0].cover).toContain('/b/id/9-M.jpg');
  });
});

describe('series titles', () => {
  it('"A Song of Fire and Ice: A Dance with Dragons" matches the book, not the box set', () => {
    const ours = { title: 'A Song of Fire and Ice: A Dance with Dragons', authors: ['George R.R. Martin'] };
    const v = judge(ours, rankCandidates([
      doc({ key: '/works/BOX', title: 'A Song of Ice and Fire (A Game of Thrones / A Clash of Kings / A Storm of Swords / A Feast for Crows / A Dance with Dragons)', author_name: ['George R. R. Martin'], edition_count: 10 }),
      doc({ key: '/works/DWD', title: 'A Dance with Dragons', author_name: ['George R. R. Martin'], edition_count: 90, first_publish_year: 2011 }),
    ], ours));
    expect(v.kind).toBe('apply');
    if (v.kind === 'apply') { expect(v.cand.key).toBe('/works/DWD'); expect(v.series).toEqual({ series: 'A Song of Fire and Ice', name: 'A Dance with Dragons' }); }
  });
  it('"The Dark Tower: The Gunslinger" is The Gunslinger, not the seventh book', () => {
    const ours = { title: 'The Dark Tower: The Gunslinger', authors: ['Stephen King'] };
    const v = judge(ours, rankCandidates([
      doc({ key: '/works/DT7', title: 'The Dark Tower', author_name: ['Stephen King'], edition_count: 60 }),
      doc({ key: '/works/GUN', title: 'The Gunslinger', author_name: ['Stephen King'], edition_count: 80 }),
    ], ours));
    expect(v.kind === 'apply' && v.cand.key).toBe('/works/GUN');
  });
  it('a real subtitle is left alone when no book has that name', () => {
    const ours = { title: 'Sapiens: A Brief History of Humankind', authors: ['Yuval Noah Harari'] };
    const v = judge(ours, rankCandidates([doc({ key: '/works/S', title: 'Sapiens', author_name: ['Yuval Noah Harari'], edition_count: 70 })], ours));
    expect(v.kind).toBe('apply');
    if (v.kind === 'apply') { expect(v.cand.key).toBe('/works/S'); expect(v.series).toBeUndefined(); }
  });
});

describe('author fixes', () => {
  const t = 'Good to Great';
  const fix = (ours: string, theirs: string[]) => {
    const v = judge({ title: t, authors: [ours] }, rankCandidates([doc({ title: t, author_name: theirs })], { title: t, authors: [ours] }));
    return v.kind === 'review' ? v.authorFix : undefined;
  };
  it('fixes a misspelt surname, keeping the rest of your name', () => {
    expect(fix('Jim Colins', ['Collins, James C.', 'Jim Collins'])).toEqual({ from: 'Jim Colins', to: 'Jim Collins' });
    expect(fix('Jim Colins', ['Collins, James C.'])).toEqual({ from: 'Jim Colins', to: 'Jim Collins' });
  });
  it('leaves fuller or differently written names alone', () => {
    const apply = (ours: string, theirs: string[]) => judge({ title: t, authors: [ours] }, rankCandidates([doc({ title: t, author_name: theirs })], { title: t, authors: [ours] })).kind;
    expect(apply('Victor Frankl', ['Viktor Emil Frankl'])).toBe('apply');
    expect(apply('Dr. David R. Hawkins', ['David R. Hawkins'])).toBe('apply');
    expect(apply('Dr. Stan Tatkin', ['Stan Tatkin'])).toBe('apply');
  });
});
