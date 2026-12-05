import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTheme } from '../components/Shell';
import { Icon } from '../components/ui';
import { yearLabel } from '../lib/dates';
import { NavButtons } from '../lib/nav';
import { useStore } from '../lib/store';
import type { Book } from '../lib/types';
import { buildScene, LIBRARY_STYLES, type LibraryStyle, type Scene } from '../lib/library';
import { paintLayer } from '../lib/libraryPaint';
import { paintSpine, textures, type Textures } from '../lib/spines';

type ShelfStyle = LibraryStyle | 'classic';
const STYLE_KEY = 'archives.library';
const readStyle = (): ShelfStyle => { try { const v = localStorage.getItem(STYLE_KEY); if (v && (v === 'classic' || LIBRARY_STYLES.some((s) => s.id === v))) return v as ShelfStyle; } catch { /* private mode */ } return 'stacks'; };

// Reading Now: the books you're in the middle of, standing on a shelf as old leather-bound volumes. Hover (or tap) to
// light one up; click (or tap again) to take it down: it slides out, turns to show its cover and comes to the middle.
// Each book is a small 3D box in CSS (spine, covers, page edges), so it stays smooth on an iPad mini.

/** Small seeded random numbers, so every book keeps its look and place. */
function seeded(id: string) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return () => { h += 0x6d2b79f5; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const screenSize = () => {
  const vv = window.visualViewport;
  const ok = vv && Math.abs(vv.scale - 1) < 0.01;
  return { w: Math.round(Math.max(window.innerWidth, ok ? vv!.width : 0)), h: Math.round(ok ? vv!.height : window.innerHeight) };
};
function useViewport() {
  const [v, setV] = useState(screenSize);
  useEffect(() => {
    let raf = 0;
    const timers: number[] = [];
    const read = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => setV((o) => { const n = screenSize(); return n.w === o.w && n.h === o.h ? o : n; })); };
    const rotated = () => { read(); for (const ms of [150, 400, 900]) timers.push(window.setTimeout(read, ms)); };
    window.addEventListener('resize', read);
    window.visualViewport?.addEventListener('resize', read);
    window.addEventListener('orientationchange', rotated);
    return () => {
      window.removeEventListener('resize', read); window.visualViewport?.removeEventListener('resize', read);
      window.removeEventListener('orientationchange', rotated); cancelAnimationFrame(raf); timers.forEach(clearTimeout);
    };
  }, []);
  return v;
}

// Old bindings: leather colours
const LEATHERS = ['#5b1d18', '#3d1a14', '#1f3a2c', '#1c2b45', '#7a4a22', '#4a2c1a', '#2a1f1a', '#4b1630', '#2f3b23', '#6b2a1a'];
const STYLES = ['bands', 'label', 'panels'] as const;

export interface Vol { book: Book; x: number; w: number; h: number; d: number; lean: number; leather: string; style: typeof STYLES[number] }

