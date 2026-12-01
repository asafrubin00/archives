import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/db';
import { NavButtons, useScrollMemory } from '../lib/nav';
import { useStore } from '../lib/store';
import { Icon, Popover } from './ui';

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

export function Shell({ children }: { children: ReactNode }) {
  useScrollMemory();
  const [search, setSearch] = useState('');
  const [sideOpen, setSideOpen] = useState(false);
  const [theme, toggleTheme] = useTheme();
  const [acct, setAcct] = useState(false);
  const nav = useNavigate();
  const loc = useLocation();
  const searchRef = useRef<HTMLInputElement>(null);
  const { toast, undo } = useStore();

  useEffect(() => { setSideOpen(false); }, [loc.pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key === '/' && !(el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable))) { e.preventDefault(); searchRef.current?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <Ctx.Provider value={{ search, setSearch, sideOpen, setSideOpen }}>
      <header className="topbar">
        <NavButtons />
        <NavLink to="/" className="brand" aria-label="Archives home"><img src="/mark.svg" alt="" /><span className="word">Archives</span></NavLink>
        <nav className="sections" aria-label="Sections">
          {SECTIONS.map((s) => <NavLink key={s.to} to={s.to} end={s.end}>{s.label}</NavLink>)}
        </nav>
        <span className="spacer" />
        <label className="search">
          <Icon name="search" size={14} />
          <span className="sr">Search</span>
          <input ref={searchRef} type="search" placeholder="Search title, author, tag…  /" value={search}
            onChange={(e) => { setSearch(e.target.value); if (!loc.pathname.startsWith('/library') && !loc.pathname.startsWith('/list') && !loc.pathname.startsWith('/tag') && !loc.pathname.startsWith('/view')) nav('/library'); }} />
        </label>
        <button type="button" className="icon-btn" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} title="Light / dark">
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
        </button>
        <span style={{ position: 'relative' }}>
          <button type="button" className="icon-btn" aria-label="Account" aria-expanded={acct} onClick={() => setAcct(!acct)}><Icon name="user" /></button>
          <Popover open={acct} onClose={() => setAcct(false)} style={{ right: 0, top: 36 }}>
            <button type="button" className="opt-btn" onClick={() => { setAcct(false); nav('/settings'); }}>Settings &amp; import</button>
            {supabase && <button type="button" className="opt-btn" onClick={() => { void supabase!.auth.signOut(); }}>Sign out</button>}
          </Popover>
        </span>
      </header>
      {children}
      <nav className="tabbar" aria-label="Sections">
        {SECTIONS.map((s) => <NavLink key={s.to} to={s.to} end={s.end}><Icon name={s.icon} size={18} />{s.label}</NavLink>)}
      </nav>
      {toast && (
        <div className={`toast${toast.error ? ' err' : ''}`} role="status" key={toast.id}>
          {toast.text}
          {toast.undo && <button type="button" className="btn" onClick={undo}><Icon name="undo" size={13} />Undo</button>}
        </div>
      )}
    </Ctx.Provider>
  );
}
