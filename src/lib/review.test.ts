import { describe, expect, it } from 'vitest';
import { confidentPick, sameTitle, samePerson } from './review';
import type { ReviewItem } from './enrich';
import type { Candidate } from './match';

const cand = (title: string, authors: string[], score = 0.9, editions = 20) => ({ key: `/works/${title}`, title, authors, score, year: 2000, editions }) as unknown as Candidate;
const item = (c: Candidate[], p: Partial<ReviewItem> = {}): ReviewItem => ({ bookId: 'b', kind: 'match', cand: c[0], others: c.slice(1), ...p });

describe('accepting held matches without looking', () => {
  it('fixes spelling slips in titles and surnames', () => {
    expect(confidentPick(item([cand('Fahrenheit 451', ['Ray Bradbury'])]), 'Farenheit 451', ['Ray Bradbury'])).toMatchObject({ fixTitle: 'Fahrenheit 451' });
    expect(confidentPick(item([cand('Women', ['Charles Bukowski'], 0.65)]), 'Women', ['Charles Bukowksi'])).toMatchObject({ fixAuthor: { from: 'Charles Bukowksi', to: 'Charles Bukowski' } });
    expect(confidentPick(item([cand("Sophie's Choice", ['William Styron'], 0.65)]), "Sophie's Choice", ['William Stryton'])).not.toBeNull();
  });
  it('looks past a wrong first suggestion to the right one', () => {
    const p = confidentPick(item([cand('Don Quixote', ['Kathy Acker']), cand('Don Quixote', ['Miguel de Cervantes Saavedra', 'John Ormsby'], 0.65, 69)]), 'Don Quixote', ['Miguel Cervantes']);
    expect(p?.cand.authors[0]).toBe('Miguel de Cervantes Saavedra');
    expect(p?.fixAuthor).toBeUndefined(); // same person, just a shorter name: leave yours
    expect(confidentPick(item([cand('War of the Worlds', ['H. G. Wells'])]), 'The War or the Worlds', ['H.G. Wells'])?.fixTitle).toBe('The War of the Worlds');
  });
  it('leaves study guides, box sets, sequels, translations and other authors', () => {
    expect(confidentPick(item([cand('The Stranger, The Plague (Coles Notes)', ['Albert Camus'])]), 'The Stranger', ['Albert Camus'])).toBeNull();
    expect(confidentPick(item([cand('Witcher Saga,8 Books Collection Set,the Last Wish', ['Andrzej Sapkowski'])]), 'The Last Wish', ['Andrzej Sapkowski'])).toBeNull();
    expect(confidentPick(item([cand('Fight Club 2', ['Chuck Palahniuk'])]), 'Fight Club', ['Chuck Palahniuk'])).toBeNull();
    expect(confidentPick(item([cand('Batismo de fogo', ['Andrzej Sapkowski'])]), 'Baptism of Fire', ['Andrzej Sapkowski'])).toBeNull();
    expect(confidentPick(item([cand('The good life', ['Jay McInerney'])]), 'The Good Life: Lessons from the Longest Study of Happiness', ['Dr. Robert Waldinger'])).toBeNull();
    expect(confidentPick(item([cand('The Gunslinger', ['Stephen King'])], { series: { series: 'The Dark Tower', name: 'The Gunslinger' } }), 'The Dark Tower: The Gunslinger', ['Stephen King'])).toBeNull();
  });
  it('compares names and titles sensibly', () => {
    expect(samePerson('Jim Simmons', 'Gregory Zuckerman')).toBe(false);
    expect(samePerson('Thomas Picketty', 'Thomas Piketty')).toBe(true);
    expect(sameTitle('The Dark Forrest', 'The Dark Forest (The Three-Body Problem Series Book 2)')).toBe(true);
    expect(sameTitle('The Rum Diaries', 'The Rum Diary')).toBe(false); // too far apart to be sure: left for you
  });
});
