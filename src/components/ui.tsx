import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { Book } from '../lib/types';
import { coverColours } from '../lib/util';

const P: Record<string, string> = {
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-3.5-3.5',
  sun: 'M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
  plus: 'M12 5v14M5 12h14',
  x: 'M6 6l12 12M18 6L6 18',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  sidebar: 'M4 5h16v14H4zM9 5v14',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  book: 'M4 5.5C6.5 4 9.5 4 12 6c2.5-2 5.5-2 8-.5V19c-2.5-1.5-5.5-1.5-8 .5-2.5-2-5.5-2-8-.5zM12 6v13.5',
  library: 'M4 4v16M9 4v16M14 5l5 15',
  people: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M17 11a3 3 0 1 0 0-6M22 21a6 6 0 0 0-5-6',
  note: 'M5 4h10l4 4v12H5zM9 12h6M9 16h4',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  check: 'M5 12l5 5 9-10',
  filter: 'M4 5h16l-6 8v6l-4-2v-4z',
  columns: 'M4 4h16v16H4zM10 4v16M16 4v16',
  undo: 'M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  tag: 'M3 12V4h8l10 10-8 8zM7.5 7.5h.01',
  chevL: 'M15 5l-7 7 7 7',
  pin: 'M12 21s-6.5-5.8-6.5-11a6.5 6.5 0 1 1 13 0c0 5.2-6.5 11-6.5 11zM12 10.2h.01',
  copy: 'M9 9h11v11H9zM5 15V4h11',
  toc: 'M4 6h16M4 12h10M4 18h13',
  bookmark: 'M6 3h12v18l-6-4-6 4z',
  type: 'M4 7V5h16v2M12 5v14M9 19h6',
  upload: 'M12 16V4M7 9l5-5 5 5M4 20h16',
};

export function Icon({ name, size = 15, stroke = 2 }: { name: keyof typeof P | string; size?: number; stroke?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
      <path d={P[name] ?? ''} />
    </svg>
  );
}

export function Stars({ value, onChange, size = 13 }: { value: number | null; onChange?: (v: number | null) => void; size?: number }) {
  return (
    <span className="stars" role="group" aria-label="Rating">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" className={value !== null && n <= value ? 'on' : ''} style={{ fontSize: size }}
          aria-label={`${n} star${n > 1 ? 's' : ''}${value === n ? ' (click to clear)' : ''}`} aria-pressed={value === n}
          disabled={!onChange} onClick={(e) => { e.stopPropagation(); onChange?.(value === n ? null : n); }}>★</button>
      ))}
    </span>
  );
}

/** A book's cover: its image when it has one, otherwise a typographic cover whose title always fits. */
export function Cover({ book, w, h, fontSize, large, author }: { book: Pick<Book, 'id' | 'title' | 'cover_url'>; w: number | string; h?: number | string; fontSize?: number; large?: boolean; author?: string }) {
  const [bg, fg] = coverColours(book.title);
  const [failed, setFailed] = useState(false);
  const small = typeof w === 'number' && w < 40;
  const fs = fontSize ?? (book.title.length > 40 ? 10 : book.title.length > 22 ? 12 : 14);
  const lw = Math.max(5, ...book.title.split(/\s+/).map((w) => w.length));
  return (
    <span className="cover" style={{ width: w, height: h, background: bg, color: fg, padding: small ? 0 : undefined }} aria-hidden="true">
      {book.cover_url && !failed
        ? <img src={small ? book.cover_url.replace('-M.jpg', '-S.jpg') : large ? book.cover_url.replace('-M.jpg', '-L.jpg') : book.cover_url} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
        : large ? (
          // A proper typeset cover for books with no cover image: title centred, a rule, the author
          <span className="ct-large" style={{ '--lw': lw, '--len': Math.min(60, book.title.length) } as React.CSSProperties}>
            <span className="ct-t">{book.title}</span>
            <span className="ct-rule" />
            {author && <span className="ct-a">{author}</span>}
          </span>
        )
        : !small && <span className="ct" style={{ '--fs': `${fs}px`, '--lw': lw } as React.CSSProperties}>{book.title}</span>}
    </span>
  );
}

/** Closes a popover when you click outside it or press Esc. */
export function useDismiss(ref: RefObject<HTMLElement>, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    const t = setTimeout(() => document.addEventListener('mousedown', onDown));
    document.addEventListener('keydown', onKey);
    return () => { clearTimeout(t); document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [ref, open, close]);
}

export function Popover({ open, onClose, children, style }: { open: boolean; onClose: () => void; children: ReactNode; style?: React.CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, open, onClose);
  if (!open) return null;
  return <div ref={ref} className="pop" style={style} role="dialog">{children}</div>;
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} style={wide ? { width: 'min(920px, 100%)' } : undefined}>
        <div className="row"><h2>{title}</h2><span className="spacer" /><button type="button" className="icon-btn ghost" aria-label="Close" onClick={onClose}><Icon name="x" /></button></div>
        {children}
      </div>
    </div>
  );
}

export function useMedia(q: string) {
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setM(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [q]);
  return m;
}

export const TAG_COLOURS = ['#D4A24C', '#6FA36B', '#6E9BD1', '#C2584A', '#A77BCA', '#4FA3A0', '#D47FA6', '#8A857C'];
