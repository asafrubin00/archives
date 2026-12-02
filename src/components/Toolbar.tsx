import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useState } from 'react';
import { DEFAULT_COLS, opsFor, type Col, type Filter, type Op } from '../lib/columns';
import { useOps } from '../lib/ops';
import { useStore } from '../lib/store';
import { STATUS_LABEL, type FieldType, type Status } from '../lib/types';
import { uid } from '../lib/util';
import type { ViewConfig } from '../lib/views';
import { SearchAdd } from './Lookup';
import { Icon, Modal, Popover, Stars } from './ui';

function ColRow({ col, on, toggle }: { col: Col; on: boolean; toggle(): void }) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: col.key });
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className="row">
      <span className="drag" {...attributes} {...listeners} aria-label={`Drag ${col.label}`}><Icon name="grip" size={13} /></span>
      <label className="opt" style={{ flex: 1 }}><input type="checkbox" checked={on} onChange={toggle} />{col.label}</label>
    </div>
  );
}

/** Show, hide and reorder columns; add your own fields. */
export function ColumnsMenu({ all, cfg, update }: { all: Col[]; cfg: ViewConfig; update(p: Partial<ViewConfig>): void }) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 3 } }));
  const byKey = new Map(all.map((c) => [c.key, c]));
  const ordered = [...cfg.cols.filter((k) => byKey.has(k)), ...all.map((c) => c.key).filter((k) => !cfg.cols.includes(k))].map((k) => byKey.get(k)!);
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const keys = ordered.map((c) => c.key);
    const moved = arrayMove(keys, keys.indexOf(String(e.active.id)), keys.indexOf(String(e.over.id)));
    update({ cols: moved.filter((k) => cfg.cols.includes(k)) });
  };
  return (
    <span style={{ position: 'relative' }}>
      <button type="button" className="btn" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="columns" size={13} /><span className="hide-phone">Columns</span></button>
      <Popover open={open} onClose={() => setOpen(false)} style={{ right: 0, top: 34, width: 240, maxHeight: '70vh', overflowY: 'auto' }}>
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={ordered.map((c) => c.key)} strategy={verticalListSortingStrategy}>
            {ordered.map((c) => (
              <ColRow key={c.key} col={c} on={cfg.cols.includes(c.key)} toggle={() => update({ cols: cfg.cols.includes(c.key) ? cfg.cols.filter((k) => k !== c.key) : [...cfg.cols, c.key] })} />
            ))}
          </SortableContext>
        </DndContext>
        <hr />
        <button type="button" className="opt-btn" onClick={() => { setOpen(false); setAdding(true); }}><Icon name="plus" size={13} />New field</button>
        <button type="button" className="opt-btn" onClick={() => update({ cols: [...DEFAULT_COLS], widths: {} })}>Reset to default</button>
      </Popover>
      {adding && <NewField onDone={(key) => { setAdding(false); if (key) update({ cols: [...cfg.cols, key] }); }} />}
    </span>
  );
}

function NewField({ onDone }: { onDone(key: string | null): void }) {
  const ops = useOps();
  const [name, setName] = useState('');
  const [type, setType] = useState<FieldType>('text');
  const [options, setOptions] = useState('');
  const needsOptions = type === 'select' || type === 'multiselect';
  return (
    <Modal title="New field" onClose={() => onDone(null)}>
      <label className="field"><span className="label">Name</span><input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Where I bought it" /></label>
      <label className="field"><span className="label">Type</span>
        <select className="input" value={type} onChange={(e) => setType(e.target.value as FieldType)}>
          <option value="text">Text</option><option value="number">Number</option><option value="date">Date</option>
          <option value="select">Choice</option><option value="multiselect">Several choices</option><option value="boolean">Yes / no</option><option value="url">Link</option>
        </select>
      </label>
      {needsOptions && <label className="field"><span className="label">Choices, comma-separated</span><input className="input" value={options} onChange={(e) => setOptions(e.target.value)} placeholder="Paperback, Hardback, Kindle" /></label>}
      <div className="row"><span className="spacer" /><button type="button" className="btn ghost" onClick={() => onDone(null)}>Cancel</button>
        <button type="button" className="btn primary" disabled={!name.trim()} onClick={async () => {
          const f = await ops.createField(name, type, needsOptions ? options.split(',').map((x) => x.trim()).filter(Boolean) : []);
          onDone(`custom.${f.id}`);
        }}>Add field</button>
      </div>
    </Modal>
  );
}

