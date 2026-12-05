import { describe, expect, it } from 'vitest';
import { buildScene } from './library';
import type { Book } from './types';

const books = Array.from({ length: 9 }, (_, i) => ({ id: `b${i}`, title: `Book ${i}`, pages: 200 + i * 90 }) as unknown as Book);
const screens = [[1133, 744], [744, 1133], [390, 844], [1440, 900], [1920, 1080]];

describe('library scenes', () => {
  for (const [W, H] of screens) {
    it(`bookcase at ${W}×${H}: every book on screen, standing on a shelf, none overlapping`, () => {
      const s = buildScene(books, W, H);
      const vols = s.vols.flat();
      expect(vols.map((v) => v.book.id).sort()).toEqual(books.map((b) => b.id).sort());
      s.vols.forEach((row, r) => {
        for (const v of row) {
          expect(v.x).toBeGreaterThanOrEqual(0);
          expect(v.x + v.w).toBeLessThanOrEqual(W);
          expect(s.shelfY[r] - v.h).toBeGreaterThanOrEqual(0);
          expect(s.shelfY[r]).toBeLessThanOrEqual(H);
        }
        for (let i = 1; i < row.length; i++) expect(row[i].x).toBeGreaterThanOrEqual(row[i - 1].x + row[i - 1].w - 0.01);
      });
      // Upright on an iPad: one shelf of your books, and the whole shelf above and below it on screen
      if (H > W && W >= 520) {
        expect(s.shelfY).toHaveLength(1);
        const pitch = s.planks[1].y - s.planks[0].y;
        expect(s.shelfY[0] - pitch * 2).toBeGreaterThanOrEqual(-1);
        expect(s.shelfY[0] + pitch + 30 * s.scale).toBeLessThanOrEqual(H);
      }
    });
  }
});
