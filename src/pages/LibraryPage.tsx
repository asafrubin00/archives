import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { BookGrid } from '../components/BookGrid';
import { BookTable } from '../components/BookTable';
import { DetailsPanel } from '../components/Details';
import { useShell } from '../components/Shell';
import { Sidebar } from '../components/Sidebar';
import { AddBook, BulkBar, ColumnsMenu, FilterChips, FilterMenu } from '../components/Toolbar';
import { Icon } from '../components/ui';
import { BUILTIN, customCols, matchFilter, sortBooks, type Col } from '../lib/columns';
import { usePageState } from '../lib/nav';
import { useOps } from '../lib/ops';
import { useStore } from '../lib/store';
import { STATUS_LABEL, type Book, type Status } from '../lib/types';
import { norm, plural, uid } from '../lib/util';
import { useSavedViews, useViewConfig, type ViewConfig } from '../lib/views';

type Scope = { kind: 'all' } | { kind: 'status'; status: Status } | { kind: 'list'; id: string } | { kind: 'tag'; id: string } | { kind: 'view'; id: string };

export function LibraryPage({ scope }: { scope: Scope['kind'] }) {
  const params = useParams();
  const s: Scope = scope === 'status' ? { kind: 'status', status: params.status as Status }
    : scope === 'list' ? { kind: 'list', id: params.id! } : scope === 'tag' ? { kind: 'tag', id: params.id! }
      : scope === 'view' ? { kind: 'view', id: params.id! } : { kind: 'all' };
  return <Library key={`${s.kind}:${'id' in s ? s.id : 'status' in s ? s.status : ''}`} s={s} />;
}

