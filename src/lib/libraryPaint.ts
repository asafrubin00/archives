// Paints one layer of a library scene (wall, shelves, decorative books) onto a canvas.
import type { Deco, Plank, Scene } from './library';
import { paintSpine, paintWood, seeded, type Textures } from './spines';

export function paintLayer(canvas: HTMLCanvasElement, scene: Scene, layer: 0 | 1 | 2, tex: Textures | null, light: boolean) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const { W, H } = scene;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (layer === 0) wall(ctx, scene, tex, light);
  for (const p of scene.planks) if (p.layer === layer && scene.style === 'bookcase') caseBack(ctx, scene, p, tex);
  for (const d of scene.deco) if (d.layer === layer) deco(ctx, d, tex);
  for (const p of scene.planks) if (p.layer === layer) plank(ctx, p, scene, tex);
  if (layer === 2 && scene.frame) frame(ctx, scene, tex);
}

function wall(ctx: CanvasRenderingContext2D, s: Scene, tex: Textures | null, light: boolean) {
  const { W, H } = s;
  if (s.style === 'stacks') {
    paintWood(ctx, tex?.panel ?? null, 0, 0, W, H, Math.max(0.6, s.scale * 1.1), light ? 'rgba(30,14,4,.45)' : 'rgba(10,5,2,.72)');
  } else {
    paintWood(ctx, tex?.wood ?? null, 0, 0, W, H, Math.max(0.5, s.scale), light ? 'rgba(25,12,4,.55)' : 'rgba(8,4,2,.8)');
  }
}

/** The back of each bookcase compartment, in shadow under the shelf above */
function caseBack(ctx: CanvasRenderingContext2D, s: Scene, p: Plank, tex: Textures | null) {
  void tex;
  const g = ctx.createLinearGradient(0, p.y - s.scale * 380 * 1.25, 0, p.y);
  g.addColorStop(0, 'rgba(0,0,0,.65)'); g.addColorStop(0.25, 'rgba(0,0,0,.2)'); g.addColorStop(1, 'rgba(0,0,0,.35)');
  ctx.fillStyle = g; ctx.fillRect(p.x0, p.y - s.scale * 380 * 1.25, p.x1 - p.x0, s.scale * 380 * 1.25);
}

function plank(ctx: CanvasRenderingContext2D, p: Plank, s: Scene, tex: Textures | null) {
  const w = p.x1 - p.x0;
  // Shadow the shelf throws below it
  const sh = ctx.createLinearGradient(0, p.y + p.front, 0, p.y + p.front * 2.4);
  sh.addColorStop(0, 'rgba(0,0,0,.7)'); sh.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sh; ctx.fillRect(p.x0, p.y + p.front, w, p.front * 1.4);
  // The top, a sliver seen from just above, and the front edge
  paintWood(ctx, tex?.wood ?? null, p.x0, p.y - p.front * 0.28, w, p.front * 1.28, Math.max(0.35, s.scale * 0.6), 'rgba(20,10,4,.25)');
  const g = ctx.createLinearGradient(0, p.y - p.front * 0.28, 0, p.y + p.front);
  g.addColorStop(0, 'rgba(0,0,0,.55)'); g.addColorStop(0.2, 'rgba(0,0,0,.25)'); g.addColorStop(0.22, 'rgba(255,226,180,.32)'); g.addColorStop(0.3, 'rgba(255,226,180,.06)'); g.addColorStop(1, 'rgba(0,0,0,.5)');
  ctx.fillStyle = g; ctx.fillRect(p.x0, p.y - p.front * 0.28, w, p.front * 1.28);
}

function frame(ctx: CanvasRenderingContext2D, s: Scene, tex: Textures | null) {
  const f = s.frame!;
  for (const x of [f.x0, f.x1]) {
    paintWood(ctx, tex?.wood ?? null, x, 0, f.w, s.H, Math.max(0.4, s.scale * 0.7), 'rgba(18,9,3,.35)');
    const g = ctx.createLinearGradient(x, 0, x + f.w, 0);
    g.addColorStop(0, 'rgba(0,0,0,.6)'); g.addColorStop(0.15, 'rgba(255,226,180,.12)'); g.addColorStop(0.5, 'rgba(0,0,0,.05)'); g.addColorStop(1, 'rgba(0,0,0,.7)');
    ctx.fillStyle = g; ctx.fillRect(x, 0, f.w, s.H);
  }
}

function deco(ctx: CanvasRenderingContext2D, d: Deco, tex: Textures | null) {
  ctx.save();
  // Soft shadow on the wall to the right (the light is on the left)
  ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = Math.max(6, d.h * 0.04); ctx.shadowOffsetX = Math.max(3, d.w * 0.12);
  ctx.fillStyle = 'rgba(0,0,0,.5)';
  if (d.kind === 'up') ctx.fillRect(d.x, d.y - d.h, d.w, d.h); else ctx.fillRect(d.x, d.y - d.h, d.w, d.h);
  ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0;
  if (d.kind === 'up') {
    ctx.translate(d.x, d.y - d.h);
    paintSpine(ctx, tex, { w: d.w, h: d.h, seed: d.seed, role: 'deco' });
  } else if (d.face === 'pages') {
    pages(ctx, d);
  } else {
    // Lying down: a spine on its side, its title mostly reading the right way up
    if (seeded(d.seed)() < 0.7) { ctx.translate(d.x + d.w, d.y - d.h); ctx.rotate(Math.PI / 2); } else { ctx.translate(d.x, d.y); ctx.rotate(-Math.PI / 2); }
    paintSpine(ctx, tex, { w: d.h, h: d.w, seed: d.seed, role: 'deco' });
  }
  ctx.restore();
  if (d.dim < 1) {
    ctx.fillStyle = `rgba(0,0,0,${(1 - d.dim) * 0.85})`;
    ctx.fillRect(d.x - 0.5, d.y - d.h - 0.5, d.w + 1, d.h + 1);
  }
}

/** The page edges of a book lying flat, with a sliver of each cover */
function pages(ctx: CanvasRenderingContext2D, d: Deco) {
  const rnd = seeded(d.seed);
  const top = d.y - d.h, c = Math.max(1.5, d.h * 0.12);
  const leather = ['#4a1a12', '#2a1a10', '#1e2a1c', '#5a3a1e'][Math.floor(rnd() * 4)];
  ctx.fillStyle = leather; ctx.fillRect(d.x, top, d.w, d.h);
  const g = ctx.createLinearGradient(0, top + c, 0, d.y - c);
  g.addColorStop(0, '#8f7a56'); g.addColorStop(0.45, '#b8a47c'); g.addColorStop(1, '#6e5b3e');
  ctx.fillStyle = g; ctx.fillRect(d.x + d.w * 0.015, top + c, d.w * 0.97, d.h - c * 2);
  ctx.fillStyle = 'rgba(90,70,40,.35)';
  for (let y = top + c + 1.5; y < d.y - c; y += 1.6 + rnd()) ctx.fillRect(d.x + d.w * 0.015, y, d.w * 0.97, 0.5);
  // Foxing and grime towards the ends
  const e = ctx.createLinearGradient(d.x, 0, d.x + d.w, 0);
  e.addColorStop(0, 'rgba(40,25,8,.7)'); e.addColorStop(0.18, 'rgba(60,40,15,.1)'); e.addColorStop(0.5, 'rgba(60,40,15,0)'); e.addColorStop(0.82, 'rgba(60,40,15,.1)'); e.addColorStop(1, 'rgba(40,25,8,.7)');
  ctx.fillStyle = e; ctx.fillRect(d.x, top + c, d.w, d.h - c * 2);
}
