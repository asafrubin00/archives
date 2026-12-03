import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Icon, Popover } from '../components/ui';
import { usePageState } from '../lib/nav';
import { useStore } from '../lib/store';
import type { Author } from '../lib/types';
import { norm, plural } from '../lib/util';

/** A round author photo, or their initials. */
export function AuthorPhoto({ a, size = 26 }: { a: Pick<Author, 'name' | 'photo_url'>; size?: number }) {
  const [failed, setFailed] = useState(false);
  const initials = a.name.split(/\s+/).filter((w) => /^[A-Za-z]/.test(w)).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }} aria-hidden="true">
      {a.photo_url && !failed ? <img src={a.photo_url} alt="" loading="lazy" onError={() => setFailed(true)} /> : initials}
    </span>
  );
}

interface Row { a: Author; books: number; finished: number; reading: number; unread: number; avg: number | null; rated: number }
type Key = 'name' | 'books' | 'finished' | 'reading' | 'unread' | 'avg' | 'born' | 'died' | 'birthplace';
const COLS: { key: Key; label: string; w: number }[] = [
  { key: 'books', label: 'Books', w: 84 }, { key: 'finished', label: 'Finished', w: 80 }, { key: 'reading', label: 'Reading', w: 76 },
  { key: 'unread', label: 'Unread', w: 70 }, { key: 'avg', label: 'Avg rating', w: 96 }, { key: 'born', label: 'Born', w: 130 },
  { key: 'died', label: 'Died', w: 130 }, { key: 'birthplace', label: 'Birthplace', w: 150 },
];

