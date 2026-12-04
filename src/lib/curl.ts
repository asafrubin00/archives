// Page curl for the Reader.
//
// The book is rendered live in an iframe, which can't be bent. So: after every page turn we take a picture of the page
// as it looks (a "snapshot"), and when you turn, a canvas laid over the book draws that picture folding over, while the
// real book underneath has already moved to the new page. One picture covers both directions:
//   forward:  the snapshot is the sheet lifting away; the real (next) page shows where it has lifted off
//   backward: the real (previous) page is the sheet coming back; the snapshot is what it hasn't covered yet
// The fold is a flat fold (the line halfway between the page corner and your finger), shaded so it reads as paper.

import { Roll } from './curl3d';

type Pt = { x: number; y: number };
export type Dir = 'next' | 'prev';

// ---------- Snapshot: draw the visible part of the book frame into a canvas ----------
const dataUrls = new Map<string, Promise<string>>();
function toDataUrl(url: string): Promise<string> {
  if (url.startsWith('data:')) return Promise.resolve(url);
  let p = dataUrls.get(url);
  if (!p) {
    p = fetch(url).then((r) => r.blob()).then((b) => new Promise<string>((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result)); fr.onerror = () => rej(fr.error);
      fr.readAsDataURL(b);
    })).catch(() => url);
    dataUrls.set(url, p);
  }
  return p;
}

/** Every url(...) in some CSS swapped for an inline copy, so it still loads inside an SVG picture. */
async function inlineUrls(css: string, base: string): Promise<string> {
  const urls = [...new Set([...css.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)].map((m) => m[2]))].filter((u) => !u.startsWith('data:') && !u.startsWith('#'));
  const map = new Map<string, string>();
  await Promise.all(urls.map(async (u) => { try { map.set(u, await toDataUrl(new URL(u, base).href)); } catch { /* leave it */ } }));
  return css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (all, _q, u) => (map.has(u) ? `url("${map.get(u)}")` : all));
}

const cssCache = new WeakMap<Document, Promise<string>>();
function docCSS(doc: Document): Promise<string> {
  let p = cssCache.get(doc);
  if (!p) {
    p = (async () => {
      const parts: string[] = [];
      const nsAll: string[] = [];
      const sheets = [...Array.from(doc.styleSheets), ...((doc as Document & { adoptedStyleSheets?: CSSStyleSheet[] }).adoptedStyleSheets ?? [])];
      for (const sh of sheets) {
        try {
          const rules = Array.from(sh.cssRules);
          // @namespace rules hold a url() that's a name, not a file: keep them as they are
          const ns = rules.filter((r) => r.constructor.name === 'CSSNamespaceRule' || r.cssText.startsWith('@namespace')).map((r) => r.cssText);
          const rest = rules.filter((r) => !ns.includes(r.cssText)).map((r) => r.cssText).join('\n');
          nsAll.push(...ns);
          parts.push(await inlineUrls(rest, sh.href ?? doc.baseURI));
        } catch { /* unreadable sheet */ }
      }
      return [...new Set(nsAll), ...parts].join('\n'); // @namespace has to come before everything else
    })();
    cssCache.set(doc, p);
  }
  return p;
}

/** Re-read styles next time (after Aa changes). */
export function forgetStyles(doc: Document) { cssCache.delete(doc); }

export interface SnapArea { left: number; top: number; width: number; height: number }

/**
 * A picture of what the book frame shows inside `area` (screen coordinates), on a `bg` background.
 * Returns null if the browser won't draw it.
 */