/** "Status is Finished", "Year between 1980 and 1999"… combined with AND. */
export function FilterMenu({ all, cfg, update }: { all: Col[]; cfg: ViewConfig; update(p: Partial<ViewConfig>): void }) {
  const [open, setOpen] = useState(false);
  const usable = all.filter((c) => c.kind !== 'cover');
  const add = (key: string) => {
    const col = usable.find((c) => c.key === key)!;
    const op = opsFor(col.kind)[0].op;
    update({ filters: [...cfg.filters, { id: uid(), key, op, value: col.kind === 'status' ? 'reading' : col.kind === 'boolean' ? 'true' : '' }] });
    setOpen(false);
  };
  return (
    <span style={{ position: 'relative' }}>
      <button type="button" className="btn" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="filter" size={13} /><span className="hide-phone">Filter</span>{cfg.filters.length > 0 && <b>{cfg.filters.length}</b>}</button>
      <Popover open={open} onClose={() => setOpen(false)} style={{ right: 0, top: 34, width: 220, maxHeight: '60vh', overflowY: 'auto' }}>
        <div className="section-label" style={{ paddingTop: 2 }}>Filter by</div>
        {usable.map((c) => <button key={c.key} type="button" className="opt-btn" onClick={() => add(c.key)}>{c.label}</button>)}
      </Popover>
    </span>
  );
}

