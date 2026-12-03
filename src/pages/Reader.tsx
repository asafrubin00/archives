import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { applyBookPatch } from '../lib/books';
import { forgetOnDevice, getEpub } from '../lib/files';
import { useStore, type Change } from '../lib/store';
import type { Annotation, Book, ReadingState } from '../lib/types';
import { now, today, uid } from '../lib/util';
import { Icon } from '../components/ui';
import { compare, collapse } from '../vendor/foliate/epubcfi.js';
import { Overlayer } from '../vendor/foliate/overlayer.js';
import { byPosition, colourHex, COLOURS, QUOTE_HEX, type Colour } from '../lib/notes';

/* eslint-disable @typescript-eslint/no-explicit-any */
type FView = HTMLElement & Record<string, any>;
interface TocItem { label: string; href: string; subitems?: TocItem[] }
interface Loc { cfi: string; fraction: number; chapter: string; page: number; total: number; pageLabel: string; tocHref: string | null; snippet: string }

// ---------- Look (Aa): kept per device, with an option to use everywhere ----------
export interface ReaderStyle {
  theme: 'night' | 'black' | 'paper' | 'sepia'; font: 'publisher' | 'serif' | 'book' | 'sans'; size: number; spacing: number;
  margin: 's' | 'm' | 'l'; justify: boolean; hyphenate: boolean; flow: 'paginated' | 'scrolled'; turn: 'slide' | 'none';
}
const DEFAULT_STYLE: ReaderStyle = { theme: 'night', font: 'publisher', size: 100, spacing: 1.5, margin: 'm', justify: true, hyphenate: true, flow: 'paginated', turn: 'slide' };
export const THEMES: Record<ReaderStyle['theme'], { label: string; bg: string; fg: string; link: string; faint: string }> = {
  night: { label: 'Night', bg: '#161513', fg: '#d9d4ca', link: '#d4a24c', faint: '#7d786e' },
  black: { label: 'Black', bg: '#000000', fg: '#c9c6c0', link: '#d4a24c', faint: '#6c6964' },
  paper: { label: 'Paper', bg: '#fbfaf6', fg: '#1f1e1c', link: '#8a5a12', faint: '#8d8a83' },
  sepia: { label: 'Sepia', bg: '#f3e9d4', fg: '#4b3a26', link: '#8a5a12', faint: '#9a8668' },
};
const FONTS: Record<ReaderStyle['font'], { label: string; css: string | null }> = {
  publisher: { label: 'Original', css: null },
  serif: { label: 'Serif', css: 'Georgia, "Times New Roman", serif' },
  book: { label: 'Book', css: '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif' },
  sans: { label: 'Sans', css: 'Inter, -apple-system, "Segoe UI", system-ui, sans-serif' },
};
const MARGINS = { s: { gap: '4%', block: 28 }, m: { gap: '7%', block: 44 }, l: { gap: '11%', block: 60 } };
const LOCAL_KEY = 'archives.reader';

function bookCSS(s: ReaderStyle) {
  const t = THEMES[s.theme];
  const f = FONTS[s.font].css;
  return `
    @namespace epub "http://www.idpf.org/2007/ops";
    html { color-scheme: ${s.theme === 'paper' || s.theme === 'sepia' ? 'light' : 'dark'}; font-size: ${s.size}% !important; }
    html, body { background: ${t.bg} !important; color: ${t.fg} !important; }
    body * { color: inherit; background-color: transparent; }
    a:link, a:visited { color: ${t.link} !important; }
    ${f ? `body, body *:not(code):not(pre):not(kbd):not(samp) { font-family: ${f} !important; }` : ''}
    p, li, blockquote, dd {
      line-height: ${s.spacing} !important;
      text-align: ${s.justify ? 'justify' : 'start'};
      -webkit-hyphens: ${s.hyphenate ? 'auto' : 'manual'}; hyphens: ${s.hyphenate ? 'auto' : 'manual'};
      -webkit-hyphenate-limit-before: 3; -webkit-hyphenate-limit-after: 2; -webkit-hyphenate-limit-lines: 2;
      hanging-punctuation: allow-end last; widows: 2;
    }
    [align="left"] { text-align: left; } [align="right"] { text-align: right; } [align="center"] { text-align: center; }
    pre { white-space: pre-wrap !important; }
    img, svg { max-width: 100%; }
    aside[epub|type~="endnote"], aside[epub|type~="footnote"], aside[epub|type~="note"], aside[epub|type~="rearnote"] { display: none; }
  `;
}

function useReaderStyle(): [ReaderStyle, (p: Partial<ReaderStyle>) => void, () => void, boolean] {
  const { setting, saveSetting } = useStore();
  const everywhere = setting<Partial<ReaderStyle> | null>('reader.style', null);
  const [local, setLocal] = useState<Partial<ReaderStyle> | null>(() => { try { return JSON.parse(localStorage.getItem(LOCAL_KEY) ?? 'null'); } catch { return null; } });
  const style = { ...DEFAULT_STYLE, ...everywhere, ...local };
  const update = (p: Partial<ReaderStyle>) => {
    const next = { ...style, ...p };
    setLocal(next);
    try { localStorage.setItem(LOCAL_KEY, JSON.stringify(next)); } catch { /* private mode */ }
  };
  const shareAll = () => saveSetting('reader.style', style);
  const shared = JSON.stringify({ ...DEFAULT_STYLE, ...everywhere }) === JSON.stringify(style);
  return [style, update, shareAll, shared];
}

const device = () => (/iPad|Macintosh.*Mobile/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent)) ? 'iPad'
  : /iPhone/.test(navigator.userAgent) ? 'iPhone' : /Mac/.test(navigator.userAgent) ? 'Mac' : 'Other');

/** True when a point CFI sits inside the visible range CFI. */
function inRange(point: string, range: string) {
  try { return compare(point, collapse(range)) >= 0 && compare(point, collapse(range, true)) <= 0; } catch { return false; }
}