/** Spines on one shelf (two on an upright phone), centred, heights and thicknesses varying like real books. */
export function shelve(books: Book[], W: number, H: number): { vols: Vol[][]; shelfY: number[]; scale: number } {
  const land = W > H;
  // Held upright, more than a handful of books go on two shelves
  const rows = !land && books.length > (W < 520 ? 4 : 5) ? 2 : 1;
  const per = Math.ceil(books.length / rows);
  const baseH = Math.min(rows === 2 ? H * 0.3 : H * (land ? 0.52 : 0.4), 440);
  const scale = baseH / 380;
  const rowsOut: Vol[][] = [];
  const shelfY: number[] = [];
  for (let r = 0; r < rows; r++) {
    const slice = books.slice(r * per, (r + 1) * per);
    const vols: Vol[] = slice.map((b) => {
      const rnd = seeded(b.id);
      const pages = b.pages ?? 320;
      const h = baseH * (0.84 + rnd() * 0.16);
      return {
        book: b, x: 0, h,
        w: Math.max(30, Math.min(78, 22 + pages / 9)) * scale * (0.9 + rnd() * 0.2),
        d: h * 0.66, lean: 0,
        leather: LEATHERS[Math.floor(rnd() * LEATHERS.length)],
        style: STYLES[Math.floor(rnd() * STYLES.length)],
      };
    });
    const gap = 2 * scale;
    // Never wider than the screen: thin the books down if the row would overflow
    const want = vols.reduce((s, v) => s + v.w + gap, 0) + (vols.length > 2 ? vols[vols.length - 1].h * 0.12 : 0);
    if (want > W * 0.9) { const k = (W * 0.9) / want; for (const v of vols) v.w *= k; }
    const total = vols.reduce((s, v) => s + v.w + gap, 0);
    let x = (W - total) / 2;
    for (const v of vols) { v.x = x; x += v.w + gap; }
    // The last book leans against its neighbour
    if (vols.length > 2) { const last = vols[vols.length - 1]; last.lean = -7; last.x += last.h * 0.06; }
    rowsOut.push(vols);
    shelfY.push(rows === 2 ? H * (r === 0 ? 0.46 : 0.84) : H * (land ? 0.74 : 0.62));
  }
  return { vols: rowsOut, shelfY, scale };
}

