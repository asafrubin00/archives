import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useWindowVirtualizer } from '@tanstack/react-virtual';
import { Fragment, memo, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import type { Col, SortKey } from '../lib/columns';
import { yearLabel } from '../lib/dates';
import { editText, parseEdit } from '../lib/editValue';
import { useOps } from '../lib/ops';
import { useStore, type Indexes } from '../lib/store';
import { STATUS_COLOR, STATUS_LABEL, type Book, type Status } from '../lib/types';
import { Cover, Icon, Stars, useMedia } from './ui';

export interface TableProps {
  books: Book[];
  cols: Col[];
  widths: Record<string, number>;
  sort: SortKey[];
  onSort(key: string, add: boolean): void;
  onResize(key: string, w: number): void;
  openId: string | null;
  onOpen(id: string): void;
  picks: Set<string>;
  setPicks(s: Set<string>): void;
  /** When set, rows can be dragged into a new order (ranked lists). */
  onReorder?(ids: string[]): void;
}

const ROW = 34;

/** Where the list starts on the page, so the window-scrolled virtual list renders the right rows. */
function useScrollMargin(): [React.RefObject<HTMLDivElement>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [m, setM] = useState(0);
  useLayoutEffect(() => {
    const measure = () => { if (ref.current) setM(Math.round(ref.current.getBoundingClientRect().top + window.scrollY)); };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(document.body);
    return () => ro.disconnect();
  }, []);
  return [ref, m];
}

function Cell({ b, col, ix, w, grow, editing, startEdit, stopEdit, onOpen }: {
  b: Book; col: Col; ix: Indexes; w: number; grow?: boolean; editing: boolean; startEdit(): void; stopEdit(next?: 'next'): void; onOpen(): void;
}) {
  const ops = useOps();
  const { say } = useStore();
  const [draft, setDraft] = useState('');
  useLayoutEffect(() => { if (editing) setDraft(editText(b, col)); }, [editing, b, col]);
  const style: CSSProperties = grow ? { flex: `1 0 ${w}px`, minWidth: 0 } : { width: w };
  const save = (next?: 'next') => {
    const r = parseEdit(b, col, draft);
    if ('error' in r) { say(r.error, { error: true }); return; }
    if (editText(b, col) !== draft.trim()) void ops.editBooks([b.id], r.patch, `${col.label} changed`);
    stopEdit(next);
  };

  if (editing && col.edit) {
    if (col.kind === 'status') {
      return (
        <div className="td" style={style}>
          <select className="input" autoFocus value={b.status} aria-label="Status"
            onChange={(e) => { void ops.editBooks([b.id], { status: e.target.value as Status }, 'Status changed'); stopEdit(); }}
            onBlur={() => stopEdit()} onKeyDown={(e) => { if (e.key === 'Escape') stopEdit(); }}>
            {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
      );
    }
    return (
      <div className="td" style={style}>
        <input className="input" autoFocus value={draft} aria-label={col.label} onChange={(e) => setDraft(e.target.value)}
          onBlur={() => save()} onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); save(); }
            if (e.key === 'Escape') { e.preventDefault(); stopEdit(); }
            if (e.key === 'Tab') { e.preventDefault(); save('next'); }
          }} />
      </div>
    );
  }

  switch (col.kind) {
    case 'cover':
      return <div className="td" style={{ ...style, padding: '0 8px' }}><button type="button" onClick={onOpen} aria-label={`Open ${b.title}`} style={{ all: 'unset', cursor: 'pointer' }}><Cover book={b} w={20} h={30} /></button></div>;
    case 'rating':
      return <div className="td" style={style}><Stars value={b.rating} onChange={(v) => void ops.editBooks([b.id], { rating: v }, v ? `Rated ${v} star${v > 1 ? 's' : ''}` : 'Rating cleared')} /></div>;
    case 'progress':
      return (
        <div className="td edit" style={{ ...style, gap: 6 }} onClick={startEdit}>
          <span className="bar"><span style={{ width: `${b.progress}%` }} /></span>
          <span className="num faint" style={{ width: 32, textAlign: 'right', fontSize: 12 }}>{b.progress ? `${Math.round(b.progress)}%` : '—'}</span>
        </div>
      );
    case 'status':
      return <div className="td edit" style={{ ...style, gap: 6 }} onClick={startEdit}><span className="dot" style={{ background: STATUS_COLOR[b.status] }} />{STATUS_LABEL[b.status]}</div>;
    case 'tags': {
      return <div className="td" style={style} onClick={onOpen}><span className="clip"><TagChips ids={ix.tagsByBook.get(b.id) ?? []} /></span></div>;
    }
    case 'lists':
      return <div className="td" style={style} onClick={onOpen}><span className="clip"><ListNames ids={ix.listsByBook.get(b.id) ?? []} /></span></div>;
    default: break;
  }
  if (col.key === 'title') {
    return <div className="td" style={style}><span className="clip title-link" role="link" tabIndex={0} onClick={onOpen} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(); }} title={b.subtitle ? `${b.title}: ${b.subtitle}` : b.title}>{b.title}</span></div>;
  }
  if (col.key === 'author') {
    const as = ix.authorsByBook.get(b.id) ?? [];
    return (
      <div className="td" style={style}>
        <span className="clip">{as.length ? as.map((a, i) => <Fragment key={a.id}>{i > 0 && ', '}<Link className="alink" to={`/author/${a.id}`}>{a.name}</Link></Fragment>) : <span className="faint">—</span>}</span>
      </div>
    );
  }
  const text = col.text ? col.text(b, ix) : String(col.get(b, ix) ?? '');
  const quiet = col.kind === 'date' || col.kind === 'year' || col.kind === 'number';
  return (
    <div className={`td${col.edit ? ' edit' : ''}${quiet ? ' num' : ''}`} style={{ ...style, color: quiet ? 'var(--muted)' : undefined }} onClick={col.edit ? startEdit : undefined}>
      <span className="clip">{text || <span className="faint">—</span>}</span>
    </div>
  );
}

