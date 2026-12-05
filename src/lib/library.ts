// Reading Now: three ways to lay out the library. Each returns where the shelves go, the decorative books (painted
// once onto canvases) and where your reading books stand (live, so they can be lit and taken down).

import type { Book } from './types';
import { LEATHER, seeded } from './spines';

export type LibraryStyle = 'stacks' | 'bookcase' | 'closeup';
export const LIBRARY_STYLES: { id: LibraryStyle; label: string }[] = [
  { id: 'stacks', label: 'Stacks' },
  { id: 'bookcase', label: 'Bookcase' },
  { id: 'closeup', label: 'Close-up' },
];

export interface Vol { book: Book; x: number; w: number; h: number; d: number; lean: number; leather: string }
/** A decorative book. `y` is where it rests (its bottom). Flat books lie on their side: w is the length, h the thickness. */
export interface Deco { kind: 'up' | 'flat'; x: number; y: number; w: number; h: number; seed: string; layer: 0 | 1 | 2; dim: number; face?: 'spine' | 'pages' }
/** A shelf: books stand at y; `front` is the visible thickness of its edge. */
export interface Plank { y: number; front: number; layer: 0 | 1 | 2; x0: number; x1: number }
export interface Scene {
  style: LibraryStyle;
  W: number; H: number; scale: number;
  planks: Plank[];
  deco: Deco[];
  vols: Vol[][]; shelfY: number[];
  /** The warm pool of light (where your books are) */
  light: { x: number; y: number; r: number };
  candle: { x: number; y: number; s: number } | null;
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
      const k = 2 + Math.floor(rnd() * 4);
      const left = dir === 1 ? x : x - len;
      for (let i = 0; i < k; i++) { const t = (14 + rnd() * 16) * scale; out.push({ kind: 'flat', x: left + (rnd() - 0.5) * 8 * scale, y: yy, w: len * (0.9 + rnd() * 0.1), h: t, seed: `f${rnd()}`, layer, dim, face: rnd() < 0.88 ? 'spine' : 'pages' }); yy -= t; }
      x += dir * (len + 4 * scale);
      continue;
    }
    out.push({ kind: 'up', x: dir === 1 ? x : x - w, y, w, h, seed: `u${rnd()}`, layer, dim });
    x += dir * (w + 1.5 * scale);
  }
}

/** A stack of books lying flat, from y upwards. Returns its top. */
function stack(out: Deco[], rnd: () => number, cx: number, y: number, len: number, count: number, scale: number, layer: 0 | 1 | 2, dim: number) {
  let yy = y;
  for (let i = 0; i < count; i++) {
    const t = (22 + rnd() * 26) * scale;
    const l = len * (0.82 + rnd() * 0.2);
    out.push({ kind: 'flat', x: cx - l / 2 + (rnd() - 0.5) * len * 0.08, y: yy, w: l, h: t, seed: `s${rnd()}`, layer, dim, face: rnd() < 0.88 ? 'spine' : 'pages' });
    yy -= t;
  }
  return yy;
}

export function buildScene(style: LibraryStyle, books: Book[], W: number, H: number): Scene {
  const land = W > H;
  const rnd = seeded(`${style}:${W}x${H}`);
  if (style === 'closeup') return closeup(books, W, H, land, rnd);
  if (style === 'bookcase') return bookcase(books, W, H, land, rnd);
  return stacks(books, W, H, land, rnd);
}