export async function snapshot(doc: Document, area: SnapArea, bg: string, dpr: number): Promise<HTMLCanvasElement | null> {
  const frame = doc.defaultView?.frameElement as HTMLIFrameElement | null;
  if (!frame) return null;
  const fr = frame.getBoundingClientRect();
  const css = await docCSS(doc);
  // Clone the page; swap images for inline copies (an SVG picture can't load outside files)
  const root = doc.documentElement.cloneNode(true) as HTMLElement;
  root.querySelectorAll('script, link, style').forEach((n) => n.remove());
  const imgs = [...root.querySelectorAll('img, image')] as Element[];
  await Promise.all(imgs.map(async (el) => {
    for (const a of ['src', 'href', 'xlink:href']) {
      const v = el.getAttribute(a);
      if (v && !v.startsWith('data:')) { try { el.setAttribute(a, await toDataUrl(new URL(v, doc.baseURI).href)); } catch { /* skip */ } }
    }
  }));
  root.style.setProperty('width', `${fr.width}px`, 'important');
  root.style.setProperty('height', `${fr.height}px`, 'important');
  const html = new XMLSerializer().serializeToString(root);
  const rootFont = doc.defaultView!.getComputedStyle(doc.documentElement).fontSize;
  const x = fr.left - area.left, y = fr.top - area.top;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${area.width}" height="${area.height}" style="font-size:${rootFont}">`
    + `<foreignObject x="0" y="0" width="${area.width}" height="${area.height}">`
    + `<div xmlns="http://www.w3.org/1999/xhtml" style="position:relative;width:${area.width}px;height:${area.height}px;overflow:hidden;background:${bg}">`
    + `<style>${css.replace(/<\/style/gi, '<\\/style')}</style>`
    + `<div style="position:absolute;left:${x}px;top:${y}px;width:${fr.width}px;height:${fr.height}px">${html}</div>`
    + `</div></foreignObject></svg>`;
  const img = new Image();
  img.decoding = 'sync';
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  try { await img.decode(); } catch { return null; }
  const c = document.createElement('canvas');
  c.width = Math.round(area.width * dpr); c.height = Math.round(area.height * dpr);
  const g = c.getContext('2d')!;
  g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  // WebKit sometimes draws a foreignObject picture blank the first time: draw again once it's settled
  await new Promise((r) => requestAnimationFrame(() => r(null)));
  g.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

// ---------- The curl itself ----------
const ease = (t: number) => 1 - Math.pow(1 - t, 3);
const sub = (a: Pt, b: Pt) => ({ x: a.x - b.x, y: a.y - b.y });
const len = (a: Pt) => Math.hypot(a.x, a.y);

export class Curl {
  readonly canvas: HTMLCanvasElement;
  private g!: CanvasRenderingContext2D;
  /** The rolled (3D) page, when the browser can do WebGL; otherwise the flat fold below. */
  private roll: Roll | null = null;
  private w = 0; private h = 0; private dpr = 1;
  snap: HTMLCanvasElement | null = null;
  private s: null | { dir: Dir; C: Pt; F: Pt; L: number; R: number; ready: boolean } = null;
  private raf = 0;
  spread = false;
  paper = '#f3eee4';
  shadowAlpha = 0.45;

  constructor(host: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'curl-layer';
    host.append(this.canvas);
    try { this.roll = new Roll(this.canvas); } catch (e) {
      console.warn('Page roll unavailable, using the flat fold:', (e as Error).message);
      // A canvas that tried WebGL can't switch to 2D: use a fresh one
      const c = document.createElement('canvas');
      c.className = 'curl-layer';
      this.canvas.replaceWith(c);
      (this as { canvas: HTMLCanvasElement }).canvas = c;
      this.g = c.getContext('2d')!;
    }
  }

  get active() { return !!this.s; }

  resize(w: number, h: number) {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = w; this.h = h;
    this.canvas.width = Math.round(w * this.dpr); this.canvas.height = Math.round(h * this.dpr);
    this.canvas.style.width = `${w}px`; this.canvas.style.height = `${h}px`;
  }

  /** Starts a turn from a point (stage coordinates). False if there's no picture to curl yet. */
  begin(dir: Dir, at: Pt): boolean {
    if (!this.snap || !this.w) return false;
    cancelAnimationFrame(this.raf);
    const L = this.spread ? this.w / 2 : 0, R = this.w;
    const C = { x: R, y: at.y > this.h / 2 ? this.h : 0 };
    this.s = { dir, C, F: dir === 'next' ? { x: R - 1, y: C.y } : { x: L - (R - L) + 1, y: C.y }, L, R, ready: false };
    this.canvas.style.display = 'block';
    this.drawCover();
    return true;
  }

  /** The book underneath has moved; from now on show the fold. */
  ready() { if (this.s) { this.s.ready = true; this.draw(); } }

  /** Follows the finger. Going back, the sheet starts folded right over and comes back twice as fast as the finger. */
  move(at: Pt, start: Pt) {
    if (!this.s) return;
    const s = this.s;
    this.s.F = this.constrain(s.dir === 'next' ? at : { x: s.L - (s.R - s.L) + (at.x - start.x) * 2, y: at.y });
    if (this.s.ready) this.draw();
  }

  /** Lets go. Finishes the turn or springs back, and says which. */
  end(vx: number): Promise<boolean> {
    const s = this.s;
    if (!s) return Promise.resolve(false);
    const mid = (s.L + s.R) / 2;
    const done = s.dir === 'next' ? (vx < -0.3 || (vx < 0.3 && s.F.x < mid)) : (vx > 0.3 || (vx > -0.3 && s.F.x > s.L));
    return this.animateTo(this.target(done ? 'finish' : 'back'), 260).then(() => done);
  }

  /** A whole turn on its own (a tap or an arrow key). */
  auto(): Promise<void> {
    const s = this.s;
    if (!s) return Promise.resolve();
    const from = { ...s.F }, to = this.target('finish');
    const lift = (s.C.y === 0 ? 1 : -1) * this.h * 0.12;
    return this.run(420, (t) => {
      const k = ease(t);
      return this.constrain({ x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k + Math.sin(Math.PI * k) * lift });
    });
  }

  /** Hides the layer, once the real page is showing what the picture showed. */
  finish() {
    cancelAnimationFrame(this.raf); this.s = null;
    if (this.roll) this.roll.clear(); else this.g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.canvas.style.display = 'none';
  }

  /** Covers the book with the picture (used while the real page catches up after a spring-back). */
  cover() {
    if (!this.snap) return;
    this.canvas.style.display = 'block';
    if (this.roll) { cancelAnimationFrame(this.raf); this.roll.full(this.snap, this.w, this.h); return; }
    this.g.setTransform(1, 0, 0, 1, 0, 0); this.g.drawImage(this.snap, 0, 0, this.canvas.width, this.canvas.height);
  }

  private target(kind: 'finish' | 'back'): Pt {
    const s = this.s!;
    const nextLike = (s.dir === 'next') === (kind === 'finish');
    // Finished forward = the sheet folded all the way over the spine; back = flat at the corner
    return nextLike ? { x: s.L - (s.R - s.L), y: s.C.y } : { x: s.R, y: s.C.y };
  }

  private animateTo(to: Pt, ms: number) {
    const from = { ...this.s!.F };
    return this.run(ms, (t) => { const k = ease(t); return { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k }; });
  }

  private run(ms: number, at: (t: number) => Pt): Promise<void> {
    cancelAnimationFrame(this.raf);
    return new Promise((res) => {
      const t0 = performance.now();
      const step = () => {
        if (!this.s) return res();
        const t = Math.min(1, (performance.now() - t0) / ms);
        this.s.F = at(t);
        if (this.s.ready) this.draw();
        if (t < 1) this.raf = requestAnimationFrame(step); else res();
      };
      this.raf = requestAnimationFrame(step);
    });
  }

  /** The sheet is held at the spine, so the corner can't be pulled further away than the page allows. */
  private constrain(p: Pt): Pt {
    const s = this.s!;
    const pw = s.R - s.L;
    let F = { x: Math.max(s.L - pw, Math.min(s.R, p.x)), y: Math.max(-this.h * 0.2, Math.min(this.h * 1.2, p.y)) };
    const near = { x: s.L, y: s.C.y }, far = { x: s.L, y: this.h - s.C.y };
    let d = sub(F, near);
    if (len(d) > pw) F = { x: near.x + d.x / len(d) * pw, y: near.y + d.y / len(d) * pw };
    const diag = Math.hypot(pw, this.h);
    d = sub(F, far);
    if (len(d) > diag) F = { x: far.x + d.x / len(d) * diag, y: far.y + d.y / len(d) * diag };
    return F;
  }

  private drawCover() {
    if (this.roll) { if (this.snap) this.roll.full(this.snap, this.w, this.h); return; }
    const g = this.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (this.snap) g.drawImage(this.snap, 0, 0, this.canvas.width, this.canvas.height);
  }

  private draw() {
    if (this.roll) { const st = this.s!; this.roll.render(st, this.snap!, this.w, this.h, this.paper, this.spread, this.shadowAlpha * 0.8); return; }
    const s = this.s!, g = this.g, d = this.dpr, W = this.w, H = this.h;
    const { C, F, L, R } = s;
    g.setTransform(d, 0, 0, d, 0, 0);
    g.clearRect(0, 0, W, H);
    const snap = this.snap!;
    // Fold line: halfway between corner and finger, at right angles to that line
    const M = { x: (C.x + F.x) / 2, y: (C.y + F.y) / 2 };
    const n0 = sub(C, F), nl = len(n0) || 1;
    const n = { x: n0.x / nl, y: n0.y / nl }; // points from fold towards the corner
    const t = { x: -n.y, y: n.x };
    const far = Math.hypot(W, H) * 2;
    // The half of the page on the corner side of the fold (what has lifted)
    const lifted = (ctx: CanvasRenderingContext2D) => {
      ctx.beginPath();
      ctx.moveTo(M.x + t.x * far, M.y + t.y * far);
      ctx.lineTo(M.x + t.x * far + n.x * far, M.y + t.y * far + n.y * far);
      ctx.lineTo(M.x - t.x * far + n.x * far, M.y - t.y * far + n.y * far);
      ctx.lineTo(M.x - t.x * far, M.y - t.y * far);
      ctx.closePath();
    };
    const pageRect = (ctx: CanvasRenderingContext2D) => { ctx.beginPath(); ctx.rect(L, 0, R - L, H); };
    const drawSnap = () => g.drawImage(snap, 0, 0, W, H);

    // 1. The flat, unturned part
    // Two-page spread, going forward: the left page stays as it was until the sheet covers it (going back, the real left page shows)
    if (this.spread && s.dir === 'next') { g.save(); g.beginPath(); g.rect(0, 0, L, H); g.clip(); drawSnap(); g.restore(); }
    g.save(); pageRect(g); g.clip();
    if (s.dir === 'next') {
      // snapshot everywhere except where it has lifted (the real next page shows there)
      g.save(); g.beginPath(); g.rect(L, 0, R - L, H); lifted(g); g.clip('evenodd'); drawSnap(); g.restore();
    } else {
      // the real previous page shows on the spine side; the snapshot is still visible on the corner side
      g.save(); lifted(g); g.clip(); drawSnap(); g.restore();
    }
    // 2. Shadow the sheet casts onto the page below it, along the fold
    const sh = Math.min(48, nl * 0.35);
    g.save(); lifted(g); g.clip();
    let gr = g.createLinearGradient(M.x, M.y, M.x + n.x * sh, M.y + n.y * sh);
    gr.addColorStop(0, `rgba(0,0,0,${this.shadowAlpha})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.restore();
    g.restore();

    // 3. The flap: the lifted part, mirrored across the fold, showing the back of the paper
    g.save();
    // reflection across the fold line
    const a = t.x * t.x - t.y * t.y, b = 2 * t.x * t.y;
    g.transform(a, b, b, -a, M.x - a * M.x - b * M.y, M.y - b * M.x + a * M.y);
    pageRect(g); g.clip(); lifted(g); g.clip();
    g.fillStyle = this.paper; g.fillRect(L, 0, R - L, H);
    g.globalAlpha = 0.07; drawSnap(); g.globalAlpha = 1; // the print showing through from the other side
    g.restore();
    // shading across the flap: darker in the crease, a soft highlight, then flat
    g.save();
    g.transform(a, b, b, -a, M.x - a * M.x - b * M.y, M.y - b * M.x + a * M.y);
    pageRect(g); g.clip(); lifted(g); g.clip();
    g.setTransform(d, 0, 0, d, 0, 0);
    const fw = Math.max(1, nl / 2);
    gr = g.createLinearGradient(M.x, M.y, M.x - n.x * fw, M.y - n.y * fw);
    gr.addColorStop(0, 'rgba(0,0,0,.22)'); gr.addColorStop(0.18, 'rgba(255,255,255,.10)'); gr.addColorStop(0.5, 'rgba(0,0,0,.03)'); gr.addColorStop(1, 'rgba(0,0,0,.12)');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.restore();
  }
}