export function FilterChips({ all, cfg, update }: { all: Col[]; cfg: ViewConfig; update(p: Partial<ViewConfig>): void }) {
  const { data } = useStore();
  if (!cfg.filters.length) return null;
  const byKey = new Map(all.map((c) => [c.key, c]));
  const set = (f: Filter, p: Partial<Filter>) => update({ filters: cfg.filters.map((x) => (x.id === f.id ? { ...x, ...p } : x)) });
  return (
    <div className="filters-row">
      {cfg.filters.map((f) => {
        const col = byKey.get(f.key);
        if (!col) return null;
        const ops = opsFor(col.kind);
        const needs = f.op !== 'empty' && f.op !== 'not_empty';
        const input = (val: string, onV: (v: string) => void, label: string) => {
          if (col.kind === 'status') return <select className="input" style={{ height: 24 }} value={val} aria-label={label} onChange={(e) => onV(e.target.value)}>{Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>;
          if (col.kind === 'tags' || col.kind === 'lists') {
            const opts = col.kind === 'tags' ? data.bk_tags : data.bk_lists;
            return <select className="input" style={{ height: 24 }} value={val} aria-label={label} onChange={(e) => onV(e.target.value)}><option value="">Choose…</option>{opts.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>;
          }
          if (col.kind === 'boolean') return <select className="input" style={{ height: 24 }} value={val} aria-label={label} onChange={(e) => onV(e.target.value)}><option value="true">Yes</option><option value="false">No</option></select>;
          if (col.kind === 'rating') return <Stars value={Number(val) || null} onChange={(v) => onV(v ? String(v) : '')} />;
          if (col.kind === 'select' && col.options?.length) return <select className="input" style={{ height: 24 }} value={val} aria-label={label} onChange={(e) => onV(e.target.value)}><option value="">Choose…</option>{col.options.map((o) => <option key={o} value={o.toLowerCase()}>{o}</option>)}</select>;
          return <input className="input" style={{ height: 24, width: col.kind === 'text' ? 130 : 92 }} type={col.kind === 'date' ? 'date' : 'text'} value={val} aria-label={label} placeholder={col.kind === 'year' ? '1980 or 750 BC' : ''} onChange={(e) => onV(e.target.value)} />;
        };
        return (
          <span key={f.id} className="row panel" style={{ padding: '3px 4px 3px 8px', gap: 6, borderRadius: 8 }}>
            <b style={{ fontSize: 12 }}>{col.label}</b>
            <select className="input" style={{ height: 24 }} value={f.op} aria-label="Condition" onChange={(e) => set(f, { op: e.target.value as Op })}>
              {ops.map((o) => <option key={o.op} value={o.op}>{o.label}</option>)}
            </select>
            {needs && input(f.value, (v) => set(f, { value: v }), 'Value')}
            {needs && f.op === 'between' && <><span className="faint">and</span>{input(f.value2 ?? '', (v) => set(f, { value2: v }), 'Second value')}</>}
            <button type="button" className="icon-btn ghost" style={{ width: 24, height: 24 }} aria-label="Remove filter" onClick={() => update({ filters: cfg.filters.filter((x) => x.id !== f.id) })}><Icon name="x" size={12} /></button>
          </span>
        );
      })}
      <button type="button" className="btn ghost" onClick={() => update({ filters: [] })}>Clear all</button>
    </div>
  );
}

/** Change many books at once. */
export function BulkBar({ ids, clear }: { ids: string[]; clear(): void }) {
  const { data } = useStore();
  const ops = useOps();
  const [menu, setMenu] = useState<null | 'status' | 'rating' | 'tag' | 'list' | 'rec'>(null);
  const [rec, setRec] = useState('');
  const n = ids.length;
  const nb = n === 1 ? '1 book' : `${n} books`;
  const tags = [...data.bk_tags].sort((a, b) => a.name.localeCompare(b.name));
  const lists = [...data.bk_lists].sort((a, b) => a.position - b.position);
  const close = () => setMenu(null);
  return (
    <div className="bulkbar" role="toolbar" aria-label="Change selected books">
      <span className="n">{n} selected</span>
      {(['status', 'rating', 'tag', 'list', 'rec'] as const).map((m) => (
        <span key={m} style={{ position: 'relative' }}>
          <button type="button" className="btn" onClick={() => setMenu(menu === m ? null : m)}>{{ status: 'Status', rating: 'Rating', tag: 'Tag', list: 'Add to list', rec: 'Recommended by' }[m]}</button>
          <Popover open={menu === m} onClose={close} style={{ bottom: 36, left: 0, maxHeight: '50vh', overflowY: 'auto' }}>
            {m === 'status' && Object.entries(STATUS_LABEL).map(([k, v]) => <button key={k} type="button" className="opt-btn" onClick={() => { void ops.editBooks(ids, { status: k as Status }, `Status set to ${v} on ${nb}`); close(); }}>{v}</button>)}
            {m === 'rating' && <div style={{ padding: 6 }}><Stars size={20} value={null} onChange={(v) => { void ops.editBooks(ids, { rating: v }, v ? `Rated ${nb} ${v} star${v > 1 ? 's' : ''}` : `Rating cleared on ${nb}`); close(); }} /><button type="button" className="opt-btn" onClick={() => { void ops.editBooks(ids, { rating: null }, `Rating cleared on ${nb}`); close(); }}>Clear rating</button></div>}
            {m === 'tag' && <>
              {tags.map((t) => (
                <div key={t.id} className="row" style={{ gap: 2 }}>
                  <button type="button" className="opt-btn" style={{ flex: 1 }} onClick={() => { void ops.tagBooks(t.id, ids, true); close(); }}>+ {t.name}</button>
                  <button type="button" className="icon-btn ghost" style={{ width: 26, height: 26 }} aria-label={`Remove ${t.name}`} onClick={() => { void ops.tagBooks(t.id, ids, false); close(); }}><Icon name="x" size={12} /></button>
                </div>
              ))}
              {!tags.length && <span className="faint" style={{ padding: 8, display: 'block' }}>Make a tag in the sidebar first</span>}
            </>}
            {m === 'list' && <>{lists.map((l) => <button key={l.id} type="button" className="opt-btn" onClick={() => { void ops.listBooks(l.id, ids, true); close(); }}>{l.name}</button>)}{!lists.length && <span className="faint" style={{ padding: 8, display: 'block' }}>Make a list in the sidebar first</span>}</>}
            {m === 'rec' && <div className="row" style={{ padding: 4 }}><input className="input" autoFocus value={rec} onChange={(e) => setRec(e.target.value)} placeholder="Modern Wisdom" onKeyDown={(e) => { if (e.key === 'Enter') { void ops.editBooks(ids, { recommended_by: rec.trim() || null }, `Recommended by set on ${nb}`); close(); } }} /><button type="button" className="btn primary" onClick={() => { void ops.editBooks(ids, { recommended_by: rec.trim() || null }, `Recommended by set on ${nb}`); close(); }}>Set</button></div>}
          </Popover>
        </span>
      ))}
      <button type="button" className="btn danger" onClick={() => { if (confirm(`Delete ${nb} from your library?`)) { void ops.deleteBooks(ids); clear(); } }}><Icon name="trash" size={13} /></button>
      <button type="button" className="icon-btn ghost" aria-label="Clear selection" onClick={clear}><Icon name="x" /></button>
    </div>
  );
}

export function AddBook({ onDone }: { onDone(id: string | null): void }) {
  const ops = useOps();
  const [title, setTitle] = useState('');
  const [authors, setAuthors] = useState('');
  const [year, setYear] = useState('');
  const [status, setStatus] = useState<Status>('unread');
  const [online, setOnline] = useState(true);
  const save = async () => {
    if (!title.trim()) return;
    const y = year.trim() ? (/bc/i.test(year) ? -parseInt(year, 10) : parseInt(year, 10)) : null;
    const b = await ops.addBook({ title, authors: authors.split(','), year: Number.isFinite(y) ? y : null, status });
    onDone(b.id);
  };
  return (
    <Modal title="Add a book" onClose={() => onDone(null)}>
      <div className="seg" style={{ alignSelf: 'flex-start' }}>
        <button type="button" className={`btn${online ? ' on' : ''}`} onClick={() => setOnline(true)}>Search online</button>
        <button type="button" className={`btn${online ? '' : ' on'}`} onClick={() => setOnline(false)}>By hand</button>
      </div>
      {online ? <SearchAdd onDone={onDone} /> : <>
      <label className="field"><span className="label">Title</span><input className="input" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void save(); }} /></label>
      <label className="field"><span className="label">Author(s), comma-separated</span><input className="input" value={authors} onChange={(e) => setAuthors(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void save(); }} /></label>
      <div className="field-row">
        <label className="field"><span className="label">Year</span><input className="input" value={year} placeholder="1989 or 750 BC" onChange={(e) => setYear(e.target.value)} /></label>
        <label className="field"><span className="label">Status</span><select className="input" value={status} onChange={(e) => setStatus(e.target.value as Status)}>{Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      </div>
      <div className="row"><span className="spacer" /><button type="button" className="btn ghost" onClick={() => onDone(null)}>Cancel</button><button type="button" className="btn primary" disabled={!title.trim()} onClick={() => void save()}>Add book</button></div>
      </>}
    </Modal>
  );
}