export function Reader() {
  const { id } = useParams();
  const nav = useNavigate();
  const { ix, commit } = useStore();
  const book = ix.books.get(id ?? '');
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<FView | null>(null);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [msg, setMsg] = useState('Opening…');
  const [loc, setLoc] = useState<Loc | null>(null);
  const [toc, setToc] = useState<TocItem[]>([]);
  const [chrome, setChrome] = useState(true);
  const [drawer, setDrawer] = useState<null | Tab>(null);
  const [params] = useSearchParams();
  const at = params.get('at');
  // Selection bar (new highlight), bar for a tapped highlight, note editor, pin label prompt
  const [sel, setSel] = useState<Sel | null>(null);
  const [active, setActive] = useState<{ a: Annotation; x: number; top: number; bottom: number } | null>(null);
  const [noteEdit, setNoteEdit] = useState<{ a?: Annotation; draft?: Partial<Annotation>; value: string } | null>(null);
  const [pinAsk, setPinAsk] = useState<string | null>(null);
  const popRef = useRef({ sel: false, active: false, annoTapAt: 0 });
  popRef.current.sel = !!sel; popRef.current.active = !!active;
  const [aa, setAa] = useState(false);
  const [style, setStyle, shareStyle, styleShared] = useReaderStyle();

  // ---- Reading position vs jumping ----
  // `reading` is where you really are. Jumps (contents, bookmarks, search, links, the slider) don't move it until you
  // read more than 2 pages from where you landed and say so.
  const saved = book ? ix.readingState.get(book.id) : undefined;
  const reading = useRef<{ cfi: string; page: number; pageLabel: string } | null>(saved?.cfi ? { cfi: saved.cfi, page: 0, pageLabel: saved.page_label ?? '' } : null);
  const jump = useRef<{ turns: number; lastCfi: string; asked: boolean } | null>(null);
  const settleUntil = useRef(0);
  const [jumped, setJumped] = useState(false);
  const [askContinue, setAskContinue] = useState(false);
  const lastLoc = useRef<Loc | null>(null);
  const bookRef = useRef<Book | undefined>(book);
  bookRef.current = book;
  const stateRef = useRef<ReadingState | undefined>(saved);
  stateRef.current = saved;
  const saveTimer = useRef<number>();

  const save = useCallback(() => {
    window.clearTimeout(saveTimer.current);
    const b = bookRef.current, l = lastLoc.current, r = reading.current;
    if (!b || !l || !r) return;
    const before = stateRef.current ?? null;
    const t = now();
    const row: ReadingState = { id: b.id, book_id: b.id, cfi: r.cfi, percent: Math.round(l.fraction * 1000) / 10, chapter_label: l.chapter || null, page_label: r.pageLabel || null, device: device(), updated_at: t };
    const changes: Change[] = [{ table: 'bk_reading_state', before, after: row }];
    // Progress only moves an Unread or Reading book: re-opening a Finished, DNF or On Hold book leaves its status alone
    const pct = Math.min(100, Math.round(l.fraction * 100));
    if ((b.status === 'unread' || b.status === 'reading') && pct !== b.progress && pct > 0) {
      const next = applyBookPatch(b, { progress: pct, last_opened_at: t, date_started: b.date_started ?? today(), updated_at: t });
      changes.push({ table: 'bk_books', before: b, after: next });
    }
    void commit('Reading position', changes, { quiet: true, noUndo: true });
  }, [commit]);
  const scheduleSave = useCallback(() => { window.clearTimeout(saveTimer.current); saveTimer.current = window.setTimeout(save, 2000); }, [save]);

  useEffect(() => {
    const flush = () => { if (document.visibilityState === 'hidden') save(); };
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('pagehide', save);
    return () => { document.removeEventListener('visibilitychange', flush); window.removeEventListener('pagehide', save); save(); };
  }, [save]);

  /** Goes somewhere as a jump: the reading position stays put and "Back to p. N" appears. */
  const jumpTo = useCallback(async (target: string | number, fraction = false) => {
    const v = viewRef.current;
    if (!v) return;
    if (!jump.current) jump.current = { turns: 0, lastCfi: '', asked: false };
    jump.current.turns = 0; jump.current.asked = false;
    setJumped(true); setAskContinue(false);
    settleUntil.current = Date.now() + 700;
    if (fraction) await v.goToFraction(target); else await v.goTo(target);
    setDrawer(null);
  }, []);

  const backToReading = useCallback(async () => {
    const v = viewRef.current;
    jump.current = null; setJumped(false); setAskContinue(false);
    settleUntil.current = Date.now() + 700;
    if (v && reading.current) await v.goTo(reading.current.cfi);
  }, []);

  const continueHere = useCallback(() => {
    const l = lastLoc.current;
    if (l) reading.current = { cfi: l.cfi, page: l.page, pageLabel: l.pageLabel };
    jump.current = null; setJumped(false); setAskContinue(false);
    save();
  }, [save]);

  const onRelocate = useCallback((d: any) => {
    const total = d.location?.total ?? 0;
    const page = (d.location?.current ?? 0) + 1;
    const l: Loc = {
      cfi: d.cfi, fraction: d.fraction ?? 0, chapter: d.tocItem?.label?.trim() ?? '', page, total,
      pageLabel: d.pageItem?.label ?? String(page), tocHref: d.tocItem?.href ?? null,
      snippet: (d.range?.toString?.() ?? '').replace(/\s+/g, ' ').trim().slice(0, 140),
    };
    lastLoc.current = l;
    setLoc(l);
    const j = jump.current;
    if (j) {
      if (Date.now() < settleUntil.current) { j.lastCfi = l.cfi; return; }
      if (l.cfi !== j.lastCfi) { j.turns++; j.lastCfi = l.cfi; }
      if (j.turns > 2 && !j.asked) { j.asked = true; setAskContinue(true); }
      return;
    }
    if (Date.now() < settleUntil.current && reading.current) return;
    reading.current = { cfi: l.cfi, page: l.page, pageLabel: l.pageLabel };
    scheduleSave();
  }, [scheduleSave]);

  // ---- Open the book ----
  const bookId = book?.id;
  useEffect(() => {
    const b = bookRef.current;
    if (!b || !hostRef.current) return;
    let cancelled = false;
    let view: FView | null = null;
    (async () => {
      try {
        const blob = await getEpub(b, (f) => setMsg(`Downloading… ${Math.round(f * 100)}%`));
        if (cancelled) return;
        setMsg('Opening…');
        await import('../vendor/foliate/view.js');
        view = document.createElement('foliate-view') as FView;
        viewRef.current = view;
        hostRef.current!.append(view);
        await view.open(blob);
        if (cancelled) return;
        view.addEventListener('relocate', (e: Event) => onRelocate((e as CustomEvent).detail));
        view.addEventListener('load', (e: Event) => wireDoc((e as CustomEvent).detail.doc, (e as CustomEvent).detail.index));
        view.addEventListener('create-overlay', () => { for (const a of drawnRef.current.values()) void view!.addAnnotation({ value: a.cfi_range }); });
        view.addEventListener('draw-annotation', (e: Event) => {
          const { draw, annotation } = (e as CustomEvent).detail;
          const a = [...drawnRef.current.values()].find((x) => x.cfi_range === annotation.value);
          if (!a) return;
          if (a.kind === 'quote') draw(Overlayer.underline, { color: QUOTE_HEX, width: 2 });
          else draw(Overlayer.highlight, { color: colourHex(a.color) });
        });
        view.addEventListener('show-annotation', (e: Event) => {
          const { value, range } = (e as CustomEvent).detail;
          const a = [...drawnRef.current.values()].find((x) => x.cfi_range === value);
          if (!a) return;
          popRef.current.annoTapAt = Date.now();
          const box = rangeBox(range);
          setSel(null);
          setActive({ a, ...box });
        });
        view.addEventListener('link', (e: Event) => { e.preventDefault(); void jumpTo((e as CustomEvent).detail.href); });
        view.addEventListener('external-link', (e: Event) => { e.preventDefault(); window.open((e as CustomEvent).detail.a.href, '_blank', 'noopener'); });
        setToc(view.book.toc ?? []);
        applyStyle(view, styleRef.current);
        settleUntil.current = Date.now() + 700;
        await view.init({ lastLocation: stateRef.current?.cfi ?? null, showTextStart: true });
        setPhase('ready');
        if (atRef.current) void jumpTo(atRef.current);
        window.setTimeout(() => setChrome(false), 1600);
      } catch (e) {
        if (!cancelled) { setPhase('error'); setMsg((e as Error).message); }
      }
    })();
    return () => { cancelled = true; view?.close?.(); view?.remove(); viewRef.current = null; };
  }, [bookId]); // eslint-disable-line react-hooks/exhaustive-deps

  const atRef = useRef(at);
  const styleRef = useRef(style);
  styleRef.current = style;
  useEffect(() => { if (viewRef.current?.renderer) applyStyle(viewRef.current, style); }, [style]);

  // Taps: left third back a page, right third forward, middle shows or hides the bars
  const chromeRef = useRef(chrome);
  chromeRef.current = chrome;
  const tap = useCallback((x: number) => {
    const host = hostRef.current, v = viewRef.current;
    if (!host || !v) return;
    const r = host.getBoundingClientRect();
    const f = (x - r.left) / r.width;
    if (styleRef.current.flow === 'paginated' && f < 0.28) { void v.goLeft(); setChrome(false); }
    else if (styleRef.current.flow === 'paginated' && f > 0.72) { void v.goRight(); setChrome(false); }
    else setChrome(!chromeRef.current);
  }, []);
  const tapRef = useRef(tap);
  tapRef.current = tap;
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => undefined);

  function wireDoc(doc: Document, index: number) {
    doc.addEventListener('click', (e) => {
      if ((e.target as Element).closest?.('a[href]')) return;
      if (doc.getSelection()?.toString()) return;
      const frame = doc.defaultView?.frameElement as HTMLElement | null;
      const left = frame?.getBoundingClientRect().left ?? 0;
      const x = left + e.clientX;
      // Let a tap on a highlight open its bar instead of turning the page; any tap closes an open bar
      window.setTimeout(() => {
        const p = popRef.current;
        if (Date.now() - p.annoTapAt < 120) return;
        if (p.sel || p.active) { setSel(null); setActive(null); return; }
        tapRef.current(x);
      }, 0);
    });
    let t = 0;
    doc.addEventListener('selectionchange', () => {
      window.clearTimeout(t);
      t = window.setTimeout(() => {
        const s = doc.getSelection();
        const text = s?.toString().replace(/\s+/g, ' ').trim() ?? '';
        if (!s || s.isCollapsed || !text || !s.rangeCount) { setSel(null); return; }
        const range = s.getRangeAt(0);
        let cfi = '';
        try { cfi = viewRef.current?.getCFI(index, range) ?? ''; } catch { return; }
        if (!cfi) return;
        setActive(null);
        setSel({ cfi, text, doc, ...rangeBox(range) });
      }, 280);
    });
    doc.addEventListener('keydown', (e) => keyRef.current(e));
  }

  keyRef.current = (e: KeyboardEvent) => {
    const v = viewRef.current;
    if (!v || (e.target as HTMLElement)?.closest?.('input, textarea')) return;
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); void v.goLeft(); }
    else if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); void v.goRight(); }
    else if (e.key === 'Escape') { if (drawer || aa) { setDrawer(null); setAa(false); } else setChrome((c) => !c); }
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  // ---- Highlights, quotes, notes, pins ----
  const annos = useMemo(() => ix.annotationsByBook.get(book?.id ?? '') ?? [], [ix, book?.id]);
  const marks = useMemo(() => annos.filter((a) => (a.kind === 'highlight' || a.kind === 'quote' || a.kind === 'note') && a.cfi_range).sort(byPosition(compare)), [annos]);
  const pins = useMemo(() => annos.filter((a) => a.kind === 'pin').sort(byPosition(compare)), [annos]);
  const drawnRef = useRef(new Map<string, Annotation>());
  // Keep what's drawn on the page in step with the saved highlights (added, recoloured, deleted, undone)
  useEffect(() => {
    const v = viewRef.current;
    const next = new Map(marks.filter((a) => a.text).map((a) => [a.id, a]));
    const prev = drawnRef.current;
    drawnRef.current = next;
    if (!v || phase !== 'ready') return;
    for (const [id, a] of prev) if (!next.has(id) || next.get(id)!.cfi_range !== a.cfi_range) void v.deleteAnnotation({ value: a.cfi_range });
    for (const [id, a] of next) { const o = prev.get(id); if (!o || o.color !== a.color || o.kind !== a.kind || o.cfi_range !== a.cfi_range) void v.addAnnotation({ value: a.cfi_range }); }
  }, [marks, phase]);

  const place = () => ({ chapter_label: lastLoc.current?.chapter || null, page_label: lastLoc.current?.pageLabel ?? null });
  const create = (p: Partial<Annotation>, label: string, quiet = true) => {
    if (!book) return;
    const t = now();
    const row: Annotation = { id: uid(), book_id: book.id, kind: 'highlight', cfi_range: null, text: null, note: null, color: null, pin_label: null, ...place(), ...p, created_at: t, updated_at: t } as Annotation;
    void commit(label, [{ table: 'bk_annotations', before: null, after: row }], { quiet });
  };
  const patch = (a: Annotation, p: Partial<Annotation>, label: string) =>
    void commit(label, [{ table: 'bk_annotations', before: a, after: { ...a, ...p, updated_at: now() } }], { quiet: true });
  const remove = (a: Annotation, label: string) => void commit(label, [{ table: 'bk_annotations', before: a, after: null }]);
  const clearSel = () => { sel?.doc.getSelection()?.removeAllRanges(); setSel(null); };
  const fromSel = (kind: 'highlight' | 'quote', color: Colour | null) => {
    if (!sel) return;
    create({ kind, cfi_range: sel.cfi, text: sel.text, color: kind === 'quote' ? null : color }, kind === 'quote' ? 'Quote saved' : 'Highlighted');
    clearSel();
  };
  const saveNote = () => {
    if (!noteEdit) return;
    const value = noteEdit.value.trim() || null;
    if (noteEdit.a) patch(noteEdit.a, { note: value }, 'Note saved');
    else if (noteEdit.draft && (value || noteEdit.draft.text)) create({ ...noteEdit.draft, note: value }, 'Note saved');
    setNoteEdit(null);
  };
  const herePin = loc ? pins.find((m) => m.cfi_range && inRange(m.cfi_range, loc.cfi)) : undefined;
  const savePin = () => {
    if (!loc || pinAsk == null) return;
    create({ kind: 'pin', cfi_range: collapse(loc.cfi), text: loc.snippet || null, pin_label: pinAsk.trim() || loc.chapter || `Page ${loc.pageLabel}` }, 'Page pinned', false);
    setPinAsk(null);
  };

  // ---- Bookmarks ----
  const bookmarks = useMemo(() => (ix.annotationsByBook.get(book?.id ?? '') ?? []).filter((a) => a.kind === 'bookmark')
    .sort((a, b) => { try { return compare(a.cfi_range!, b.cfi_range!); } catch { return 0; } }), [ix, book?.id]);
  const hereMark = loc ? bookmarks.find((m) => m.cfi_range && inRange(m.cfi_range, loc.cfi)) : undefined;
  const toggleBookmark = () => {
    if (!loc || !book) return;
    if (hereMark) { void commit('Bookmark removed', [{ table: 'bk_annotations', before: hereMark, after: null }]); return; }
    const t = now();
    const row: Annotation = { id: uid(), book_id: book.id, kind: 'bookmark', cfi_range: collapse(loc.cfi), text: loc.snippet || null, note: null, color: null,
      chapter_label: loc.chapter || null, page_label: loc.pageLabel, pin_label: null, created_at: t, updated_at: t };
    void commit('Bookmarked', [{ table: 'bk_annotations', before: null, after: row }]);
  };

  if (!book) return <div className="reader-msg">That book isn’t in your library.</div>;
  const theme = THEMES[style.theme];
  const pct = loc ? Math.round(loc.fraction * 100) : 0;
  const back = () => (window.history.length > 1 ? nav(-1) : nav(`/book/${book.id}`));

  return (
    <div className="reader" data-chrome={chrome ? 'on' : 'off'} style={{ background: theme.bg, color: theme.fg, ['--r-faint' as string]: theme.faint, ['--r-fg' as string]: theme.fg, ['--r-bg' as string]: theme.bg }}>
      <header className="reader-top">
        <button type="button" className="rbtn" onClick={back} aria-label="Back"><Icon name="chevL" size={18} /></button>
        <button type="button" className="rbtn" onClick={() => setDrawer(drawer === 'contents' ? null : 'contents')} aria-label="Contents"><Icon name="toc" size={17} /></button>
        <div className="reader-title"><b>{book.title}</b>{loc?.chapter && <span> · {loc.chapter}</span>}</div>
        <button type="button" className="rbtn" onClick={() => setDrawer(drawer === 'search' ? null : 'search')} aria-label="Search in book"><Icon name="search" size={16} /></button>
        <button type="button" className={`rbtn${hereMark ? ' on' : ''}`} onClick={toggleBookmark} aria-label={hereMark ? 'Remove bookmark' : 'Bookmark this page'} aria-pressed={!!hereMark}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill={hereMark ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M6 3h12v18l-6-4-6 4z" /></svg>
        </button>
        <button type="button" className={`rbtn${herePin ? ' on' : ''}`} aria-label={herePin ? `Pinned: ${herePin.pin_label}` : 'Pin this page'} aria-pressed={!!herePin}
          onClick={() => (herePin ? setDrawer('pins') : setPinAsk(loc?.chapter ?? ''))}><Icon name="pin" size={16} /></button>
        <button type="button" className={`rbtn${aa ? ' on' : ''}`} onClick={() => setAa(!aa)} aria-label="Text and layout"><span style={{ fontFamily: 'var(--serif)', fontWeight: 700, fontSize: 15 }}>Aa</span></button>
      </header>

      <div className="reader-stage" ref={hostRef} />
      {phase !== 'ready' && <div className="reader-msg">{msg}{phase === 'error' && (
        <div className="row" style={{ marginTop: 10, gap: 8 }}>
          <button type="button" className="btn primary" onClick={() => { void forgetOnDevice(book.id).then(() => window.location.reload()); }}>Download again</button>
          <button type="button" className="btn" onClick={back}>Go back</button>
        </div>
      )}</div>}

      {hereMark && !chrome && <div className="reader-ribbon" aria-hidden />}

      <footer className="reader-foot">
        {loc && style.flow === 'paginated' && (
          <input type="range" min={0} max={1} step={0.001} value={loc.fraction} aria-label="Move through the book"
            onChange={(e) => { const v = viewRef.current; if (v) void jumpTo(Number(e.target.value), true); }} />
        )}
        <div className="reader-foot-row">
          <span className="clip">{loc?.chapter}</span>
          <span className="spacer" />
          {loc && <span>p. {loc.pageLabel}{loc.total ? ` of ${loc.total}` : ''} · {pct}%</span>}
        </div>
      </footer>

      {(jumped || askContinue) && reading.current && (
        <div className="reader-pill">
          {askContinue ? (
            <>
              <span>Continue reading from here?</span>
              <button type="button" className="btn primary" onClick={continueHere}>Yes</button>
              <button type="button" className="btn" onClick={() => void backToReading()}>Back to p. {reading.current.pageLabel || '…'}</button>
            </>
          ) : <button type="button" className="btn" onClick={() => void backToReading()}>← Back to p. {reading.current.pageLabel || '…'}</button>}
        </div>
      )}

      {sel && (
        <PopBar box={sel}>
          {(Object.keys(COLOURS) as Colour[]).map((c) => <button key={c} type="button" className="dotbtn" style={{ background: COLOURS[c].hex }} aria-label={`Highlight ${COLOURS[c].label}`} onClick={() => fromSel('highlight', c)} />)}
          <span className="popsep" />
          <button type="button" className="popbtn" onClick={() => fromSel('quote', null)}>Quote</button>
          <button type="button" className="popbtn" onClick={() => { setNoteEdit({ draft: { kind: 'highlight', cfi_range: sel.cfi, text: sel.text, color: 'yellow' }, value: '' }); clearSel(); }}>Note</button>
          <button type="button" className="popbtn" aria-label="Copy" onClick={() => { void navigator.clipboard?.writeText(sel.text); clearSel(); }}><Icon name="copy" size={14} /></button>
        </PopBar>
      )}
      {active && (
        <PopBar box={active}>
          {(Object.keys(COLOURS) as Colour[]).map((c) => (
            <button key={c} type="button" className={`dotbtn${active.a.kind !== 'quote' && (active.a.color ?? 'yellow') === c ? ' on' : ''}`} style={{ background: COLOURS[c].hex }} aria-label={`Make it ${COLOURS[c].label}`}
              onClick={() => { patch(active.a, { kind: active.a.kind === 'quote' ? 'highlight' : active.a.kind, color: c }, 'Colour changed'); setActive(null); }} />
          ))}
          <span className="popsep" />
          <button type="button" className={`popbtn${active.a.kind === 'quote' ? ' on' : ''}`} onClick={() => { patch(active.a, active.a.kind === 'quote' ? { kind: 'highlight', color: 'yellow' } : { kind: 'quote', color: null }, active.a.kind === 'quote' ? 'Now a highlight' : 'Now a quote'); setActive(null); }}>Quote</button>
          <button type="button" className="popbtn" onClick={() => { setNoteEdit({ a: active.a, value: active.a.note ?? '' }); setActive(null); }}>{active.a.note ? 'Edit note' : 'Note'}</button>
          <button type="button" className="popbtn" aria-label="Copy" onClick={() => { void navigator.clipboard?.writeText(active.a.text ?? ''); setActive(null); }}><Icon name="copy" size={14} /></button>
          <button type="button" className="popbtn" aria-label="Delete" onClick={() => { remove(active.a, active.a.kind === 'quote' ? 'Quote deleted' : 'Highlight deleted'); setActive(null); }}><Icon name="trash" size={14} /></button>
        </PopBar>
      )}
      {noteEdit && (
        <>
          <div className="reader-scrim" onClick={() => setNoteEdit(null)} />
          <div className="reader-note" role="dialog" aria-label="Note">
            {(noteEdit.a?.text ?? noteEdit.draft?.text) ? <blockquote>{noteEdit.a?.text ?? noteEdit.draft?.text}</blockquote>
              : <div className="faint" style={{ fontSize: 11 }}>Note on {lastLoc.current?.chapter ? `${lastLoc.current.chapter}, ` : ''}p. {lastLoc.current?.pageLabel}</div>}
            <textarea className="input" autoFocus rows={5} placeholder="Your note…" value={noteEdit.value} onChange={(e) => setNoteEdit({ ...noteEdit, value: e.target.value })}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) saveNote(); }} />
            <div className="row">
              {noteEdit.a?.kind === 'note' && <button type="button" className="btn ghost" onClick={() => { remove(noteEdit.a!, 'Note deleted'); setNoteEdit(null); }}>Delete</button>}
              <span className="spacer" />
              <button type="button" className="btn ghost" onClick={() => setNoteEdit(null)}>Cancel</button>
              <button type="button" className="btn primary" onClick={saveNote}>Save</button>
            </div>
          </div>
        </>
      )}
      {pinAsk != null && (
        <>
          <div className="reader-scrim" onClick={() => setPinAsk(null)} />
          <form className="reader-note" onSubmit={(e) => { e.preventDefault(); savePin(); }} aria-label="Pin this page">
            <b style={{ fontSize: 13 }}>Pin this page</b>
            <span className="faint" style={{ fontSize: 11.5, marginTop: -4 }}>For pages you keep going back to: a map, family tree, glossary. Pins sit in their own tab in Contents.</span>
            <input className="input" autoFocus placeholder="Label, e.g. Map of Mid-World" value={pinAsk} onChange={(e) => setPinAsk(e.target.value)} />
            <div className="row"><span className="spacer" /><button type="button" className="btn ghost" onClick={() => setPinAsk(null)}>Cancel</button><button type="submit" className="btn primary">Pin</button></div>
          </form>
        </>
      )}

      {drawer && (
        <Drawer tab={drawer} setTab={setDrawer} toc={toc} loc={loc} view={viewRef.current} bookmarks={bookmarks} marks={marks} pins={pins}
          onJump={(t) => void jumpTo(t)} onDelete={(m) => remove(m, m.kind === 'bookmark' ? 'Bookmark removed' : m.kind === 'pin' ? 'Pin removed' : 'Deleted')}
          onEditNote={(a) => setNoteEdit({ a, value: a.note ?? '' })}
          onPageNote={() => { if (lastLoc.current) { setNoteEdit({ draft: { kind: 'note', cfi_range: collapse(lastLoc.current.cfi), text: null }, value: '' }); setDrawer(null); } }} />
      )}
      {aa && <AaPanel style={style} set={setStyle} share={shareStyle} shared={styleShared} onClose={() => setAa(false)} />}
    </div>
  );
}