function TagChips({ ids }: { ids: string[] }) {
  const { data } = useStore();
  const byId = new Map(data.bk_tags.map((t) => [t.id, t]));
  return <>{ids.map((id) => byId.get(id)).filter(Boolean).map((t) => <span key={t!.id} className="tagchip">{t!.color && <span className="dot" style={{ background: t!.color, marginRight: 4, width: 6, height: 6 }} />}{t!.name}</span>)}</>;
}
function ListNames({ ids }: { ids: string[] }) {
  const { data } = useStore();
  const byId = new Map(data.bk_lists.map((l) => [l.id, l.name]));
  return <span className="muted">{ids.map((id) => byId.get(id)).filter(Boolean).join(', ')}</span>;
}

const Row = memo(function Row({ b, cols, widths, ix, picked, open, editKey, setEditKey, onOpen, onPick, rank, style, dragProps }: {
  b: Book; cols: Col[]; widths: Record<string, number>; ix: Indexes; picked: boolean; open: boolean; editKey: string | null;
  setEditKey(k: string | null): void; onOpen(): void; onPick(e: React.MouseEvent | React.ChangeEvent): void; rank?: number; style: CSSProperties;
  dragProps?: Record<string, unknown>;
}) {
  const editable = cols.filter((c) => c.edit && c.kind !== 'rating');
  return (
    <div className={`tr${open ? ' sel' : ''}${picked ? ' picked' : ''}`} style={style} role="row">
      <div className="td check" onClick={(e) => { e.stopPropagation(); onPick(e); }}>
        <input type="checkbox" checked={picked} aria-label={`Select ${b.title}`} onChange={() => undefined} />
      </div>
      {rank !== undefined && <div className="td num faint" style={{ width: 40, gap: 4 }}><span className="drag" {...dragProps} aria-label="Drag to reorder"><Icon name="grip" size={13} /></span>{rank}</div>}
      {cols.map((c) => (
        <Cell key={c.key} b={b} col={c} ix={ix} w={widths[c.key] ?? c.width} grow={c.key === 'title'} editing={editKey === c.key}
          startEdit={() => setEditKey(c.key)} onOpen={onOpen}
          stopEdit={(next) => {
            if (next === 'next') { const i = editable.findIndex((x) => x.key === c.key); setEditKey(editable[i + 1]?.key ?? null); }
            else setEditKey(null);
          }} />
      ))}
    </div>
  );
});

function SortableRow(props: Omit<Parameters<typeof Row>[0], 'style' | 'dragProps'> & { top: number }) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: props.b.id });
  return (
    <div ref={setNodeRef} style={{ position: 'absolute', left: 0, right: 0, top: props.top, transform: CSS.Transform.toString(transform), transition, zIndex: transform ? 2 : undefined }}>
      <Row {...props} style={{ position: 'relative', left: 0, right: 0 }} dragProps={{ ...attributes, ...listeners }} />
    </div>
  );
}