/** Every author in the library — like Sav Stanfield's Artists tab. */
export function Authors() {
  const { data, ix, setting, saveSetting } = useStore();
  const nav = useNavigate();
  const [q, setQ] = usePageState('q', '');
  const sort = setting<{ key: Key; dir: 1 | -1 }>('authors.sort', { key: 'books', dir: -1 });
  const shown = setting<Key[]>('authors.cols', ['books', 'finished', 'unread', 'avg', 'born', 'died']);
  const view = setting<'list' | 'grid'>('authors.view', 'list');
  const [colsOpen, setColsOpen] = useState(false);

  const rows = useMemo(() => {
    const n = norm(q);
    const out: Row[] = data.bk_authors.filter((a) => !n || norm(a.name).includes(n)).map((a) => {
      const bs = (ix.booksByAuthor.get(a.id) ?? []).map((id) => ix.books.get(id)!).filter(Boolean);
      const rated = bs.filter((b) => b.rating);
      return {
        a, books: bs.length, finished: bs.filter((b) => b.status === 'finished').length, reading: bs.filter((b) => b.status === 'reading').length,
        unread: bs.filter((b) => b.status === 'unread').length, avg: rated.length ? rated.reduce((s, b) => s + b.rating!, 0) / rated.length : null, rated: rated.length,
      };
    }).filter((r) => r.books > 0);
    const val = (r: Row): string | number | null => {
      switch (sort.key) {
        case 'name': return (r.a.sort_name ?? r.a.name).toLowerCase();
        case 'born': case 'died': { const v = r.a[sort.key]; const m = v ? /(\d{3,4})/.exec(v) : null; return m ? Number(m[1]) * (/\bBC\b/i.test(v!) ? -1 : 1) : null; }
        case 'birthplace': return r.a.birthplace?.toLowerCase() ?? null;
        case 'avg': return r.avg;
        default: return r[sort.key];
      }
    };
    return out.sort((x, y) => {
      const a = val(x), b = val(y);
      if (a === null && b === null) return x.a.name.localeCompare(y.a.name);
      if (a === null) return 1;
      if (b === null) return -1;
      const c = typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b));
      return c * sort.dir || x.a.name.localeCompare(y.a.name);
    });
  }, [data.bk_authors, ix, q, sort]);

  const sortBy = (key: Key) => saveSetting('authors.sort', { key, dir: sort.key === key ? -sort.dir : key === 'name' || key === 'born' || key === 'died' || key === 'birthplace' ? 1 : -1 });
  const th = (key: Key, label: string, w?: number) => (
    <div className={`th${sort.key === key ? ' sorted' : ''}`} style={w ? { width: w } : { flex: '1 0 200px' }} role="columnheader">
      <button type="button" onClick={() => sortBy(key)}>{label}{sort.key === key ? (sort.dir > 0 ? ' ↑' : ' ↓') : ''}</button>
    </div>
  );
  const cols = COLS.filter((c) => shown.includes(c.key));
  const cell = (r: Row, k: Key) => {
    switch (k) {
      case 'avg': return r.avg ? <span><span style={{ color: 'var(--accent)' }}>★</span> {r.avg.toFixed(1)} <span className="faint">({r.rated})</span></span> : <span className="faint">—</span>;
      case 'born': case 'died': case 'birthplace': return r.a[k] ? <span className="clip muted">{r.a[k]}</span> : <span className="faint">—</span>;
      default: return <span className="num">{(r[k as keyof Row] as number) || <span className="faint">—</span>}</span>;
    }
  };

  return (
    <div className="main" style={{ minHeight: '100vh' }}>
      <div className="toolbar">
        <h1 style={{ whiteSpace: 'nowrap' }}>Authors</h1>
        <span className="faint num hide-phone">{plural(rows.length, 'author')}</span>
        <span className="spacer" />
        <input className="input" style={{ width: 200, minWidth: 0, flex: '0 1 200px' }} placeholder="Find an author" value={q} aria-label="Find an author" onChange={(e) => setQ(e.target.value)} />
        <div className="seg" role="group" aria-label="View">
          <button type="button" className={`btn${view === 'list' ? ' on' : ''}`} onClick={() => saveSetting('authors.view', 'list')}><Icon name="list" size={13} /><span className="hide-phone">List</span></button>
          <button type="button" className={`btn${view === 'grid' ? ' on' : ''}`} onClick={() => saveSetting('authors.view', 'grid')}><Icon name="grid" size={13} /><span className="hide-phone">Grid</span></button>
        </div>
        <span style={{ position: 'relative' }}>
          <button type="button" className="btn" aria-expanded={colsOpen} onClick={() => setColsOpen(!colsOpen)}><Icon name="columns" size={13} /><span className="hide-phone">Columns</span></button>
          <Popover open={colsOpen} onClose={() => setColsOpen(false)} style={{ right: 0, top: 34, width: 200 }}>
            {COLS.map((c) => (
              <label key={c.key} className="opt"><input type="checkbox" checked={shown.includes(c.key)} onChange={() => saveSetting('authors.cols', shown.includes(c.key) ? shown.filter((k) => k !== c.key) : [...shown, c.key])} />{c.label}</label>
            ))}
          </Popover>
        </span>
      </div>
      {view === 'grid' ? (
        <div className="author-grid">
          {rows.map((r) => (
            <Link key={r.a.id} to={`/author/${r.a.id}`} className="author-tile">
              <AuthorPhoto a={r.a} size={72} />
              <b className="clip">{r.a.name}</b>
              <span className="faint" style={{ fontSize: 11 }}>{r.finished} of {r.books} read</span>
            </Link>
          ))}
        </div>
      ) : (
        <div className="table" role="table" style={{ padding: '0 6px 24px' }}>
          <div className="thead" role="row" style={{ padding: 0 }}>
            <div className="th" style={{ width: 40 }} />
            {th('name', 'Name')}
            {cols.map((c) => <span key={c.key} style={{ display: 'contents' }}>{th(c.key, c.label, c.w)}</span>)}
          </div>
          {rows.map((r) => (
            <div key={r.a.id} className="tr" style={{ position: 'relative', left: 0, right: 0, cursor: 'pointer' }} role="row" onClick={() => nav(`/author/${r.a.id}`)}>
              <div className="td" style={{ width: 40 }}><AuthorPhoto a={r.a} /></div>
              <div className="td" style={{ flex: '1 0 200px', minWidth: 0 }}><Link to={`/author/${r.a.id}`} className="title-link clip" onClick={(e) => e.stopPropagation()}>{r.a.name}</Link></div>
              {cols.map((c) => <div key={c.key} className="td" style={{ width: c.w }}>{cell(r, c.key)}</div>)}
            </div>
          ))}
          {!rows.length && <div className="empty">No authors match.</div>}
        </div>
      )}
    </div>
  );
}
