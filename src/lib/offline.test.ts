import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { addToOutbox, dropSent, isOffline, outbox, serial } from './offline';
import type { Row } from './types';

const r = (id: string, v: number) => ({ id, v, updated_at: '' }) as unknown as Row;

describe('offline outbox', () => {
  it('folds back-to-back writes, keeps the latest version of each row, and keeps deletes separate', async () => {
    await addToOutbox({ at: '1', ups: [['bk_reading_state', [r('b1', 1)]]], dels: [] });
    await addToOutbox({ at: '2', ups: [['bk_reading_state', [r('b1', 2)]], ['bk_books', [r('b1', 9)]]], dels: [] });
    await addToOutbox({ at: '3', ups: [], dels: [['bk_annotations', ['a1']]] });
    await addToOutbox({ at: '4', ups: [['bk_annotations', [r('a2', 1)]]], dels: [] });
    const list = await outbox();
    expect(list).toHaveLength(3);
    expect(list[0].ups).toEqual([['bk_reading_state', [r('b1', 2)]], ['bk_books', [r('b1', 9)]]]);
    expect(list[1].dels).toEqual([['bk_annotations', ['a1']]]);
  });
  it('drops only what was sent', async () => {
    const before = (await outbox()).length;
    await addToOutbox({ at: '5', ups: [], dels: [['bk_tags', ['t1']]] });
    await dropSent(1);
    expect((await outbox()).length).toBe(before);
  });
  it('runs jobs one at a time, even when one fails', async () => {
    const seen: number[] = [];
    const a = serial(async () => { await new Promise((x) => setTimeout(x, 20)); seen.push(1); });
    const b = serial(async () => { seen.push(2); throw new Error('x'); });
    const c = serial(async () => { seen.push(3); });
    await Promise.allSettled([a, b, c]);
    expect(seen).toEqual([1, 2, 3]);
  });
  it('tells a lost connection from a refusal', () => {
    expect(isOffline(new TypeError('Failed to fetch'))).toBe(true);
    expect(isOffline(new Error('TypeError: Load failed'))).toBe(true);
    expect(isOffline(new Error('Saving bk_books: violates row-level security'))).toBe(false);
  });
});
