import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTheme } from '../components/Shell';
import { Icon } from '../components/ui';
import { yearLabel } from '../lib/dates';
import { NavButtons } from '../lib/nav';
import { useStore } from '../lib/store';
import type { Book } from '../lib/types';
import { buildScene, type Scene, type Vol } from '../lib/library';
import { paintLayer } from '../lib/libraryPaint';
import { paintSpine, textures, type Textures } from '../lib/spines';

// Reading Now: an old library bookcase. Your books stand on the lit middle shelf; the shelves above and below are full
// of decorative old books, soft and dim. Hover (or tap) to light a book; click (or tap again) to take it down: it slides
// out, turns to show its cover and comes to the middle. The library is painted once onto canvases; your books are small
// 3D boxes in CSS so they can move.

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
  const [tex, setTex] = useState<Textures | null>(null);
  useEffect(() => { let on = true; textures().then((t) => { if (on) setTex(t); }).catch(() => undefined); return () => { on = false; }; }, []);
  const scene = useMemo(() => buildScene(books, W, H), [books, W, H]);
  const { vols, shelfY, scale } = scene;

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
      <SceneLayer scene={scene} layer={0} tex={tex} light={theme === 'light'} />
      <SceneLayer scene={scene} layer={1} tex={tex} light={theme === 'light'} />

      {/* Soft shadows the books throw on the wall behind them (the light is to the left) */}
      {vols.map((row, r) => row.map((v) => (picked === v.book.id && phase === 'up') ? null : (
        <div key={`s${v.book.id}`} className="vol-wallshadow" style={{ left: v.x + 12 * scale, top: shelfY[r] - v.h * 0.98, width: v.w * 1.1, height: v.h }} />
      )))}
      <div className={`shelf-stage lib${picked && phase === 'up' ? ' picking' : ''}`}>
        {vols.map((row, r) => row.map((v) => {
          const b = v.book;
          const isPicked = picked === b.id;
          const ph = isPicked ? phase : null;
          const baseX = v.x, baseY = shelfY[r] - v.h;
          let tf: string;
          if (ph === 'up') {
            const s = target.h / v.h;
            // Turned to face you, the cover sits to the right of the spine's axis: shift left by half its width
            tf = `translate3d(${target.x - v.w / 2 - (v.d * s) / 2}px, ${target.y - v.h / 2}px, 200px) rotateY(-90deg) rotateX(3deg) scale3d(${s}, ${s}, ${s})`; // scale3d: plain scale() leaves depth alone, and once turned the cover IS the depth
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
              <PaintedSpine v={v} author={authorsOf(b)} tex={tex} />
              <FrontCover v={v} author={authorsOf(b)} />
              <span className="vol-face vol-back lib" style={{ background: v.leather }} />
              <span className="vol-face vol-top" />
              <span className="vol-face vol-fore" />
            </div>
          );
        }))}
      </div>

      <SceneLayer scene={scene} layer={2} tex={tex} light={theme === 'light'} />
      <div className={`lib-light ${theme}`} style={{ ['--lx' as string]: `${scene.light.x}px`, ['--ly' as string]: `${scene.light.y}px`, ['--lr' as string]: `${scene.light.r}px` } as CSSProperties} />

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

/** The front: the real cover where there is one; otherwise leather with a gilt frame and title. */
function FrontCover({ v, author }: { v: Vol; author: string }) {
  const url = v.book.cover_url?.replace('-M.jpg', '-L.jpg');
  return (
    <span className="vol-face vol-front lib" style={{ background: v.leather }}>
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
