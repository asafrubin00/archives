import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTheme } from '../components/Shell';
import { Cover, Icon } from '../components/ui';
import { yearLabel } from '../lib/dates';
import { NavButtons } from '../lib/nav';
import { useStore } from '../lib/store';
import type { Book } from '../lib/types';

// Reading Now: the books you're in the middle of, lying on an oak table. Tap one to pick it up.
// Images and CSS transforms only (no WebGL), so it stays smooth on the iPad mini.

/** Small seeded random numbers, so every book lands in the same spot on every visit. */
function seeded(id: string) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return () => { h += 0x6d2b79f5; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** The visible screen size. Reads the visual viewport too, because some iPad browsers (Chrome) are slow to update the
 *  page width after a rotation, which left the table covering only part of the screen. */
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
    screen.orientation?.addEventListener?.('change', rotated);
    return () => {
      window.removeEventListener('resize', read); window.visualViewport?.removeEventListener('resize', read);
      window.removeEventListener('orientationchange', rotated); screen.orientation?.removeEventListener?.('change', rotated);
      cancelAnimationFrame(raf); timers.forEach(clearTimeout);
    };
  }, []);
  return v;
}

interface Spot { x: number; y: number; r: number; w: number; h: number; t: number }

/** Where each book lies: a loose grid with a little seeded jitter and rotation. */
export function layout(books: Book[], W: number, H: number): Spot[] {
  const n = books.length;
  if (!n) return [];
  const land = W > H;
  // Upright: 2 across on a phone, 3 on a tablet once there are more than 4 books (bigger books, less empty table)
  const cols = land ? (n <= 4 ? n : Math.ceil(n / 2)) : n === 1 ? 1 : W >= 600 && n > 4 ? 3 : 2;
  const rows = Math.ceil(n / cols);
  const left = W * 0.06, top = H * 0.1, areaW = W * 0.88, areaH = H * 0.82;
  const cw = areaW / cols, ch = areaH / rows;
  const bh = Math.min(ch * 0.74, cw * 0.72 * 1.5, 360);
  const bw = bh / 1.5;
  return books.map((b, i) => {
    const rnd = seeded(b.id);
    const row = Math.floor(i / cols);
    const inRow = row === rows - 1 ? n - row * cols : cols; // centre a short last row
    const col = i % cols + (cols - inRow) / 2;
    const pages = b.pages ?? 320;
    return {
      x: left + cw * (col + 0.5) + (rnd() - 0.5) * cw * 0.22,
      y: top + ch * (row + 0.5) + (rnd() - 0.5) * ch * 0.16,
      r: (rnd() - 0.5) * 16,
      w: bw, h: bh,
      t: Math.max(5, Math.min(15, Math.round(pages / 45))) * (bh / 240),
    };
  });
}

export function OakTable() {
  const { data, ix } = useStore();
  const nav = useNavigate();
  const [theme, toggleTheme] = useTheme();
  const { w: W, h: H } = useViewport();
  const [picked, setPicked] = useState<string | null>(null);
  const [lifted, setLifted] = useState<string | null>(null); // stays on top until it has landed back
  const [menu, setMenu] = useState(false);

  // The 8 most recently opened (5 on a phone held upright); topped up with anything marked Reading
  const max = W < 520 && H > W ? 5 : 8;
  const books = useMemo(() => {
    const opened = (b: Book) => ix.readingState.get(b.id)?.updated_at ?? b.last_opened_at ?? '';
    const seen = data.bk_books.filter((b) => opened(b)).sort((a, b) => opened(b).localeCompare(opened(a)));
    const reading = data.bk_books.filter((b) => b.status === 'reading' && !opened(b)).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    return [...seen, ...reading].slice(0, max);
  }, [data.bk_books, ix, max]);
  const spots = useMemo(() => layout(books, W, H), [books, W, H]);

  const putBack = useCallback(() => setPicked(null), []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { setPicked(null); setMenu(false); } };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  const land = W > H;
  // Where a picked-up book goes: left of centre in landscape (details on the right), upper centre in portrait
  const target = land ? { x: W * 0.36, y: H * 0.5, h: Math.min(H * 0.64, 520) } : { x: W * 0.5, y: H * 0.34, h: Math.min(H * 0.4, 460) };
  const pb = picked ? books.find((b) => b.id === picked) : undefined;
  const pbAuthors = pb ? (ix.authorsByBook.get(pb.id) ?? []).map((a) => a.name).join(', ') : '';

  return (
    <div className={`oak ${theme}`} style={{ width: W, height: H }} onClick={() => setMenu(false)}>
      <div className="oak-wood" />
      <div className="oak-light" />

      {books.map((b, i) => {
        const s = spots[i];
        const up = picked === b.id;
        const scale = up ? target.h / s.h : 1;
        const x = up ? target.x : s.x, y = up ? target.y : s.y;
        return (
          <button key={b.id} type="button" className={`oak-book${up ? ' up' : ''}`} aria-label={`${b.title}${up ? '' : ', pick up'}`}
            style={{ width: s.w, height: s.h, zIndex: up || lifted === b.id ? 30 : 2 + i, ['--t' as string]: `${s.t}px`,
              transform: `translate3d(${x - s.w / 2}px, ${y - s.h / 2}px, 0) rotate(${up ? 0 : s.r}deg) scale(${scale})` }}
            onClick={(e) => { e.stopPropagation(); if (picked && picked !== b.id) return putBack(); if (up) return; setPicked(b.id); setLifted(b.id); }}
            onTransitionEnd={(e) => { if (e.propertyName === 'transform' && !up && lifted === b.id) setLifted(null); }}>
            <span className="oak-shadow" />
            <span className="oak-pages" />
            <span className="oak-face"><Cover book={b} w="100%" h="100%" large fontSize={Math.round(s.h / 14)} author={(ix.authorsByBook.get(b.id) ?? []).map((a) => a.name).join(', ')} /></span>
            <span className="oak-sheen" />
          </button>
        );
      })}

      {!books.length && (
        <div className="oak-empty">
          <b>The table’s empty</b>
          <span>Books you open land here. Start one from the <Link to="/library">Library</Link>.</span>
        </div>
      )}

      <div className={`oak-dim${picked ? ' on' : ''}`} onClick={putBack} />
      {pb && (
        <div className={`oak-info ${land ? 'side' : 'below'}`} style={land ? { left: target.x + (target.h / 1.5) / 2 + 36, top: '50%' } : { top: target.y + target.h / 2 + 44 }}>
          <h1>{pb.title}</h1>
          {pbAuthors && <div className="by">{pbAuthors}{pb.pub_year != null && <span> · {yearLabel(pb.pub_year, pb.pub_year_approx)}</span>}</div>}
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
      <div className="oak-corner oak-tr">
        <button type="button" className="oak-icon" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}><Icon name={theme === 'dark' ? 'sun' : 'moon'} size={16} /></button>
      </div>
    </div>
  );
}