function applyStyle(view: FView, s: ReaderStyle) {
  const r = view.renderer;
  if (!r) return;
  r.setAttribute('flow', s.flow);
  r.setAttribute('gap', MARGINS[s.margin].gap);
  r.setAttribute('margin', `${MARGINS[s.margin].block}px`);
  r.setAttribute('max-inline-size', '680px');
  r.setAttribute('max-column-count', '2');
  if (s.turn === 'slide') r.setAttribute('animated', ''); else r.removeAttribute('animated');
  r.setStyles?.(bookCSS(s));
  // Highlights read like marker pen on paper; a touch stronger on dark pages so the colours stay distinct
  const light = s.theme === 'paper' || s.theme === 'sepia';
  view.style.setProperty('--overlayer-highlight-opacity', light ? '.38' : '.42');
  view.style.setProperty('--overlayer-highlight-blend-mode', light ? 'multiply' : 'screen');
}

// ---------- Contents / Bookmarks / Search ----------
function Drawer({ tab, setTab, toc, loc, view, bookmarks, marks, pins, onJump, onDelete, onEditNote, onPageNote }: {
  tab: Tab; setTab(t: null | Tab): void; toc: TocItem[]; loc: Loc | null;
  view: FView | null; bookmarks: Annotation[]; marks: Annotation[]; pins: Annotation[]; onJump(target: string): void; onDelete(a: Annotation): void;
  onEditNote(a: Annotation): void; onPageNote(): void;
}) {
  // Page numbers for contents entries: where each entry's section starts, in the same pages the footer counts
  const pageOf = useMemo(() => {
    const fr: number[] = view?.getSectionFractions?.() ?? [];
    const total = loc?.total ?? 0;
    return (href: string) => {
      try {
        const idx = view?.book?.resolveHref?.(href)?.index;
        return idx != null && fr[idx] != null && total ? Math.round(fr[idx] * total) + 1 : null;
      } catch { return null; }
    };
  }, [view, loc?.total]);
  return (
    <>
      <div className="reader-scrim" onClick={() => setTab(null)} />
      <aside className="reader-drawer" aria-label="Contents, bookmarks, notes and pins">
        <div className="seg" role="tablist" style={{ margin: '10px 10px 6px' }}>
          {(['contents', 'bookmarks', 'notes', 'pins', 'search'] as const).map((t) => {
            const n = t === 'bookmarks' ? bookmarks.length : t === 'notes' ? marks.length : t === 'pins' ? pins.length : 0;
            return (
              <button key={t} type="button" role="tab" aria-selected={tab === t} className={`btn${tab === t ? ' on' : ''}`} onClick={() => setTab(t)}>
                {t === 'contents' ? 'Contents' : t === 'bookmarks' ? 'Marks' : t === 'notes' ? 'Notes' : t === 'pins' ? 'Pins' : <Icon name="search" size={13} />}{n ? <span className="tabn">{n}</span> : null}
              </button>
            );
          })}
        </div>
        <div className="reader-drawer-body">
          {tab === 'contents' && (toc.length ? <TocTree items={toc} depth={0} current={loc?.tocHref ?? null} pageOf={pageOf} onJump={onJump} /> : <div className="faint" style={{ padding: 12 }}>This book has no contents list.</div>)}
          {tab === 'bookmarks' && (bookmarks.length ? bookmarks.map((m) => (
            <div key={m.id} className="toc-row mark-row">
              <button type="button" onClick={() => m.cfi_range && onJump(m.cfi_range)}>
                <span className="clip" style={{ display: 'block', fontWeight: 600 }}>{m.chapter_label || 'Bookmark'}</span>
                {m.text && <span className="snip">{m.text}</span>}
              </button>
              <span className="pg">p. {m.page_label}</span>
              <button type="button" className="rbtn small" aria-label="Remove bookmark" onClick={() => onDelete(m)}><Icon name="x" size={12} /></button>
            </div>
          )) : <div className="faint" style={{ padding: 12 }}>No bookmarks yet. Tap the ribbon at the top to mark a page.</div>)}
          {tab === 'notes' && (
            <>
              <button type="button" className="btn" style={{ margin: '2px 8px 6px' }} onClick={onPageNote}><Icon name="plus" size={12} />Note on this page</button>
              {marks.length ? marks.map((a) => (
                <div key={a.id} className="toc-row mark-row">
                  <span className="stripe" style={{ background: a.kind === 'quote' ? QUOTE_HEX : a.kind === 'note' ? 'var(--faint)' : colourHex(a.color) }} />
                  <button type="button" onClick={() => a.cfi_range && onJump(a.cfi_range)}>
                    {a.text ? <span className="snip quote">{a.kind === 'quote' && '“'}{a.text}{a.kind === 'quote' && '”'}</span> : <span style={{ fontWeight: 600, fontSize: 12 }}>Page note</span>}
                    {a.note && <span className="snip" style={{ fontStyle: 'italic' }}>{a.note}</span>}
                    <span className="faint" style={{ fontSize: 10.5 }}>{[a.chapter_label, a.page_label && `p. ${a.page_label}`].filter(Boolean).join(' · ')}</span>
                  </button>
                  <button type="button" className="rbtn small" aria-label="Edit note" onClick={() => onEditNote(a)}><Icon name="note" size={12} /></button>
                  <button type="button" className="rbtn small" aria-label="Delete" onClick={() => onDelete(a)}><Icon name="x" size={12} /></button>
                </div>
              )) : <div className="faint" style={{ padding: 12 }}>Select some text to highlight it, save it as a quote or add a note.</div>}
            </>
          )}
          {tab === 'pins' && (pins.length ? pins.map((m) => (
            <div key={m.id} className="toc-row mark-row">
              <span className="stripe" style={{ background: 'var(--accent)' }} />
              <button type="button" onClick={() => m.cfi_range && onJump(m.cfi_range)}>
                <span className="clip" style={{ display: 'block', fontWeight: 600 }}>{m.pin_label || 'Pinned page'}</span>
                <span className="faint" style={{ fontSize: 10.5 }}>{[m.chapter_label, m.page_label && `p. ${m.page_label}`].filter(Boolean).join(' · ')}</span>
              </button>
              <button type="button" className="rbtn small" aria-label="Remove pin" onClick={() => onDelete(m)}><Icon name="x" size={12} /></button>
            </div>
          )) : <div className="faint" style={{ padding: 12 }}>No pinned pages. Use the pin at the top to keep a map, family tree or glossary one tap away.</div>)}
          {tab === 'search' && <SearchPane view={view} onJump={onJump} />}
        </div>
      </aside>
    </>
  );
}

