// Reading Now: the library bookcase. Works out where the shelves go, the decorative books (painted once onto canvases)
// and where your reading books stand (live, so they can be lit and taken down).

import type { Book } from './types';
import { LEATHER, seeded } from './spines';


export interface Vol { book: Book; x: number; w: number; h: number; d: number; lean: number; leather: string }
/** A decorative book. `y` is where it rests (its bottom). Flat books lie on their side: w is the length, h the thickness. */
export interface Deco { kind: 'up' | 'flat'; x: number; y: number; w: number; h: number; seed: string; layer: 0 | 1 | 2; dim: number; face?: 'spine' | 'pages' }
/** A shelf: books stand at y; `front` is the visible thickness of its edge. */
export interface Plank { y: number; front: number; layer: 0 | 1 | 2; x0: number; x1: number }
export interface Scene {
  W: number; H: number; scale: number;
  planks: Plank[];
  deco: Deco[];
  vols: Vol[][]; shelfY: number[];
  /** The warm pool of light (where your books are) */
  light: { x: number; y: number; r: number };
  /** Blur (px) of the back and front layers: the out-of-focus parts */
  blur: [number, number, number];
  /** Bookcase sides */
  frame: { x0: number; x1: number; w: number } | null;
}

const readingVol = (b: Book, baseH: number, scale: number, minW: number, maxW: number): Vol => {
  const rnd = seeded(b.id);
  const pages = b.pages ?? 320;
  const h = baseH * (0.88 + rnd() * 0.12);
  return {
    book: b, x: 0, h, lean: 0,
    w: Math.max(minW, Math.min(maxW, (22 + pages / 9) * scale * (0.92 + rnd() * 0.16))),
    d: h * 0.68,
    leather: LEATHER[Math.floor(rnd() * LEATHER.length)],
  };
};

/** Places a row of books centred on cx, thinning them if they'd be wider than `room`. Returns the row's left and right. */
function placeRow(vols: Vol[], cx: number, room: number, gap: number) {
  const want = vols.reduce((s, v) => s + v.w + gap, 0) - gap;
  if (want > room) { const k = room / want; for (const v of vols) v.w *= k; }
  const total = vols.reduce((s, v) => s + v.w + gap, 0) - gap;
  let x = cx - total / 2;
  for (const v of vols) { v.x = x; x += v.w + gap; }
  return { left: cx - total / 2, right: cx + total / 2 };
}

/** Fills [x0, x1] on a shelf with decorative books standing up. Goes past the ends so the shelf runs off screen. */
function fillUpright(out: Deco[], rnd: () => number, x0: number, x1: number, y: number, baseH: number, scale: number, layer: 0 | 1 | 2, dim: number, dir: 1 | -1 = 1) {
  let x = dir === 1 ? x0 : x1;
  let n = 0;
  while ((dir === 1 ? x < x1 : x > x0) && n++ < 80) {
    const w = (26 + rnd() * 46) * scale;
    const h = baseH * (0.72 + rnd() * 0.3);
    // Now and then a short stack lying down instead
    if (rnd() < 0.1 && n > 1) {
      const len = baseH * (0.55 + rnd() * 0.2);
      let yy = y;
      const left = dir === 1 ? x : x - len;
      // Piled up most of the way to the shelf above, so there's no empty gap over it
      const topOut = y - baseH * (0.62 + rnd() * 0.26);
      let i = 0;
      while (yy > topOut && i++ < 30) { const t = (15 + rnd() * 17) * scale; out.push({ kind: 'flat', x: left + (rnd() - 0.5) * 8 * scale, y: yy, w: len * (0.9 + rnd() * 0.1), h: t, seed: `f${rnd()}`, layer, dim, face: rnd() < 0.88 ? 'spine' : 'pages' }); yy -= t; }
      x += dir * (len + 4 * scale);
      continue;
    }
    out.push({ kind: 'up', x: dir === 1 ? x : x - w, y, w, h, seed: `u${rnd()}`, layer, dim });
    x += dir * (w + 1.5 * scale);
  }
}

export function buildScene(books: Book[], W: number, H: number): Scene {
  return bookcase(books, W, H, W > H, seeded(`bookcase:${W}x${H}`));
}

// ---- Bookcase: a wall of shelves, the rest dim and soft, your books on the lit middle shelf ----
function bookcase(books: Book[], W: number, H: number, land: boolean, rnd: () => number): Scene {
  // Your books go on one shelf. Only on a phone held upright do many books need two.
  const phone = W < 520 && !land;
  const rows = phone && books.length > 5 ? 2 : 1;
  const per = Math.ceil(books.length / rows) || 1;
  // Landscape: as designed. Upright: sized so the shelf above and the shelf below show in full.
  const baseH = Math.min(land ? H * 0.34 : rows === 2 ? H * 0.19 : H * (phone ? 0.21 : 0.226), 340);
  const scale = baseH / 380;
  const pitch = baseH * 1.2 + 26 * scale;
  const frameW = Math.max(18, 34 * scale);
  const deco: Deco[] = [];
  const planks: Plank[] = [];
  const vols: Vol[][] = [];
  const shelfY: number[] = [];
  // Upright, the middle shelf sits in the middle of the screen, with a whole shelf above and below it
  const focus0 = land ? H * 0.7 : H / 2 + (pitch * (rows === 2 ? 0 : 1)) / 2;
  const focusRows = new Set<number>();
  for (let r = 0; r < rows; r++) focusRows.add(Math.round((focus0 + r * pitch) * 10));
  // Shelves from above the screen to below it
  for (let y = focus0 - Math.ceil(focus0 / pitch) * pitch; y < H + pitch; y += pitch) {
    const isFocus = [...focusRows].some((f) => Math.abs(f / 10 - y) < 1);
    planks.push({ y, front: 24 * Math.max(0.8, scale), layer: isFocus ? 1 : 0, x0: frameW, x1: W - frameW });
    if (isFocus) {
      const r = shelfY.length;
      shelfY.push(y);
      const row = books.slice(r * per, (r + 1) * per).map((b) => readingVol(b, baseH, scale, 30 * scale, 74 * scale));
      const { left, right } = placeRow(row, W / 2, (W - frameW * 2) * 0.62, 2 * scale);
      vols.push(row);
      fillUpright(deco, rnd, frameW - 10, left - 3 * scale, y, baseH, scale, 1, 0.5, -1);
      fillUpright(deco, rnd, right + 3 * scale, W - frameW + 10, y, baseH, scale, 1, 0.5, 1);
    } else {
      fillUpright(deco, rnd, frameW - 10, W - frameW + 10, y, baseH, scale, 0, 0.42, 1);
    }
  }
  return {
    W, H, scale, planks, deco, vols, shelfY,
    light: { x: W / 2, y: shelfY[0] - baseH * 0.5, r: Math.max(W * 0.55, baseH * 2.6) },
    blur: [2.2 * Math.max(0.7, scale * 1.6), 0, 0],
    frame: { x0: 0, x1: W - frameW, w: frameW },
  };
}
