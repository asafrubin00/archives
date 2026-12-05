// Painted antique book spines, for the Reading Now library. Everything is drawn on a canvas from a few CC0 photo
// textures (leather grain, worn leather, wood) plus gradients: leather colour, wear, raised bands, gilt tooling,
// title labels. Seeded per book, so each one always looks the same.

export type Rnd = () => number;

/** Small seeded random numbers, so every book keeps its look. */
export function seeded(id: string): Rnd {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return () => { h += 0x6d2b79f5; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---- Textures ----
export interface Textures { grain: HTMLImageElement; wear: HTMLImageElement; panel: HTMLImageElement; wood: HTMLImageElement }
let texPromise: Promise<Textures> | null = null;
const load = (src: string) => new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.decoding = 'async'; i.onload = () => res(i); i.onerror = rej; i.src = src; });
export function textures(): Promise<Textures> {
  texPromise ??= Promise.all(['/oak/grain.webp', '/oak/wear.webp', '/oak/panel.webp', '/oak/shelfwood.webp'].map(load))
    .then(([grain, wear, panel, wood]) => ({ grain, wear, panel, wood }));
  return texPromise;
}

// ---- Colours ----
// Old leathers: oxblood, tan, calf, morocco green, navy, black, plum, olive
export const LEATHER = ['#5a1a14', '#6e2416', '#3b1610', '#7c4a24', '#8f5a2c', '#5a3820', '#2d1c14', '#1d2f22', '#24402c', '#1b2638', '#3a1428', '#3d3a22', '#20140f', '#a0682f', '#4d2416'];
const LABEL = ['#6a1610', '#1a1210', '#14261a', '#5a120e', '#0f1420'];

const hex = (h: string) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const rgb = (c: number[], a = 1) => `rgba(${c.map((v) => Math.max(0, Math.min(255, Math.round(v)))).join(',')},${a})`;
const shade = (h: string, k: number) => rgb(hex(h).map((v) => v * k));

function gold(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, dull = 0) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  const k = 1 - dull * 0.35;
  g.addColorStop(0, rgb([138 * k, 100 * k, 36 * k]));
  g.addColorStop(0.35, rgb([238 * k, 212 * k, 140 * k]));
  g.addColorStop(0.55, rgb([182 * k, 140 * k, 62 * k]));
  g.addColorStop(0.8, rgb([246 * k, 226 * k, 164 * k]));
  g.addColorStop(1, rgb([120 * k, 88 * k, 30 * k]));
  return g;
}

// Plausible old titles for the books that are just there for the look
const DECO_TITLES = ['Poetical Works', 'Sermons', 'Essays', 'Letters', 'History of Rome', 'Natural History', 'Plutarch’s Lives', 'Commentaries',
  'Waverley', 'Paradise Lost', 'The Spectator', 'Rambler', 'Odes', 'Annals', 'Gazetteer', 'Physics', 'Botany', 'Sketches', 'Miscellanies',
  'Travels', 'Memoirs', 'Chronicles', 'Tales', 'Works', 'Dialogues', 'Meditations', 'Lectures', 'Fables', 'Herodotus', 'Tacitus', 'Homer',
  'Virgil', 'Milton', 'Dryden', 'Pope', 'Addison', 'Johnson', 'Burke', 'Hume', 'Locke', 'Bacon', 'Cowper', 'Byron', 'Scott'];
const ORN = ['✤', '❖', '✥', '✣', '❁', '✠', '✦', '❈'];

export interface SpineSpec {
  w: number; h: number; seed: string;
  title?: string; author?: string;
  /** 'reading' books get the clearest title; decorative ones often only tooling */
  role?: 'reading' | 'deco';
  leather?: string;
}