function TocTree({ items, depth, current, pageOf, onJump }: { items: TocItem[]; depth: number; current: string | null; pageOf(h: string): number | null; onJump(h: string): void }) {
  return (
    <>
      {items.map((it, i) => <TocNode key={`${it.href}-${i}`} it={it} depth={depth} current={current} pageOf={pageOf} onJump={onJump} />)}
    </>
  );
}

function contains(it: TocItem, href: string | null): boolean {
  return !!href && (it.href === href || !!it.subitems?.some((s) => contains(s, href)));
}

function TocNode({ it, depth, current, pageOf, onJump }: { it: TocItem; depth: number; current: string | null; pageOf(h: string): number | null; onJump(h: string): void }) {
  const kids = it.subitems?.length ? it.subitems : null;
  const [open, setOpen] = useState(() => contains(it, current) && it.href !== current);
  const here = it.href === current;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (here) ref.current?.scrollIntoView({ block: 'center' }); }, [here]);
  const p = it.href ? pageOf(it.href) : null;
  return (
    <>
      <div ref={ref} className={`toc-row${here ? ' here' : ''}`} style={{ paddingLeft: 8 + depth * 14 }}>
        {kids ? <button type="button" className="twist" aria-label={open ? 'Collapse' : 'Expand'} onClick={() => setOpen(!open)}>{open ? '▾' : '▸'}</button> : <span className="twist" />}
        <button type="button" onClick={() => it.href && onJump(it.href)}><span className="clip">{it.label?.trim()}</span></button>
        {p && <span className="pg">{p}</span>}
      </div>
      {kids && open && <TocTree items={kids} depth={depth + 1} current={current} pageOf={pageOf} onJump={onJump} />}
    </>
  );
}