function Library({ s }: { s: Scope }) {
  const { data, ix } = useStore();
  const ops = useOps();
  const nav = useNavigate();
  const { search, setSideOpen } = useShell();
  const [views, setViews] = useSavedViews();
  const saved = s.kind === 'view' ? views.find((v) => v.id === s.id) : undefined;
  const scopeKey = s.kind === 'list' ? `list:${s.id}` : s.kind === 'tag' ? `tag:${s.id}` : s.kind === 'view' ? `saved:${s.id}` : 'library';
  const [stored, updateStored] = useViewConfig(scopeKey);
  // A saved view starts from what was saved; changes to it are remembered like any other view
  const cfg: ViewConfig = s.kind === 'view' && saved && !data.bk_settings.some((x) => x.id === `view:${scopeKey}`) ? saved.config : stored;
  const update = (p: Partial<ViewConfig>) => updateStored({ ...cfg, ...p });
  const [openId, setOpenId] = usePageState<string | null>('open', null);
  const [picks, setPicks] = usePageState<Set<string>>('picks', new Set());
  const [adding, setAdding] = useState(false);
  const [naming, setNaming] = useState(false);

  const list = s.kind === 'list' ? data.bk_lists.find((l) => l.id === s.id) : undefined;
  const tag = s.kind === 'tag' ? data.bk_tags.find((t) => t.id === s.id) : undefined;
  const ranked = !!list?.ranked;

  const allCols: Col[] = useMemo(() => [...BUILTIN, ...customCols(data.bk_fields)], [data.bk_fields]);
  const colMap = useMemo(() => new Map(allCols.map((c) => [c.key, c])), [allCols]);
  const cols = cfg.cols.map((k) => colMap.get(k)).filter((c): c is Col => !!c);

  const books = useMemo(() => {
    let out: Book[];
    if (s.kind === 'status') out = data.bk_books.filter((b) => b.status === s.status);
    else if (s.kind === 'list') out = (ix.itemsByList.get(s.id) ?? []).map((li) => ix.books.get(li.book_id)).filter((b): b is Book => !!b);
    else if (s.kind === 'tag') out = (ix.booksByTag.get(s.id) ?? []).map((id) => ix.books.get(id)).filter((b): b is Book => !!b);
    else out = data.bk_books;
    const q = norm(search);
    if (q) {
      const tagName = new Map(data.bk_tags.map((t) => [t.id, norm(t.name)]));
      out = out.filter((b) => norm(`${b.title} ${b.subtitle ?? ''} ${(ix.authorsByBook.get(b.id) ?? []).map((a) => a.name).join(' ')} ${b.genre ?? ''} ${b.recommended_by ?? ''}`).includes(q)
        || (ix.tagsByBook.get(b.id) ?? []).some((t) => tagName.get(t)?.includes(q)));
    }
    for (const f of cfg.filters) { const c = colMap.get(f.key); if (c) out = out.filter((b) => matchFilter(b, f, c, ix)); }
    if (ranked) return out;
    return sortBooks(out, cfg.sort, colMap, ix);
  }, [s, data, ix, search, cfg.filters, cfg.sort, colMap, ranked]);

  const title = s.kind === 'status' ? STATUS_LABEL[s.status] : list ? list.name : tag ? tag.name : saved ? saved.name : 'All books';
  const onSort = (key: string, add: boolean) => {
    const i = cfg.sort.findIndex((x) => x.key === key);
    if (add) update({ sort: i >= 0 ? cfg.sort.map((x) => (x.key === key ? { ...x, dir: (x.dir * -1) as 1 | -1 } : x)) : [...cfg.sort, { key, dir: 1 }] });
    else update({ sort: [{ key, dir: i === 0 && cfg.sort[0].dir === 1 ? -1 : 1 }] });
  };
  const pickIds = [...picks].filter((id) => ix.books.has(id));

  return (
    <div className="layout">
      <Sidebar />
      <main className="main">
        <div className="toolbar">
          <button type="button" className="icon-btn side-toggle" aria-label="Show sidebar" onClick={() => setSideOpen(true)}><Icon name="sidebar" /></button>
          <h1>{title}</h1>
          <span className="faint num">{plural(books.length, 'book')}</span>
          {list && <button type="button" className={`btn${ranked ? ' on' : ' ghost'}`} onClick={() => void ops.updateList(list, { ranked: !ranked }, ranked ? 'Ranking off' : 'Ranking on')} title="Drag rows into your own order">Rank</button>}
          <span className="spacer" />
          <div className="seg" role="group" aria-label="View">
            <button type="button" className={`btn${cfg.mode === 'list' ? ' on' : ''}`} aria-pressed={cfg.mode === 'list'} onClick={() => update({ mode: 'list' })}><Icon name="list" size={13} /><span className="hide-phone">List</span></button>
            <button type="button" className={`btn${cfg.mode === 'grid' ? ' on' : ''}`} aria-pressed={cfg.mode === 'grid'} onClick={() => update({ mode: 'grid' })}><Icon name="grid" size={13} /><span className="hide-phone">Grid</span></button>
          </div>
          <ColumnsMenu all={allCols} cfg={cfg} update={update} />
          <FilterMenu all={allCols} cfg={cfg} update={update} />
          {cfg.filters.length > 0 && s.kind !== 'view' && <button type="button" className="btn ghost hide-phone" onClick={() => setNaming(true)}>Save view</button>}
          {s.kind === 'view' && saved && <button type="button" className="btn ghost hide-phone" onClick={() => { if (confirm(`Delete the saved view “${saved.name}”?`)) { setViews(views.filter((v) => v.id !== saved.id)); nav('/library'); } }}>Delete view</button>}
          <button type="button" className="btn primary" onClick={() => setAdding(true)}><Icon name="plus" size={13} /><span className="hide-phone">Add book</span></button>
        </div>
        <FilterChips all={allCols} cfg={cfg} update={update} />
        {naming && (
          <div className="filters-row">
            <input className="input" autoFocus placeholder="Name this view, e.g. 80s and 90s finished" style={{ width: 280 }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setNaming(false);
                if (e.key === 'Enter') {
                  const name = (e.target as HTMLInputElement).value.trim();
                  if (!name) return;
                  const id = uid();
                  setViews([...views, { id, name, base: '/library', config: cfg }]);
                  setNaming(false);
                  nav(`/view/${id}`);
                }
              }} onBlur={() => setNaming(false)} />
          </div>
        )}
        {cfg.mode === 'grid'
          ? <BookGrid books={books} onOpen={setOpenId} />
          : <BookTable books={books} cols={cols} widths={cfg.widths} sort={cfg.sort} onSort={onSort}
              onResize={(k, w) => update({ widths: { ...cfg.widths, [k]: w } })}
              openId={openId} onOpen={setOpenId} picks={picks} setPicks={setPicks}
              onReorder={ranked && list ? (ids) => void ops.reorderList(list.id, ids) : undefined} />}
      </main>
      {openId && ix.books.has(openId) && <DetailsPanel id={openId} onClose={() => setOpenId(null)} />}
      {pickIds.length > 0 && <BulkBar ids={pickIds} clear={() => setPicks(new Set())} />}
      {adding && <AddBook onDone={(id) => { setAdding(false); if (id) { setOpenId(id); if (s.kind === 'list') void ops.listBooks(s.id, [id], true); if (s.kind === 'tag') void ops.tagBooks(s.id, [id], true); } }} />}
    </div>
  );
}