/** Paints one spine into (0,0)–(w,h) of ctx. Light comes from the upper left. */
export function paintSpine(ctx: CanvasRenderingContext2D, tex: Textures | null, s: SpineSpec) {
  const { w, h } = s;
  const rnd = seeded(s.seed);
  const leather = s.leather ?? LEATHER[Math.floor(rnd() * LEATHER.length)];
  const reading = s.role === 'reading';
  const age = 0.35 + rnd() * 0.65; // how worn
  ctx.save();
  // Base leather, rounded head and tail
  ctx.beginPath();
  const r = Math.min(w * 0.12, 6);
  ctx.moveTo(0, r); ctx.quadraticCurveTo(w / 2, -r * 0.6, w, r); ctx.lineTo(w, h - r); ctx.quadraticCurveTo(w / 2, h + r * 0.4, 0, h - r); ctx.closePath();
  ctx.fillStyle = leather; ctx.fill();
  ctx.clip();

  if (tex) {
    // Grain (a repeating pattern sized to the book), then creases and mottling from a worn-leather photo
    const pat = ctx.createPattern(tex.grain, 'repeat');
    if (pat) {
      const k = Math.max(0.25, Math.min(1.2, w / 140));
      pat.setTransform?.(new DOMMatrix().translateSelf(-rnd() * 300, -rnd() * 300).scaleSelf(k, k));
      ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = 0.8; ctx.fillStyle = pat; ctx.fillRect(0, 0, w, h);
    }
    ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = 0.4 + age * 0.5;
    const ww = 120 + rnd() * 200, wh = Math.min(620, ww * Math.min(4, h / Math.max(w, 1))), wx = rnd() * (640 - ww), wy = rnd() * (640 - wh);
    ctx.drawImage(tex.wear, wx, wy, ww, wh, 0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  }

  // Rubbed, faded edges and head/tail (old leather goes lighter where hands touch it)
  const rub = (x: number, y: number, rx: number, ry: number, a: number) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, Math.max(rx, ry));
    g.addColorStop(0, `rgba(222,190,150,${a})`); g.addColorStop(1, 'rgba(222,190,150,0)');
    ctx.save(); ctx.translate(x, y); ctx.scale(rx / Math.max(rx, ry), ry / Math.max(rx, ry)); ctx.translate(-x, -y);
    ctx.fillStyle = g; ctx.fillRect(x - Math.max(rx, ry), y - Math.max(rx, ry), Math.max(rx, ry) * 2, Math.max(rx, ry) * 2); ctx.restore();
  };
  ctx.globalCompositeOperation = 'soft-light';
  rub(w / 2, 0, w * 0.8, h * 0.06, 0.55 * age);
  rub(w / 2, h, w * 0.8, h * 0.06, 0.5 * age);
  for (let i = 0; i < 3 + age * 6; i++) rub(rnd() * w, rnd() * h, w * (0.1 + rnd() * 0.3), h * (0.01 + rnd() * 0.05), 0.35 * age);
  ctx.globalCompositeOperation = 'source-over';
  // Scratches
  ctx.strokeStyle = `rgba(210,180,140,${0.08 + age * 0.1})`; ctx.lineWidth = Math.max(0.5, w / 160);
  for (let i = 0; i < age * 10; i++) { const x = rnd() * w, y = rnd() * h; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (rnd() - 0.5) * w * 0.5, y + (rnd() - 0.5) * h * 0.04); ctx.stroke(); }

  // Raised bands (5 is classic), with gilt rules on either side
  const nb = rnd() < 0.25 ? 0 : rnd() < 0.6 ? 5 : 4;
  const top = h * 0.045, bot = h * 0.955;
  const bands: number[] = [];
  for (let i = 0; i < nb; i++) bands.push(top + ((bot - top) * (i + 1)) / (nb + 1));
  const bh = Math.max(3, h * 0.016);
  const giltDull = 0.25 + age * 0.55 * (reading ? 0.5 : 1);
  for (const y of bands) {
    const g = ctx.createLinearGradient(0, y - bh, 0, y + bh);
    g.addColorStop(0, 'rgba(0,0,0,.45)'); g.addColorStop(0.3, 'rgba(255,235,205,.22)'); g.addColorStop(0.55, 'rgba(0,0,0,.05)'); g.addColorStop(1, 'rgba(0,0,0,.55)');
    ctx.fillStyle = g; ctx.fillRect(0, y - bh, w, bh * 2);
    ctx.fillStyle = gold(ctx, 0, 0, w, 0, giltDull);
    const lw = Math.max(0.8, h * 0.0025);
    ctx.fillRect(0, y - bh - lw * 2.2, w, lw); ctx.fillRect(0, y + bh + lw * 1.2, w, lw);
    // Hatched gilt on the band itself on fancier bindings
    if (rnd() < 0.5) { ctx.globalAlpha = 0.55; for (let x = w * 0.08; x < w * 0.92; x += Math.max(2.5, w / 18)) ctx.fillRect(x, y - bh * 0.4, lw, bh * 0.8); ctx.globalAlpha = 1; }
  }
  // Head and tail gilt rolls
  const roll = (y: number) => {
    ctx.fillStyle = gold(ctx, 0, 0, w, 0, giltDull);
    const lw = Math.max(0.8, h * 0.0022);
    ctx.fillRect(0, y, w, lw); ctx.fillRect(0, y + lw * 2.5, w, lw * 0.7);
    ctx.globalAlpha = 0.7; for (let x = w * 0.05; x < w * 0.95; x += Math.max(3, w / 12)) { ctx.beginPath(); ctx.arc(x, y + lw * 5, lw * 0.9, 0, Math.PI * 2); ctx.fill(); } ctx.globalAlpha = 1;
  };
  roll(h * 0.018); roll(h * 0.955);

  // Panels between the bands: ornaments, and the title in one of them
  const edges = [top, ...bands, bot];
  const panels = edges.slice(0, -1).map((y, i) => [y, edges[i + 1]] as const);
  const titlePanel = panels.length >= 3 ? 1 : 0;
  const authorPanel = panels.length >= 4 ? 2 : -1;
  const title = (s.title ?? (rnd() < 0.7 ? DECO_TITLES[Math.floor(rnd() * DECO_TITLES.length)] : '')).trim();
  const author = (s.author ?? '').trim();
  const orn = ORN[Math.floor(rnd() * ORN.length)];
  const vertical = w < h * 0.11 || nb === 0;
  const fancy = rnd() < 0.45;

  let skip = -1;
  panels.forEach(([y0, y1], i) => {
    const ph = y1 - y0;
    if (i === skip) return;
    if (nb && i === titlePanel && title) {
      // A reading book's title has to be legible: run it up the spine if it would be tiny across it
      const across = !vertical && reading ? wrapSize(ctx, title.toUpperCase(), w * 0.74, (ph - bh * 3.2) * 0.86) : 99;
      const up = vertical || across < Math.max(9, h * 0.028);
      const span = up && reading && panels.length >= 4 ? (panels[titlePanel + 1][1] - y0) : ph;
      if (span !== ph) skip = titlePanel + 1;
      titleBlock(ctx, rnd, title, 0, y0 + bh * 1.6, w, span - bh * 3.2, giltDull, reading, up, true);
    }
    else if (nb && i === authorPanel && author && !(reading && panels.length >= 4 && (vertical || wrapSize(ctx, title.toUpperCase(), w * 0.74, (panels[titlePanel][1] - panels[titlePanel][0] - bh * 3.2) * 0.86) < Math.max(9, h * 0.028)))) titleBlock(ctx, rnd, shortAuthor(author), 0, y0 + bh * 1.6, w, ph - bh * 3.2, giltDull, reading, vertical, false);
    else if (nb && (fancy || i % 2 === 0)) ornament(ctx, orn, w / 2, (y0 + y1) / 2, Math.min(w * 0.42, ph * 0.5) * (fancy ? 1 : 0.7), giltDull);
    else if (nb && rnd() < 0.5) ornament(ctx, '◆', w / 2, (y0 + y1) / 2, Math.min(w * 0.14, ph * 0.2), giltDull);
  });
  if (!nb && title) {
    // Plain spine: a long vertical title, framed by gilt rules
    titleBlock(ctx, rnd, title, 0, h * 0.12, w, h * 0.62, giltDull, reading, true, true);
    if (author) titleBlock(ctx, rnd, shortAuthor(author), 0, h * 0.78, w, h * 0.1, giltDull, reading, false, false);
  }

  // Age: old leather loses its colour
  ctx.globalCompositeOperation = 'saturation'; ctx.fillStyle = `rgba(128,128,128,${0.18 + age * 0.3})`; ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';
  // The round of the spine: dark edges, a soft highlight left of centre, light from the upper left
  const g = ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, 'rgba(0,0,0,.7)'); g.addColorStop(0.1, 'rgba(0,0,0,.25)'); g.addColorStop(0.32, 'rgba(255,236,206,.16)');
  g.addColorStop(0.5, 'rgba(255,236,206,.05)'); g.addColorStop(0.82, 'rgba(0,0,0,.28)'); g.addColorStop(1, 'rgba(0,0,0,.75)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  const v = ctx.createLinearGradient(0, 0, 0, h);
  v.addColorStop(0, 'rgba(0,0,0,.35)'); v.addColorStop(0.05, 'rgba(0,0,0,0)'); v.addColorStop(0.94, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.45)');
  ctx.fillStyle = v; ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

function shortAuthor(a: string) { return a.split(',')[0].trim().split(/\s+/).pop() ?? a; }

function ornament(ctx: CanvasRenderingContext2D, ch: string, x: number, y: number, size: number, dull: number) {
  if (size < 5) return;
  ctx.save();
  ctx.font = `${size}px 'Source Serif 4', Georgia, serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.fillText(ch, x + size * 0.04, y + size * 0.06);
  ctx.fillStyle = gold(ctx, x - size / 2, y - size / 2, x + size / 2, y + size / 2, dull);
  ctx.fillText(ch, x, y);
  ctx.restore();
}

/** A title: on a coloured leather label with a gilt border when it's the title; tooled straight onto the leather for the author. */
function titleBlock(ctx: CanvasRenderingContext2D, rnd: Rnd, text: string, x: number, y: number, w: number, h: number, dull: number, reading: boolean, vertical: boolean, label: boolean) {
  if (h < 6 || w < 6) return;
  ctx.save();
  const pad = w * 0.09;
  if (label) {
    const lc = LABEL[Math.floor(rnd() * LABEL.length)];
    ctx.fillStyle = lc; ctx.fillRect(x + pad, y, w - pad * 2, h);
    ctx.globalCompositeOperation = 'soft-light'; ctx.fillStyle = 'rgba(255,220,180,.18)'; ctx.fillRect(x + pad, y, w - pad * 2, h * 0.5); ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = gold(ctx, x, y, x + w, y + h, dull); ctx.lineWidth = Math.max(0.8, w * 0.012);
    ctx.strokeRect(x + pad + ctx.lineWidth, y + ctx.lineWidth, w - pad * 2 - ctx.lineWidth * 2, h - ctx.lineWidth * 2);
  }
  const words = text.toUpperCase();
  const boxW = w - pad * 2 - w * 0.08, boxH = h * 0.86;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = gold(ctx, x, y, x + w, y + h, reading ? dull * 0.4 : dull);
  const family = `'Source Serif 4', Georgia, serif`;
  if (vertical) {
    // Run the title up the spine: one line, or two if that lets it be bigger
    ctx.translate(x + w / 2, y + h / 2); ctx.rotate(-Math.PI / 2);
    const fit1 = () => { let sz = Math.min(boxW * 0.62, 40); ctx.font = `700 ${sz}px ${family}`; const tw = ctx.measureText(words).width; if (tw > boxH) sz *= boxH / tw; return sz; };
    let size = fit1();
    let rows = [words];
    const parts = words.split(/\s+/);
    if (parts.length > 1 && size < boxW * 0.4) {
      let best = { size: 0, rows: [] as string[] };
      for (let i = 1; i < parts.length; i++) {
        const r2 = [parts.slice(0, i).join(' '), parts.slice(i).join(' ')];
        let sz = boxW * 0.4;
        ctx.font = `700 ${sz}px ${family}`;
        const tw = Math.max(...r2.map((t) => ctx.measureText(t).width));
        if (tw > boxH) sz *= boxH / tw;
        if (sz > best.size) best = { size: sz, rows: r2 };
      }
      if (best.size > size * 1.15) { size = best.size; rows = best.rows; }
    }
    if (size >= 4) {
      ctx.font = `700 ${size}px ${family}`;
      const lh = size * 1.08, y0 = -((rows.length - 1) * lh) / 2;
      rows.forEach((row, i) => {
        ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillText(row, size * 0.05, y0 + i * lh + size * 0.07);
        ctx.fillStyle = gold(ctx, -boxH / 2, 0, boxH / 2, 0, reading ? dull * 0.4 : dull); ctx.fillText(row, 0, y0 + i * lh);
      });
    }
  } else {
    // Horizontal lines, as on old labels: fit the most words per line at the largest size that fits
    const lines = wrap(ctx, words, boxW, boxH, family, label ? 700 : 600);
    const { size, rows } = lines;
    if (size >= 4) {
      ctx.font = `${label ? 700 : 600} ${size}px ${family}`;
      const lh = size * 1.12, y0 = y + h / 2 - ((rows.length - 1) * lh) / 2;
      rows.forEach((row, i) => {
        ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillText(row, x + w / 2 + size * 0.05, y0 + i * lh + size * 0.07);
        ctx.fillStyle = gold(ctx, x, y0 + i * lh - size / 2, x + w, y0 + i * lh + size / 2, reading ? dull * 0.4 : dull);
        ctx.fillText(row, x + w / 2, y0 + i * lh);
      });
    }
  }
  ctx.restore();
}

function wrapSize(ctx: CanvasRenderingContext2D, text: string, W: number, H: number) { return wrap(ctx, text, W, H, `'Source Serif 4', Georgia, serif`, 700).size; }

function wrap(ctx: CanvasRenderingContext2D, text: string, W: number, H: number, family: string, weight: number) {
  const words = text.split(/\s+/).filter(Boolean);
  for (let size = Math.min(W * 0.34, H * 0.6, 34); size >= 4; size *= 0.9) {
    ctx.font = `${weight} ${size}px ${family}`;
    const rows: string[] = [];
    let cur = '';
    let ok = true;
    for (const wd of words) {
      const t = cur ? `${cur} ${wd}` : wd;
      if (ctx.measureText(t).width <= W) cur = t;
      else { if (!cur) { ok = false; break; } rows.push(cur); cur = wd; if (ctx.measureText(wd).width > W) { ok = false; break; } }
    }
    if (cur) rows.push(cur);
    if (ok && rows.length * size * 1.12 <= H) return { size, rows };
  }
  return { size: 0, rows: [] as string[] };
}

/** Wood: a texture tile, tinted and lit. Used for shelves and the back panelling. */
export function paintWood(ctx: CanvasRenderingContext2D, img: HTMLImageElement | null, x: number, y: number, w: number, h: number, scale: number, tint = 'rgba(40,20,8,.35)') {
  ctx.save();
  if (img) {
    const pat = ctx.createPattern(img, 'repeat');
    if (pat) { pat.setTransform?.(new DOMMatrix().translateSelf(x, y).scaleSelf(scale, scale)); ctx.fillStyle = pat; ctx.fillRect(x, y, w, h); }
  } else { ctx.fillStyle = '#2a170c'; ctx.fillRect(x, y, w, h); }
  ctx.fillStyle = tint; ctx.fillRect(x, y, w, h);
  ctx.restore();
}

export const shadeOf = shade;