function SearchPane({ view, onJump }: { view: FView | null; onJump(cfi: string): void }) {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [hits, setHits] = useState<{ cfi: string; pre: string; match: string; post: string; chapter: string }[]>([]);
  const run = useRef(0);
  const go = async () => {
    if (!view || !q.trim()) return;
    const me = ++run.current;
    setBusy(true); setHits([]); setProgress(0);
    const out: typeof hits = [];
    try {
      for await (const r of view.search({ query: q.trim() })) {
        if (me !== run.current) return;
        if (r === 'done') break;
        if (r.progress != null) setProgress(r.progress);
        if (r.subitems) {
          const label = (view.book.toc ? findChapter(view, r.index) : '') ?? '';
          for (const s of r.subitems) out.push({ cfi: s.cfi, pre: s.excerpt.pre, match: s.excerpt.match, post: s.excerpt.post, chapter: label });
          setHits([...out]);
          if (out.length >= 500) break;
        }
      }
    } finally { if (me === run.current) setBusy(false); }
  };
  useEffect(() => () => { run.current++; view?.clearSearch?.(); }, [view]);
  return (
    <div>
      <form onSubmit={(e) => { e.preventDefault(); void go(); }} style={{ padding: '0 10px 6px' }}>
        <input className="input" autoFocus placeholder="Search in this book" aria-label="Search in this book" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: '100%' }} />
      </form>
      {busy && <div className="faint" style={{ padding: '0 12px 6px', fontSize: 12 }}>Searching… {Math.round(progress * 100)}%</div>}
      {!busy && q && !hits.length && run.current > 0 && <div className="faint" style={{ padding: 12 }}>No matches.</div>}
      {hits.length > 0 && <div className="faint" style={{ padding: '0 12px 4px', fontSize: 11 }}>{hits.length}{hits.length >= 500 ? '+' : ''} matches</div>}
      {hits.map((h, i) => (
        <button key={i} type="button" className="hit-row" onClick={() => onJump(h.cfi)}>
          {h.chapter && <span className="faint" style={{ fontSize: 10.5, display: 'block' }}>{h.chapter}</span>}
          <span>…{h.pre}<mark>{h.match}</mark>{h.post}…</span>
        </button>
      ))}
    </div>
  );
}