/** Phone: one compact two-line row per book (cover, title, then author · year · status). */
function PhoneRows({ books, onOpen, ix }: { books: Book[]; onOpen(id: string): void; ix: Indexes }) {
  const [ref, margin] = useScrollMargin();
  const v = useWindowVirtualizer({ count: books.length, estimateSize: () => 52, overscan: 10, scrollMargin: margin });
  return (
    <div ref={ref} className="tbody" style={{ height: v.getTotalSize() }}>
      {v.getVirtualItems().map((it) => {
        const b = books[it.index];
        const a = ix.authorsByBook.get(b.id)?.map((x) => x.name).join(', ');
        return (
          <button key={b.id} type="button" className="tr" onClick={() => onOpen(b.id)} style={{ top: it.start - margin, height: 52, position: 'absolute', left: 6, right: 6, border: 0, background: 'transparent', color: 'inherit', textAlign: 'left', alignItems: 'center', gap: 10, padding: '0 6px', cursor: 'pointer', borderBottom: '1px solid var(--line-soft)' }}>
            <Cover book={b} w={26} h={39} />
            <span style={{ minWidth: 0, flex: 1 }}>
              <span style={{ display: 'block', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.title}</span>
              <span className="muted" style={{ display: 'flex', gap: 6, fontSize: 12, alignItems: 'center', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{a || '—'}</span>{b.pub_year !== null && <>· {yearLabel(b.pub_year, b.pub_year_approx)}</>}
                · <span className="dot" style={{ background: STATUS_COLOR[b.status] }} />{STATUS_LABEL[b.status]}
                {b.rating ? <span style={{ color: 'var(--accent)' }}>{'★'.repeat(b.rating)}</span> : null}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function BookTable(p: TableProps) {
  const { ix } = useStore();
  const phone = useMedia('(max-width: 600px)');
  const [edit, setEdit] = useState<{ id: string; key: string } | null>(null);
  const lastPick = useRef<number | null>(null);
  const [bodyRef, margin] = useScrollMargin();
  const v = useWindowVirtualizer({ count: p.books.length, estimateSize: () => ROW, overscan: 16, scrollMargin: margin });
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const ids = p.books.map((b) => b.id);

  if (phone) return <PhoneRows books={p.books} onOpen={p.onOpen} ix={ix} />;

  const pick = (i: number, e: React.MouseEvent | React.ChangeEvent) => {
    const next = new Set(p.picks);
    const id = p.books[i].id;
    if ('shiftKey' in e && e.shiftKey && lastPick.current !== null) {
      const [a, z] = [Math.min(lastPick.current, i), Math.max(lastPick.current, i)];
      for (let k = a; k <= z; k++) next.add(p.books[k].id);
    } else if (next.has(id)) next.delete(id); else next.add(id);
    lastPick.current = i;
    p.setPicks(next);
  };

  const width = 26 + (p.onReorder ? 40 : 0) + p.cols.reduce((s, c) => s + (p.widths[c.key] ?? c.width), 0) + 12;
  const rowProps = (b: Book, i: number) => ({
    b, cols: p.cols, widths: p.widths, ix, picked: p.picks.has(b.id), open: p.openId === b.id,
    editKey: edit?.id === b.id ? edit.key : null,
    setEditKey: (k: string | null) => setEdit(k ? { id: b.id, key: k } : null),
    onOpen: () => p.onOpen(b.id), onPick: (e: React.MouseEvent | React.ChangeEvent) => pick(i, e),
    rank: p.onReorder ? i + 1 : undefined,
  });
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id || !p.onReorder) return;
    p.onReorder(arrayMove(ids, ids.indexOf(String(e.active.id)), ids.indexOf(String(e.over.id))));
  };

  return (
    <div className={`table${p.picks.size ? ' has-picks' : ''}`} role="table" aria-rowcount={p.books.length} style={{ minWidth: width }}>
      <div className="thead" role="row">
        <div className="th check">
          <input type="checkbox" aria-label="Select all" style={{ opacity: 1, accentColor: 'var(--accent)' }} checked={p.picks.size > 0 && p.picks.size === p.books.length}
            onChange={() => p.setPicks(p.picks.size === p.books.length ? new Set() : new Set(ids))} />
        </div>
        {p.onReorder && <div className="th" style={{ width: 40 }}>#</div>}
        {p.cols.map((c) => {
          const s = p.sort.findIndex((x) => x.key === c.key);
          const w = p.widths[c.key] ?? c.width;
          return (
            <div key={c.key} className={`th${s >= 0 ? ' sorted' : ''}`} style={c.key === 'title' ? { flex: `1 0 ${w}px` } : { width: w }} role="columnheader" aria-sort={s === 0 ? (p.sort[0].dir > 0 ? 'ascending' : 'descending') : undefined}>
              {c.kind !== 'cover' && <button type="button" onClick={(e) => p.onSort(c.key, e.shiftKey)} title="Click to sort · shift-click to add a second sort">{c.label}{s >= 0 && ` ${p.sort[s].dir > 0 ? '↑' : '↓'}${p.sort.length > 1 ? s + 1 : ''}`}</button>}
              <span className="grip" aria-hidden="true" onPointerDown={(e) => {
                e.preventDefault();
                const x0 = e.clientX;
                const move = (ev: PointerEvent) => p.onResize(c.key, Math.max(40, Math.round(w + ev.clientX - x0)));
                const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
                window.addEventListener('pointermove', move);
                window.addEventListener('pointerup', up);
              }} />
            </div>
          );
        })}
      </div>
      {p.onReorder ? (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            <div className="tbody" style={{ height: p.books.length * ROW }}>
              {p.books.map((b, i) => <SortableRow key={b.id} {...rowProps(b, i)} top={i * ROW} />)}
            </div>
          </SortableContext>
        </DndContext>
      ) : (
        <div ref={bodyRef} className="tbody" style={{ height: v.getTotalSize() }}>
          {v.getVirtualItems().map((it) => <Row key={p.books[it.index].id} {...rowProps(p.books[it.index], it.index)} style={{ top: it.start - margin }} />)}
        </div>
      )}
      {!p.books.length && <div className="empty">No books here yet.</div>}
    </div>
  );
}