export function OakTable() {
  const { data, ix } = useStore();
  const nav = useNavigate();
  const [theme, toggleTheme] = useTheme();
  const { w: W, h: H } = useViewport();
  const [selected, setSelected] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [phase, setPhase] = useState<'out' | 'up' | null>(null);
  const [menu, setMenu] = useState(false);
  const hover = useMemo(() => window.matchMedia?.('(hover: hover)').matches ?? true, []);

  const max = W < 520 && H > W ? 8 : 9;
  const books = useMemo(() => {
    const opened = (b: Book) => ix.readingState.get(b.id)?.updated_at ?? b.last_opened_at ?? '';
    const seen = data.bk_books.filter((b) => opened(b)).sort((a, b) => opened(b).localeCompare(opened(a)));
    const reading = data.bk_books.filter((b) => b.status === 'reading' && !opened(b)).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    return [...seen, ...reading].slice(0, max);
  }, [data.bk_books, ix, max]);
  const [shelfStyle, setShelfStyle] = useState<ShelfStyle>(readStyle);
  const chooseStyle = (v: ShelfStyle) => { setShelfStyle(v); try { localStorage.setItem(STYLE_KEY, v); } catch { /* private mode */ } };
  const [tex, setTex] = useState<Textures | null>(null);
  useEffect(() => { let on = true; textures().then((t) => { if (on) setTex(t); }).catch(() => undefined); return () => { on = false; }; }, []);
  const scene = useMemo(() => (shelfStyle === 'classic' ? null : buildScene(shelfStyle, books, W, H)), [shelfStyle, books, W, H]);
  const { vols, shelfY, scale } = useMemo(() => (scene
    ? { vols: scene.vols.map((r) => r.map((v): Vol => ({ ...v, style: 'bands' }))), shelfY: scene.shelfY, scale: scene.scale }
    : shelve(books, W, H)), [scene, books, W, H]);

  // Taking a book down: first it slides out of the row, then it turns and comes to the middle. Putting it back reverses that.
  const pick = useCallback((id: string) => {
    setPicked(id); setPhase('out');
    window.setTimeout(() => setPhase('up'), 230);
  }, []);
  const putBack = useCallback(() => {
    setPhase('out');
    window.setTimeout(() => { setPhase(null); setPicked(null); }, 560);
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { if (picked) putBack(); else setSelected(null); setMenu(false); } };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [picked, putBack]);

  const land = W > H;
  const target = land ? { x: W * 0.34, y: H * 0.5, h: Math.min(H * 0.66, 540) } : { x: W * 0.5, y: H * 0.36, h: Math.min(H * 0.42, 480) };
  const pv = vols.flat().find((v) => v.book.id === picked);
  const pb = pv?.book;
  const authorsOf = (b: Book) => (ix.authorsByBook.get(b.id) ?? []).map((a) => a.name).join(', ');

  return (
    <div className={`oak shelf-scene ${theme}`} style={{ width: W, height: H }} onClick={() => { setMenu(false); if (!picked) setSelected(null); }}>
      {scene ? <SceneLayer scene={scene} layer={0} tex={tex} light={theme === 'light'} /> : (
        <>
          <div className="shelf-wall" />
          {shelfY.map((y, r) => (
            <div key={r} className="shelf-plank" style={{ top: y, ['--front' as string]: `${Math.round(24 * Math.max(0.75, scale))}px`, ['--top' as string]: `${Math.round(30 * Math.max(0.75, scale))}px` }} />
          ))}
          <div className="oak-light" />
        </>
      )}
      {scene && <SceneLayer scene={scene} layer={1} tex={tex} light={theme === 'light'} />}

      {/* Soft shadows the books throw on the wall behind them (the candle is to the left) */}
      {vols.map((row, r) => row.map((v) => (picked === v.book.id && phase === 'up') ? null : (
        <div key={`s${v.book.id}`} className="vol-wallshadow" style={{ left: v.x + 12 * scale, top: shelfY[r] - v.h * 0.98, width: v.w * 1.1, height: v.h, transform: v.lean ? `rotate(${v.lean}deg)` : undefined, transformOrigin: '0 100%' }} />
      )))}
      <div className={`shelf-stage${scene ? ' lib' : ''}${picked && phase === 'up' ? ' picking' : ''}`}>
        {vols.map((row, r) => row.map((v) => {
          const b = v.book;
          const isPicked = picked === b.id;
          const ph = isPicked ? phase : null;
          const baseX = v.x, baseY = shelfY[r] - v.h;
          let tf: string;
          if (ph === 'up') {
            const s = target.h / v.h;
            // Turned to face you, the cover sits to the right of the spine's axis: shift left by half its width
            tf = `translate3d(${target.x - v.w / 2 - (v.d * s) / 2}px, ${target.y - v.h / 2}px, 200px) rotateY(-90deg) rotateX(3deg) scale(${s})`;
          } else if (ph === 'out') {
            tf = `translate3d(${baseX}px, ${baseY - 8 * scale}px, ${v.d * 0.6}px) rotateY(0deg)`;
          } else {
            const lift = selected === b.id && !picked ? 6 * scale : 0;
            tf = `translate3d(${baseX}px, ${baseY - lift}px, 0) rotateZ(${v.lean}deg)`;
          }
          return (
            <div key={b.id} className={`vol${selected === b.id && !picked ? ' lit' : ''}${isPicked ? ` taken ${ph ?? ''}` : ''}`}
              style={{ width: v.w, height: v.h, transform: tf, zIndex: isPicked ? 30 : 2, transformOrigin: v.lean && !ph ? '0% 100%' : '50% 50%', ['--d' as string]: `${v.d}px`, ['--w' as string]: `${v.w}px`, ['--h' as string]: `${v.h}px` } as CSSProperties}
              role="button" tabIndex={0} aria-label={b.title}
              onMouseEnter={() => { if (hover && !picked) setSelected(b.id); }}
              onMouseLeave={() => { if (hover && !picked) setSelected((s) => (s === b.id ? null : s)); }}
              onClick={(e) => {
                e.stopPropagation();
                if (picked) { if (!isPicked) putBack(); return; }
                if (hover || selected === b.id) pick(b.id); else setSelected(b.id);
              }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !picked) pick(b.id); }}>
              {scene ? <PaintedSpine v={v} author={authorsOf(b)} tex={tex} /> : <Spine v={v} author={authorsOf(b)} scale={scale} />}
              <FrontCover v={v} author={authorsOf(b)} lib={!!scene} />
              <span className={`vol-face vol-back${scene ? ' lib' : ''}`} style={{ background: v.leather }} />
              <span className="vol-face vol-top" />
              <span className="vol-face vol-fore" />
            </div>
          );
        }))}
      </div>

      {scene && (
        <>
          <SceneLayer scene={scene} layer={2} tex={tex} light={theme === 'light'} />
          <div className={`lib-light ${theme}`} style={{ ['--lx' as string]: `${scene.light.x}px`, ['--ly' as string]: `${scene.light.y}px`, ['--lr' as string]: `${scene.light.r}px` } as CSSProperties} />
          {scene.candle && <Candle x={scene.candle.x} y={scene.candle.y} s={scene.candle.s} />}
        </>
      )}

      {!picked && (
        <div className="lib-styles" role="group" aria-label="Library style" onClick={(e) => e.stopPropagation()}>
          {[...LIBRARY_STYLES, { id: 'classic' as const, label: 'Current' }].map((o) => (
            <button key={o.id} type="button" className={shelfStyle === o.id ? 'on' : ''} aria-pressed={shelfStyle === o.id} onClick={() => chooseStyle(o.id)}>{o.label}</button>
          ))}
        </div>
      )}

      {!books.length && (
        <div className="oak-empty">
          <b>The shelf’s empty</b>
          <span>Books you open land here. Start one from the <Link to="/library">Library</Link>.</span>
        </div>
      )}

      <div className={`oak-dim${phase === 'up' ? ' on' : ''}`} onClick={(e) => { e.stopPropagation(); putBack(); }} />
      {pb && phase === 'up' && (
        <div className={`oak-info ${land ? 'side' : 'below'}`} style={land ? { left: target.x + (target.h * 0.66) / 2 + 44, top: '50%' } : { top: target.y + target.h / 2 + 44 }}
          onClick={(e) => e.stopPropagation()}>
          <h1>{pb.title}</h1>
          {authorsOf(pb) && <div className="by">{authorsOf(pb)}{pb.pub_year != null && <span> · {yearLabel(pb.pub_year, pb.pub_year_approx)}</span>}</div>}
          <div className="prog"><span className="bar"><span style={{ width: `${pb.progress}%` }} /></span><span>{pb.progress}%</span></div>
          <div className="acts">
            {pb.epub_key
              ? <button type="button" className="btn primary" onClick={() => nav(`/read/${pb.id}`)}><Icon name="book" size={14} />{pb.progress > 0 ? 'Continue reading' : 'Start reading'}</button>
              : <button type="button" className="btn primary" onClick={() => nav(`/book/${pb.id}`)}>No EPUB yet: open book page</button>}
            <button type="button" className="btn" onClick={putBack}>Put it back</button>
          </div>
          <Link className="more" to={`/book/${pb.id}`}>Book details</Link>
        </div>
      )}

      <div className="oak-corner oak-tl" onClick={(e) => e.stopPropagation()}>
        <NavButtons />
        <button type="button" className="oak-icon" aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(!menu)}><Icon name="toc" size={16} /></button>
        {menu && (
          <nav className="oak-menu">
            <Link to="/library">Library</Link><Link to="/authors">Authors</Link><Link to="/notes">Notes</Link><Link to="/settings">Settings</Link>
          </nav>
        )}
      </div>
      <div className="oak-corner oak-tr" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="oak-icon" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}><Icon name={theme === 'dark' ? 'sun' : 'moon'} size={16} /></button>
      </div>
    </div>
  );
}