function findChapter(view: FView, sectionIndex: number): string {
  const flat: TocItem[] = [];
  const walk = (xs: TocItem[]) => { for (const x of xs) { flat.push(x); if (x.subitems) walk(x.subitems); } };
  walk(view.book.toc ?? []);
  let best = '';
  for (const t of flat) {
    try { if (view.book.resolveHref(t.href)?.index === sectionIndex) { best = t.label?.trim() ?? ''; break; } } catch { /* skip */ }
  }
  return best;
}

// ---------- Aa ----------
function AaPanel({ style: s, set, share, shared, onClose }: { style: ReaderStyle; set(p: Partial<ReaderStyle>): void; share(): void; shared: boolean; onClose(): void }) {
  const seg = <K extends keyof ReaderStyle>(k: K, opts: [ReaderStyle[K], string][]) => (
    <div className="seg" role="group">
      {opts.map(([v, l]) => <button key={String(v)} type="button" className={`btn${s[k] === v ? ' on' : ''}`} onClick={() => set({ [k]: v } as Partial<ReaderStyle>)}>{l}</button>)}
    </div>
  );
  return (
    <>
      <div className="reader-scrim clear" onClick={onClose} />
      <div className="reader-aa" role="dialog" aria-label="Text and layout">
        <div className="row" style={{ gap: 6 }}>
          {(Object.keys(THEMES) as ReaderStyle['theme'][]).map((k) => (
            <button key={k} type="button" className={`swatch${s.theme === k ? ' on' : ''}`} style={{ background: THEMES[k].bg, color: THEMES[k].fg }} onClick={() => set({ theme: k })}>{THEMES[k].label}</button>
          ))}
        </div>
        <div className="aa-row"><span>Size</span>
          <div className="row" style={{ gap: 4 }}>
            <button type="button" className="btn" aria-label="Smaller" onClick={() => set({ size: Math.max(70, s.size - 10) })}><span style={{ fontSize: 11 }}>A</span></button>
            <span className="num" style={{ width: 42, textAlign: 'center' }}>{s.size}%</span>
            <button type="button" className="btn" aria-label="Bigger" onClick={() => set({ size: Math.min(220, s.size + 10) })}><span style={{ fontSize: 16 }}>A</span></button>
          </div>
        </div>
        <div className="aa-row"><span>Font</span>{seg('font', (Object.keys(FONTS) as ReaderStyle['font'][]).map((k) => [k, FONTS[k].label]))}</div>
        <div className="aa-row"><span>Spacing</span>{seg('spacing', [[1.3, 'Tight'], [1.5, 'Normal'], [1.75, 'Loose'], [2, 'Airy']])}</div>
        <div className="aa-row"><span>Margins</span>{seg('margin', [['s', 'Narrow'], ['m', 'Normal'], ['l', 'Wide']])}</div>
        <div className="aa-row"><span>Text</span>
          <div className="row" style={{ gap: 4 }}>
            <button type="button" className={`btn${s.justify ? ' on' : ''}`} onClick={() => set({ justify: !s.justify })}>Justify</button>
            <button type="button" className={`btn${s.hyphenate ? ' on' : ''}`} onClick={() => set({ hyphenate: !s.hyphenate })}>Hyphenate</button>
          </div>
        </div>
        <div className="aa-row"><span>Layout</span>{seg('flow', [['paginated', 'Pages'], ['scrolled', 'Scroll']])}</div>
        <div className="aa-row"><span>Page turn</span>{seg('turn', [['slide', 'Slide'], ['none', 'None']])}</div>
        <div className="aa-row" style={{ borderTop: '1px solid var(--line)', paddingTop: 8 }}>
          <span className="faint" style={{ fontSize: 11 }}>{shared ? 'Same on all your devices' : 'Saved on this device'}</span>
          {!shared && <button type="button" className="btn" onClick={share}>Use on all devices</button>}
        </div>
      </div>
    </>
  );
}

