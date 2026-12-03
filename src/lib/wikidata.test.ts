import { describe, expect, it } from 'vitest';
import { parseWDTime, pickFirstAppeared } from './match';
import type { WDWork } from './openlibrary';

const w = (p: Partial<WDWork> & { qid: string; label: string }): WDWork => ({ authors: [], links: 0, pubs: [], incs: [], ...p });

describe('Wikidata dates', () => {
  it('reads times by precision, BC included', () => {
    expect(parseWDTime('1936-01-01T00:00:00Z', 9)).toEqual({ year: 1936, date: null, approx: false });
    expect(parseWDTime('+1936-01-01T00:00:00Z', 9)).toEqual({ year: 1936, date: null, approx: false });
    expect(parseWDTime('2011-06-02T00:00:00Z', 11)).toEqual({ year: 2011, date: '2011-06-02', approx: false });
    expect(parseWDTime('1931-03-01T00:00:00Z', 10)).toEqual({ year: 1931, date: '1931-03', approx: false });
    expect(parseWDTime('-0800-01-01T00:00:00Z', 7)).toEqual({ year: -800, date: null, approx: true });
  });
});

describe('when a work first appeared (real Wikidata results, Dec 2026)', () => {
  it('At the Mountains of Madness: 1936, not the 1968 or 2018 editions', () => {
    const r = pickFirstAppeared({ title: 'At The Mountains of Madness', authors: ['H.P. Lovecraft'] }, [
      w({ qid: 'Q1', label: 'At the Mountains of Madness', authors: ['H. P. Lovecraft'], links: 26, pubs: [{ time: '1936-01-01T00:00:00Z', prec: 9 }], incs: [{ time: '1931-03-01T00:00:00Z', prec: 10 }] }),
      w({ qid: 'Q2', label: 'At the Mountains of Madness', links: 1, pubs: [{ time: '1997-01-01T00:00:00Z', prec: 9 }] }),
      w({ qid: 'Q3', label: 'At the Mountains of Madness and Other Novels', authors: ['H. P. Lovecraft'], links: 1, pubs: [{ time: '1964-01-01T00:00:00Z', prec: 9 }] }),
    ]);
    expect(r).toMatchObject({ qid: 'Q1', year: 1936, basis: 'published', approx: false, strong: true });
  });
  it('Hamlet: first printed, not first performed', () => {
    const r = pickFirstAppeared({ title: 'Hamlet', authors: ['William Shakespeare'] }, [
      w({ qid: 'Q41567', label: 'Hamlet', authors: ['William Shakespeare'], links: 143, pubs: [{ time: '1602-01-01T00:00:00Z', prec: 9 }] }),
      w({ qid: 'Q9', label: 'Hamlet', links: 46, pubs: [{ time: '1948-01-01T00:00:00Z', prec: 11 }] }),
    ]);
    expect(r?.year).toBe(1602);
  });
  it('The Iliad: written c. 800 BC (never "published")', () => {
    const r = pickFirstAppeared({ title: 'The Iliad', authors: ['Homer'] }, [
      w({ qid: 'Q8275', label: 'Iliad', authors: ['Homer'], links: 182, incs: [{ time: '-0800-01-01T00:00:00Z', prec: 7 }] }),
      w({ qid: 'Q10', label: 'Iliad', links: 15, incs: [{ time: '1980-01-01T00:00:00Z', prec: 9 }] }),
    ]);
    expect(r).toMatchObject({ year: -800, approx: true, basis: 'written' });
  });
  it('takes the earliest of several publication dates (serial before book)', () => {
    const r = pickFirstAppeared({ title: 'Crime and Punishment', authors: ['Fyodor Dostoevsky'] }, [
      w({ qid: 'Q1', label: 'Crime and Punishment', authors: ['Fyodor Dostoyevsky'], links: 109, pubs: [{ time: '1867-01-01T00:00:00Z', prec: 9 }, { time: '1866-01-01T00:00:00Z', prec: 9 }] }),
    ]);
    expect(r?.year).toBe(1866);
  });
  it('ignores items without an English name, and other authors', () => {
    const r = pickFirstAppeared({ title: 'Dune', authors: ['Frank Herbert'] }, [
      w({ qid: 'Q60834962', label: 'Q60834962', authors: ['Frank Herbert'], links: 71, pubs: [{ time: '2021-10-22T00:00:00Z', prec: 11 }] }),
      w({ qid: 'Q190192', label: 'Dune', authors: ['Frank Herbert'], links: 77, pubs: [{ time: '1965-01-01T00:00:00Z', prec: 9 }] }),
      w({ qid: 'Q5', label: 'Dune', authors: ['Someone Else'], links: 90, pubs: [{ time: '1900-01-01T00:00:00Z', prec: 9 }] }),
    ]);
    expect(r?.qid).toBe('Q190192');
    expect(pickFirstAppeared({ title: 'Nexus', authors: ['Yuval Noah Harari'] }, [w({ qid: 'Q1', label: 'Nexus', authors: ['Peter Weston'] })])).toBeNull();
  });
  it('a full date comes through when Wikidata has the day', () => {
    const r = pickFirstAppeared({ title: 'Leviathan Wakes', authors: ['James S. A. Corey'] }, [
      w({ qid: 'Q1', label: 'Leviathan Wakes', authors: ['Daniel Abraham', 'James S. A. Corey', 'Ty Franck'], links: 13, pubs: [{ time: '2011-06-02T00:00:00Z', prec: 11 }] }),
    ]);
    expect(r).toMatchObject({ year: 2011, date: '2011-06-02' });
  });
  it('skips items whose only dates are "unknown value" (the crash on the first live run)', () => {
    const r = pickFirstAppeared({ title: 'Beowulf', authors: [] }, [
      w({ qid: 'Q1', label: 'Beowulf', links: 90, pubs: [{ time: 'http://www.wikidata.org/.well-known/genid/abc', prec: 9 }] }),
      w({ qid: 'Q2', label: 'Beowulf', links: 50, incs: [{ time: '0000-00-00T00:00:00Z', prec: 9 }] }),
    ]);
    expect(r).toBeNull();
    const ok = pickFirstAppeared({ title: 'Beowulf', authors: [] }, [
      w({ qid: 'Q1', label: 'Beowulf', links: 90, pubs: [{ time: 'http://www.wikidata.org/.well-known/genid/abc', prec: 9 }], incs: [{ time: '0975-01-01T00:00:00Z', prec: 8 }] }),
    ]);
    expect(ok).toMatchObject({ year: 975, approx: true, basis: 'written' });
  });
});