/** The spine: leather, raised bands, gilt rules and the title in gilt. Three binding styles, picked per book. */
function Spine({ v, author, scale }: { v: Vol; author: string; scale: number }) {
  const short = author.split(',')[0].trim().split(' ').pop() ?? '';
  const titleSize = Math.max(9, Math.min(15, v.w * 0.3)) * Math.min(1, 0.85 + scale * 0.2);
  return (
    <span className={`vol-face vol-spine bind-${v.style}`} style={{ background: v.leather }}>
      {v.style !== 'label' && <><span className="band" style={{ top: '7%' }} /><span className="band" style={{ top: '16%' }} /><span className="band" style={{ bottom: '16%' }} /><span className="band" style={{ bottom: '7%' }} /></>}
      {v.style === 'label' && <><span className="gilt-rule" style={{ top: '5%' }} /><span className="gilt-rule" style={{ top: 'calc(5% + 4px)' }} /><span className="gilt-rule" style={{ bottom: '5%' }} /><span className="gilt-rule" style={{ bottom: 'calc(5% + 4px)' }} /></>}
      <span className={v.style === 'label' ? 'spine-label' : 'spine-title'} style={{ fontSize: titleSize }}>
        <span className="t">{v.book.title}</span>
      </span>
      {short && <span className="spine-author" style={{ fontSize: Math.max(7, titleSize * 0.62) }}>{short}</span>}
      {v.style === 'panels' && <span className="fleuron" style={{ fontSize: Math.max(8, v.w * 0.32) }}>❦</span>}
      <span className="spine-shade" />
    </span>
  );
}