type Tab = 'contents' | 'bookmarks' | 'notes' | 'pins' | 'search';
interface Sel { cfi: string; text: string; doc: Document; x: number; top: number; bottom: number }

/** Where a range inside a book page sits on screen. */
function rangeBox(range: Range) {
  const frame = range.startContainer.ownerDocument?.defaultView?.frameElement as HTMLElement | null;
  const f = frame?.getBoundingClientRect() ?? { left: 0, top: 0 };
  const rects = [...range.getClientRects()].filter((r) => r.width > 0);
  const first = rects[0] ?? range.getBoundingClientRect(), last = rects[rects.length - 1] ?? first;
  return { x: f.left + (first.left + first.right) / 2, top: f.top + first.top, bottom: f.top + last.bottom };
}

/** Small floating bar under (or above) a selection or highlight. Below by default, so it doesn't fight iOS's own menu. */
function PopBar({ box, children }: { box: { x: number; top: number; bottom: number }; children: React.ReactNode }) {
  const below = box.bottom + 64 < window.innerHeight;
  const x = Math.min(window.innerWidth - 150, Math.max(150, box.x));
  return (
    <div className="popbar" role="toolbar" style={{ left: x, top: below ? box.bottom + 10 : undefined, bottom: below ? undefined : window.innerHeight - box.top + 10 }}
      onMouseDown={(e) => e.preventDefault()}>
      {children}
    </div>
  );
}