// ---- Stacks: one warm shelf, your books standing among piles of old books lying flat ----
function stacks(books: Book[], W: number, H: number, land: boolean, rnd: () => number): Scene {
  const rows = !land && books.length > (W < 520 ? 3 : 4) ? 2 : 1;
  const per = Math.ceil(books.length / rows) || 1;
  const baseH = Math.min(rows === 2 ? H * 0.3 : H * (land ? 0.5 : 0.36), 460);
  const scale = baseH / 380;
  const deco: Deco[] = [];
  const planks: Plank[] = [];
  const vols: Vol[][] = [];
  const shelfY: number[] = [];
  for (let r = 0; r < rows; r++) {
    const y = rows === 2 ? H * (r === 0 ? 0.47 : 0.86) : H * (land ? 0.8 : 0.66);
    shelfY.push(y);
    planks.push({ y, front: 26 * Math.max(0.8, scale), layer: 1, x0: 0, x1: W });
    const row = books.slice(r * per, (r + 1) * per).map((b) => readingVol(b, baseH, scale, 34 * scale, 80 * scale));
    const { left, right } = placeRow(row, W * (land ? 0.52 : 0.5), W * (land ? 0.6 : 0.66), 2 * scale);
    vols.push(row);
    // A pile either side of your books, then more piles out to the edges
    const len = baseH * (land ? 0.82 : 0.7);
    let lx = left - len / 2 - 10 * scale;
    let first = true;
    while (lx + len / 2 > -len * 0.3) { stack(deco, rnd, lx, y, len, first ? 6 + Math.floor(rnd() * 3) : 3 + Math.floor(rnd() * 5), scale, 1, first ? 0.9 : 0.75); lx -= len * (1.05 + rnd() * 0.1); first = false; }
    let rx = right + len / 2 + 10 * scale;
    first = true;
    while (rx - len / 2 < W + len * 0.3) { stack(deco, rnd, rx, y, len, first ? 4 + Math.floor(rnd() * 3) : 3 + Math.floor(rnd() * 5), scale, 1, first ? 0.9 : 0.75); rx += len * (1.05 + rnd() * 0.1); first = false; }
    // The shelf above, out of focus: only its underside and a few piles show
    const up = y - baseH * 1.32;
    if (r === 0 && up > H * 0.08) {
      planks.push({ y: up, front: 26 * Math.max(0.8, scale), layer: 0, x0: 0, x1: W });
      fillUpright(deco, rnd, -40, W + 40, up, baseH * 0.95, scale, 0, 0.5, 1);
    }
  }
  const ly = shelfY[0] - baseH * 0.55;
  return {
    style: 'stacks', W, H, scale, planks, deco, vols, shelfY,
    light: { x: W * (land ? 0.42 : 0.45), y: ly, r: Math.max(W, H) * 0.62 },
    candle: { x: W * (land ? 0.08 : 0.1), y: shelfY[shelfY.length - 1], s: scale * (land ? 1 : 0.9) },
    blur: [3.5 * Math.max(0.7, scale), 0, 4 * Math.max(0.7, scale)],
    frame: null,
  };
}

// ---- Bookcase: a wall of shelves, the rest dim and soft, your books on the lit middle shelf ----
function bookcase(books: Book[], W: number, H: number, land: boolean, rnd: () => number): Scene {
  const rows = !land && books.length > (W < 520 ? 4 : 6) ? 2 : 1;
  const per = Math.ceil(books.length / rows) || 1;
  const baseH = Math.min(H * (land ? 0.34 : rows === 2 ? 0.2 : 0.24), 340);
  const scale = baseH / 380;
  const pitch = baseH * 1.2 + 26 * scale;
  const frameW = Math.max(18, 34 * scale);
  const deco: Deco[] = [];
  const planks: Plank[] = [];
  const vols: Vol[][] = [];
  const shelfY: number[] = [];
  const focus0 = H * (land ? 0.7 : rows === 2 ? 0.5 : 0.6);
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
    style: 'bookcase', W, H, scale, planks, deco, vols, shelfY,
    light: { x: W / 2, y: shelfY[0] - baseH * 0.5, r: Math.max(W * 0.55, baseH * 2.6) },
    candle: null,
    blur: [2.2 * Math.max(0.7, scale * 1.6), 0, 0],
    frame: { x0: 0, x1: W - frameW, w: frameW },
  };
}

// ---- Close-up: your books' spines, big enough to see the leather and tooling ----
function closeup(books: Book[], W: number, H: number, land: boolean, rnd: () => number): Scene {
  const rows = !land && books.length > 4 ? 2 : 1;
  const per = Math.ceil(books.length / rows) || 1;
  const baseH = rows === 2 ? H * 0.42 : H * (land ? 0.84 : 0.62);
  const scale = baseH / 380;
  const deco: Deco[] = [];
  const planks: Plank[] = [];
  const vols: Vol[][] = [];
  const shelfY: number[] = [];
  for (let r = 0; r < rows; r++) {
    const y = rows === 2 ? H * (r === 0 ? 0.47 : 0.95) : H * (land ? 0.97 : 0.82);
    shelfY.push(y);
    planks.push({ y, front: 30 * scale, layer: 1, x0: 0, x1: W });
    const row = books.slice(r * per, (r + 1) * per).map((b) => readingVol(b, baseH, scale * 0.85, 64 * scale * 0.85, 120 * scale * 0.85));
    const { left, right } = placeRow(row, W / 2, W * 0.86, 3 * scale);
    vols.push(row);
    fillUpright(deco, rnd, -60, left - 3 * scale, y, baseH * 1.02, scale * 0.85, 1, 0.55, -1);
    fillUpright(deco, rnd, right + 3 * scale, W + 60, y, baseH * 1.02, scale * 0.85, 1, 0.55, 1);
  }
  return {
    style: 'closeup', W, H, scale, planks, deco, vols, shelfY,
    light: { x: W * 0.42, y: H * 0.35, r: Math.max(W, H) * 0.7 },
    candle: null, blur: [0, 0, 0], frame: null,
  };
}