/** The front: the real cover where there is one; otherwise leather with a gilt frame and title. */
function FrontCover({ v, author, lib }: { v: Vol; author: string; lib?: boolean }) {
  const url = v.book.cover_url?.replace('-M.jpg', '-L.jpg');
  return (
    <span className={`vol-face vol-front${lib ? ' lib' : ''}`} style={{ background: v.leather }}>
      {url ? <img src={url} alt="" loading="lazy" decoding="async" /> : (
        <span className="front-gilt">
          <span className="ft">{v.book.title}</span>
          <span className="fr" />
          {author && <span className="fa">{author}</span>}
        </span>
      )}
      <span className="front-sheen" />
    </span>
  );
}

/** One painted layer of the library. The back and front layers are out of focus. */
function SceneLayer({ scene, layer, tex, light }: { scene: Scene; layer: 0 | 1 | 2; tex: Textures | null; light: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (ref.current) paintLayer(ref.current, scene, layer, tex, light); }, [scene, layer, tex, light]);
  const blur = scene.blur[layer];
  return <canvas ref={ref} className={`lib-layer l${layer}`} style={{ width: scene.W, height: scene.H, filter: blur ? `blur(${blur}px)` : undefined }} aria-hidden />;
}

/**
 * A reading book's spine, painted like the rest of the library but with its real title, clearly legible. Painted off
 * screen and shown as an image: a live canvas inside the 3D book makes Safari draw the page edges in front of it.
 */
function PaintedSpine({ v, author, tex }: { v: Vol; author: string; tex: Textures | null }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    let made: string | null = null;
    const c = document.createElement('canvas');
    const dpr = Math.min(2, window.devicePixelRatio || 1) * 1.25;
    c.width = Math.round(v.w * dpr); c.height = Math.round(v.h * dpr);
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    paintSpine(ctx, tex, { w: v.w, h: v.h, seed: v.book.id, title: v.book.title, author, role: 'reading', leather: v.leather });
    c.toBlob((blob) => { if (!blob) return; made = URL.createObjectURL(blob); if (live) setUrl(made); else URL.revokeObjectURL(made); });
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [v.w, v.h, v.book.id, v.book.title, v.leather, author, tex]);
  return <span className="vol-face vol-spine painted" style={{ background: url ? `#2a1a10 url(${url}) center / 100% 100% no-repeat` : v.leather }} />;
}

/** A lit candle in the foreground, slightly out of focus, flickering. */
function Candle({ x, y, s }: { x: number; y: number; s: number }) {
  return (
    <div className="candle" style={{ left: x, top: y, ['--s' as string]: s } as CSSProperties} aria-hidden>
      <span className="glow" />
      <span className="wax" />
      <span className="wick" />
      <span className="flame" />
    </div>
  );
}
