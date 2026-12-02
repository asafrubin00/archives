import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useMemo, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useOps } from '../lib/ops';
import { useStore } from '../lib/store';
import { STATUSES, STATUS_COLOR, STATUS_LABEL, type List, type Tag } from '../lib/types';
import { useSavedViews } from '../lib/views';
import { useShell } from './Shell';
import { Icon, Popover, TAG_COLOURS } from './ui';

function NameInput({ initial, onDone }: { initial: string; onDone: (v: string | null) => void }) {
  const [v, setV] = useState(initial);
  return (
    <input className="input" autoFocus value={v} style={{ height: 26 }} aria-label="Name"
      onChange={(e) => setV(e.target.value)}
      onBlur={() => onDone(v.trim() || null)}
      onKeyDown={(e) => { if (e.key === 'Enter') onDone(v.trim() || null); if (e.key === 'Escape') onDone(null); }} />
  );
}

function ListRow({ list, count }: { list: List; count: number }) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: list.id });
  const ops = useOps();
  const [editing, setEditing] = useState(false);
  const [menu, setMenu] = useState(false);
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition, position: 'relative' }} className="row" >
      {editing
        ? <NameInput initial={list.name} onDone={(v) => { setEditing(false); if (v && v !== list.name) void ops.updateList(list, { name: v }, `Renamed list to “${v}”`); }} />
        : (
          <NavLink to={`/list/${list.id}`} className={({ isActive }) => `side-item${isActive ? ' active' : ''}`} onDoubleClick={(e) => { e.preventDefault(); setEditing(true); }}
            onContextMenu={(e) => { e.preventDefault(); setMenu(true); }}>
            <span className="drag" {...attributes} {...listeners} aria-label="Drag to reorder"><Icon name="list" size={13} /></span>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{list.name}</span>
            <span className="count">{count}</span>
          </NavLink>
        )}
      <Popover open={menu} onClose={() => setMenu(false)} style={{ left: 20, top: 26 }}>
        <button type="button" className="opt-btn" onClick={() => { setMenu(false); setEditing(true); }}>Rename</button>
        <button type="button" className="opt-btn" style={{ color: 'var(--danger)' }} onClick={() => { setMenu(false); if (confirm(`Delete the list “${list.name}”? The books stay in your library.`)) void ops.deleteList(list); }}>Delete list</button>
      </Popover>
    </div>
  );
}

function TagChip({ tag, count }: { tag: Tag; count: number }) {
  const ops = useOps();
  const nav = useNavigate();
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState(false);
  if (editing) return <NameInput initial={tag.name} onDone={(v) => { setEditing(false); if (v && v !== tag.name) void ops.updateTag(tag, { name: v }, `Renamed tag to “${v}”`); }} />;
  return (
    <span style={{ position: 'relative' }}>
      <button type="button" className="chip" onClick={() => nav(`/tag/${tag.id}`)} onContextMenu={(e) => { e.preventDefault(); setMenu(true); }} onDoubleClick={() => setEditing(true)} title={`${count} books · right-click to edit`}>
        {tag.color && <span className="dot" style={{ background: tag.color }} />}{tag.name}
      </button>
      <Popover open={menu} onClose={() => setMenu(false)} style={{ left: 0, top: 26 }}>
        <div className="row" style={{ padding: 4, gap: 4 }}>
          {TAG_COLOURS.map((c) => <button key={c} type="button" aria-label={`Colour ${c}`} onClick={() => { void ops.updateTag(tag, { color: c }, 'Tag colour changed'); setMenu(false); }} style={{ width: 18, height: 18, borderRadius: 9, border: tag.color === c ? '2px solid var(--text)' : 0, background: c, cursor: 'pointer' }} />)}
        </div>
        <hr />
        <button type="button" className="opt-btn" onClick={() => { setMenu(false); setEditing(true); }}>Rename</button>
        <button type="button" className="opt-btn" style={{ color: 'var(--danger)' }} onClick={() => { setMenu(false); if (confirm(`Delete the tag “${tag.name}”? It comes off ${count} books.`)) void ops.deleteTag(tag); }}>Delete tag</button>
      </Popover>
    </span>
  );
}

