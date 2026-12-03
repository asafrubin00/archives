import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/db';
import { NavButtons, useScrollMemory } from '../lib/nav';
import { useStore, type Indexes } from '../lib/store';
import { clearCopy } from '../lib/offline';
import { useUpdateReady } from '../lib/pwa';
import { clearDeviceBooks } from '../lib/files';
import type { Book, DataSet } from '../lib/types';
import { norm } from '../lib/util';
import { Cover, Icon, Popover } from './ui';

interface ShellCtx { search: string; setSearch(s: string): void; sideOpen: boolean; setSideOpen(v: boolean): void }
const Ctx = createContext<ShellCtx>({ search: '', setSearch: () => {}, sideOpen: false, setSideOpen: () => {} });
export const useShell = () => useContext(Ctx);

export function useTheme(): ['dark' | 'light', () => void] {
  const { saveSetting } = useStore();
  const [t, setT] = useState<'dark' | 'light'>(() => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'));
  const toggle = () => {
    const n = t === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = n;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', n === 'dark' ? '#111110' : '#FBFAF8');
    try { localStorage.setItem('archives.theme', n); } catch { /* private mode */ }
    saveSetting('theme', n);
    setT(n);
  };
  return [t, toggle];
}

const SECTIONS = [
  { to: '/', label: 'Reading Now', icon: 'book', end: true },
  { to: '/library', label: 'Library', icon: 'library', end: false },
  { to: '/authors', label: 'Authors', icon: 'people', end: false },
  { to: '/notes', label: 'Notes', icon: 'note', end: false },
];

type Hit = { group: 'Books' | 'Authors' | 'Series' | 'Tags' | 'Lists'; to: string; label: string; sub?: string; cover?: Book };

/** Everything that matches what's typed in the top search, best matches first in each group. */
function searchHits(q: string, data: DataSet, ix: Indexes): Hit[] {
  const n = norm(q);
  if (!n) return [];
  const score = (text: string) => { const t = norm(text); return t === n ? 0 : t.startsWith(n) ? 1 : t.includes(` ${n}`) ? 2 : t.includes(n) ? 3 : 9; };
  const top = <T,>(xs: T[], sc: (x: T) => number, k: number) => xs.map((x) => [x, sc(x)] as const).filter(([, v]) => v < 9).sort((a, b) => a[1] - b[1]).slice(0, k);
  const names = (b: Book) => (ix.authorsByBook.get(b.id) ?? []).map((a) => a.name).join(', ');
  // A book matched on its title ranks above one matched only on its author's name
  const groups: [number, Hit[]][] = [
    ((r) => [r[0]?.[1] ?? 9, r.map(([a]): Hit => ({ group: 'Authors', to: `/author/${a.id}`, label: a.name, sub: `${ix.booksByAuthor.get(a.id)?.length ?? 0} books` }))] as [number, Hit[]])(top(data.bk_authors, (a) => score(a.name), 5)),
    ((r) => [r[0]?.[1] ?? 9, r.map(([b]): Hit => ({ group: 'Books', to: `/book/${b.id}`, label: b.title, sub: names(b), cover: b }))] as [number, Hit[]])(top(data.bk_books, (b) => Math.min(score(b.title), score(names(b)) + 0.5), 6)),
    ((r) => [r[0]?.[1] ?? 9, r.map(([x]): Hit => ({ group: 'Series', to: `/series/${x.id}`, label: x.name }))] as [number, Hit[]])(top(data.bk_series, (x) => score(x.name), 4)),
    ((r) => [r[0]?.[1] ?? 9, r.map(([t]): Hit => ({ group: 'Tags', to: `/tag/${t.id}`, label: t.name }))] as [number, Hit[]])(top(data.bk_tags, (t) => score(t.name), 4)),
    ((r) => [r[0]?.[1] ?? 9, r.map(([l]): Hit => ({ group: 'Lists', to: `/list/${l.id}`, label: l.name }))] as [number, Hit[]])(top(data.bk_lists, (l) => score(l.name), 4)),
  ];
  return groups.filter(([, h]) => h.length).sort((a, b) => a[0] - b[0]).flatMap(([, h]) => h);
}

function SearchResults({ q, onGo }: { q: string; onGo(to: string): void }) {
  const { data, ix } = useStore();
  const hits = searchHits(q, data, ix);
  const groups = [...new Set(hits.map((h) => h.group))];
  return (
    <div className="search-pop" role="listbox" onMouseDown={(e) => e.preventDefault()}>
      {!hits.length && <div className="faint" style={{ padding: 8 }}>Nothing matches “{q}”.</div>}
      {groups.map((g) => (
        <div key={g}>
          <div className="grp">{g}</div>
          {hits.filter((h) => h.group === g).map((h, i) => (
            <a key={h.to} href={h.to} className={g === groups[0] && i === 0 ? 'on' : ''} onClick={(e) => { e.preventDefault(); onGo(h.to); }}>
              {h.cover && <Cover book={h.cover} w={18} h={27} />}
              <span style={{ minWidth: 0 }}><span className="clip" style={{ display: 'block', fontWeight: 600 }}>{h.label}</span>{h.sub && <span className="clip faint" style={{ display: 'block', fontSize: 11 }}>{h.sub}</span>}</span>
            </a>
          ))}
        </div>
      ))}
      <button type="button" className="hit" onClick={() => onGo('/library')}><Icon name="library" size={13} /><span className="muted">Search the whole Library table for “{q}”</span></button>
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  useScrollMemory();
  const [search, setSearch] = useState('');
  const [sideOpen, setSideOpen] = useState(false);
  const [theme, toggleTheme] = useTheme();
  const [acct, setAcct] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const { data, ix } = useStore();
  const onLibraryPage = /^\/(library|list|tag|view|author|series)\b/.test(window.location.pathname);
  const firstHit = () => searchHits(search, data, ix)[0]?.to;
  const nav = useNavigate();
  const loc = useLocation();
  const searchRef = useRef<HTMLInputElement>(null);
  const { toast, undo, offline } = useStore();
  const [updateReady, applyUpdate] = useUpdateReady();

  useEffect(() => { setSideOpen(false); }, [loc.pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key === '/' && !(el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable))) { e.preventDefault(); searchRef.current?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const updateEl = updateReady && !loc.pathname.startsWith('/read/') && (
    <button type="button" className="update-pill" onClick={applyUpdate}>New version ready · <b>Reload</b></button>
  );
  const offlineEl = offline && !loc.pathname.startsWith('/read/') && loc.pathname !== '/' && (
    <span className="offline-chip" title={`Working from this device's copy (from ${new Date(offline.since).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}). Changes sync when you're back online.`}>
      Offline{offline.waiting ? ` · ${offline.waiting} waiting` : ''}
    </span>
  );
  const toastEl = toast && (
    <div className={`toast${toast.error ? ' err' : ''}`} role="status" key={toast.id}>
      {toast.text}
      {toast.undo && <button type="button" className="btn" onClick={undo}><Icon name="undo" size={13} />Undo</button>}
    </div>
  );
  // The Reader and the oak table take the whole screen: no top bar
  if (loc.pathname.startsWith('/read/') || loc.pathname === '/') return <Ctx.Provider value={{ search, setSearch, sideOpen, setSideOpen }}>{children}{toastEl}{updateEl}</Ctx.Provider>;

  return (
    <Ctx.Provider value={{ search, setSearch, sideOpen, setSideOpen }}>
      <header className="topbar">
        <NavButtons />
        <NavLink to="/" className="brand" aria-label="Archives home"><img src="/mark.svg" alt="" /><span className="word">Archives</span></NavLink>
        <nav className="sections" aria-label="Sections">
          {SECTIONS.map((s) => <NavLink key={s.to} to={s.to} end={s.end}>{s.label}</NavLink>)}
        </nav>
        <span className="spacer" />
        {offlineEl}
        <div className="search-wrap">
          <label className="search">
            <Icon name="search" size={14} />
            <span className="sr">Search</span>
            <input ref={searchRef} type="search" placeholder="Search books, authors, series…  /" value={search}
              onFocus={() => setSearchOpen(true)} onBlur={() => setTimeout(() => setSearchOpen(false), 150)}
              onChange={(e) => { setSearch(e.target.value); setSearchOpen(true); }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') { setSearch(''); (e.target as HTMLElement).blur(); }
                if (e.key === 'Enter' && !onLibraryPage) { const first = firstHit(); if (first) { nav(first); setSearchOpen(false); (e.target as HTMLElement).blur(); } }
              }} />
          </label>
          {searchOpen && search.trim() && !onLibraryPage && <SearchResults q={search} onGo={(to) => { nav(to); setSearchOpen(false); }} />}
        </div>
        <button type="button" className="icon-btn" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} title="Light / dark">
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
        </button>
        <span style={{ position: 'relative' }}>
          <button type="button" className="icon-btn" aria-label="Account" aria-expanded={acct} onClick={() => setAcct(!acct)}><Icon name="user" /></button>
          <Popover open={acct} onClose={() => setAcct(false)} style={{ right: 0, top: 36 }}>
            <button type="button" className="opt-btn" onClick={() => { setAcct(false); nav('/settings'); }}>Settings &amp; import</button>
            {supabase && <button type="button" className="opt-btn" onClick={() => { void (async () => { await clearCopy(); await clearDeviceBooks(); await supabase!.auth.signOut(); window.location.reload(); })(); }}>Sign out</button>}
          </Popover>
        </span>
      </header>
      {children}
      <nav className="tabbar" aria-label="Sections">
        {SECTIONS.map((s) => <NavLink key={s.to} to={s.to} end={s.end}><Icon name={s.icon} size={18} />{s.label}</NavLink>)}
      </nav>
      {toastEl}{updateEl}
    </Ctx.Provider>
  );
}