export function Sidebar() {
  const { data, ix } = useStore();
  const ops = useOps();
  const { sideOpen, setSideOpen } = useShell();
  const [views] = useSavedViews();
  const [newList, setNewList] = useState(false);
  const [newTag, setNewTag] = useState(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const b of data.bk_books) c[b.status] = (c[b.status] ?? 0) + 1;
    return c;
  }, [data.bk_books]);
  const lists = [...data.bk_lists].sort((a, b) => a.position - b.position);
  const toCheck = data.bk_cache.filter((r) => r.source === 'review' || r.source === 'wdlog').length;
  const tags = [...data.bk_tags].sort((a, b) => a.name.localeCompare(b.name));
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const ids = lists.map((l) => l.id);
    void ops.reorderLists(arrayMove(ids, ids.indexOf(String(e.active.id)), ids.indexOf(String(e.over.id))));
  };
  const item = ({ isActive }: { isActive: boolean }) => `side-item${isActive ? ' active' : ''}`;

  return (
    <>
      <div className={`scrim${sideOpen ? ' show' : ''}`} onClick={() => setSideOpen(false)} />
      <aside className={`sidebar${sideOpen ? ' open' : ''}`} aria-label="Library sections">
        <div className="side-group">
          <div className="section-label">Status</div>
          <NavLink to="/library" end className={item}><span className="dot" style={{ background: 'var(--muted)' }} />All<span className="count">{data.bk_books.length.toLocaleString('en-GB')}</span></NavLink>
          {STATUSES.map((s) => (
            <NavLink key={s} to={`/library/status/${s}`} className={item}><span className="dot" style={{ background: STATUS_COLOR[s] }} />{STATUS_LABEL[s]}<span className="count">{(counts[s] ?? 0).toLocaleString('en-GB')}</span></NavLink>
          ))}
        </div>
        {toCheck > 0 && (
          <div className="side-group">
            <NavLink to="/review" className={item}><span className="dot" style={{ background: 'var(--accent)' }} />To check<span className="count">{toCheck}</span></NavLink>
          </div>
        )}
        {views.length > 0 && (
          <div className="side-group">
            <div className="section-label">Saved views</div>
            {views.map((v) => <NavLink key={v.id} to={`/view/${v.id}`} className={item}><Icon name="filter" size={13} />{v.name}</NavLink>)}
          </div>
        )}
        <div className="side-group">
          <div className="section-label">Lists<button type="button" className="add-btn" aria-label="New list" onClick={() => setNewList(true)}><Icon name="plus" size={13} /></button></div>
          {newList && <NameInput initial="" onDone={(v) => { setNewList(false); if (v) void ops.createList(v); }} />}
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={lists.map((l) => l.id)} strategy={verticalListSortingStrategy}>
              {lists.map((l) => <ListRow key={l.id} list={l} count={ix.itemsByList.get(l.id)?.length ?? 0} />)}
            </SortableContext>
          </DndContext>
          {!lists.length && !newList && <span className="faint" style={{ padding: '2px 8px', fontSize: 12 }}>No lists yet</span>}
        </div>
        <div className="side-group">
          <div className="section-label">Tags<button type="button" className="add-btn" aria-label="New tag" onClick={() => setNewTag(true)}><Icon name="plus" size={13} /></button></div>
          {newTag && <div style={{ padding: '0 6px 4px' }}><NameInput initial="" onDone={(v) => { setNewTag(false); if (v) void ops.createTag(v, TAG_COLOURS[data.bk_tags.length % TAG_COLOURS.length]); }} /></div>}
          <div className="chipset">
            {tags.map((t) => <TagChip key={t.id} tag={t} count={ix.booksByTag.get(t.id)?.length ?? 0} />)}
            {!tags.length && !newTag && <span className="faint" style={{ padding: '2px 2px', fontSize: 12 }}>No tags yet</span>}
          </div>
        </div>
      </aside>
    </>
  );
}
