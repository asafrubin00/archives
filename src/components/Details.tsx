import { EpubControls } from './Epub';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { isEdited } from '../lib/books';
import { BUILTIN, YEAR_SOURCE, customCols, type Col } from '../lib/columns';
import { dateLabel } from '../lib/dates';
import { editText, parseEdit } from '../lib/editValue';
import { useOps } from '../lib/ops';
import { useStore } from '../lib/store';
import { STATUS_LABEL, type Book, type Status } from '../lib/types';
import { CoverPicker, LookupModal } from './Lookup';
import { Cover, Icon, Stars } from './ui';

const colOf = (key: string) => BUILTIN.find((c) => c.key === key)!;

/** A field that saves when you leave it or press Enter, with "Edited · Revert" when it differs from the import. */
function TextField({ b, col, label, multiline, placeholder }: { b: Book; col: Col; label?: string; multiline?: boolean; placeholder?: string }) {
  const ops = useOps();
  const { say } = useStore();
  const cur = editText(b, col);
  const [v, setV] = useState(cur);
  useEffect(() => setV(cur), [cur]);
  const field = col.edit!;
  const edited = !field.startsWith('custom.') && isEdited(b, field, (b as unknown as Record<string, unknown>)[field]);
  const save = () => {
    if (v.trim() === cur) return;
    const r = parseEdit(b, col, v);
    if ('error' in r) { say(r.error, { error: true }); setV(cur); return; }
    void ops.editBooks([b.id], r.patch, `${label ?? col.label} changed`);
  };
  const props = {
    className: 'input', value: v, placeholder, 'aria-label': label ?? col.label,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV(e.target.value),
    onBlur: save,
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' && !multiline) (e.target as HTMLElement).blur(); if (e.key === 'Escape') { setV(cur); (e.target as HTMLElement).blur(); } },
  };
  return (
    <label className="field">
      <span className="label">{label ?? col.label}{edited && <button type="button" className="revert" onClick={(e) => { e.preventDefault(); void ops.revertField(b, field); }}>Edited · Revert</button>}</span>
      {multiline ? <textarea rows={4} {...props} /> : <input type="text" {...props} />}
    </label>
  );
}

function AuthorsField({ b }: { b: Book }) {
  const { ix } = useStore();
  const ops = useOps();
  const cur = (ix.authorsByBook.get(b.id) ?? []).map((a) => a.name).join(', ');
  const [v, setV] = useState(cur);
  useEffect(() => setV(cur), [cur]);
  return (
    <label className="field">
      <span className="label">Authors <span className="faint" style={{ fontWeight: 400 }}>comma-separated</span></span>
      <input className="input" value={v} onChange={(e) => setV(e.target.value)} aria-label="Authors"
        onBlur={() => { if (v.trim() !== cur) void ops.setAuthors(b.id, v.split(',')); }}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLElement).blur(); }} />
    </label>
  );
}

function SeriesField({ b }: { b: Book }) {
  const { ix } = useStore();
  const ops = useOps();
  const curName = b.series_id ? ix.series.get(b.series_id)?.name ?? '' : '';
  const curIdx = b.series_index !== null ? String(b.series_index) : '';
  const [name, setName] = useState(curName);
  const [idx, setIdx] = useState(curIdx);
  useEffect(() => { setName(curName); setIdx(curIdx); }, [curName, curIdx]);
  const save = () => {
    if (name.trim() === curName && idx.trim() === curIdx) return;
    const n = idx.trim() ? Number(idx) : null;
    void ops.setSeries(b.id, name, Number.isFinite(n as number) ? n : null);
  };
  return (
    <div className="field-row" style={{ gridTemplateColumns: 'minmax(0, 1fr) 64px' }}>
      <label className="field"><span className="label">Series</span>
        <input className="input" list="all-series" value={name} onChange={(e) => setName(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLElement).blur(); }} />
        <datalist id="all-series">{[...ix.series.values()].map((x) => <option key={x.id} value={x.name} />)}</datalist>
      </label>
      <label className="field"><span className="label">No.</span><input className="input" value={idx} inputMode="decimal" onChange={(e) => setIdx(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLElement).blur(); }} /></label>
    </div>
  );
}

function TagsField({ b }: { b: Book }) {
  const { data, ix } = useStore();
  const ops = useOps();
  const [adding, setAdding] = useState('');
  const mine = new Set(ix.tagsByBook.get(b.id) ?? []);
  const tags = [...data.bk_tags].sort((x, y) => x.name.localeCompare(y.name));
  const add = async () => {
    const name = adding.trim();
    if (!name) return;
    const t = tags.find((x) => x.name.toLowerCase() === name.toLowerCase()) ?? await ops.createTag(name);
    await ops.tagBooks(t.id, [b.id], true);
    setAdding('');
  };
  return (
    <div className="field">
      <span className="label">Tags</span>
      <div className="row" style={{ flexWrap: 'wrap', gap: 4 }}>
        {tags.filter((t) => mine.has(t.id)).map((t) => (
          <button key={t.id} type="button" className="chip active" onClick={() => void ops.tagBooks(t.id, [b.id], false)} aria-label={`Remove tag ${t.name}`}>
            {t.color && <span className="dot" style={{ background: t.color }} />}{t.name}<Icon name="x" size={10} />
          </button>
        ))}
        <input className="input" list="all-tags" value={adding} placeholder="+ tag" style={{ height: 22, width: 90, fontSize: 11 }} aria-label="Add tag"
          onChange={(e) => setAdding(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void add(); }} onBlur={() => void add()} />
        <datalist id="all-tags">{tags.filter((t) => !mine.has(t.id)).map((t) => <option key={t.id} value={t.name} />)}</datalist>
      </div>
    </div>
  );
}

function ListsField({ b }: { b: Book }) {
  const { data, ix } = useStore();
  const ops = useOps();
  const mine = new Set(ix.listsByBook.get(b.id) ?? []);
  const lists = [...data.bk_lists].sort((x, y) => x.position - y.position);
  return (
    <div className="field">
      <span className="label">Lists</span>
      <div className="row" style={{ flexWrap: 'wrap', gap: 4 }}>
        {lists.filter((l) => mine.has(l.id)).map((l) => (
          <button key={l.id} type="button" className="chip active" onClick={() => void ops.listBooks(l.id, [b.id], false)} aria-label={`Remove from ${l.name}`}>{l.name}<Icon name="x" size={10} /></button>
        ))}
        {lists.some((l) => !mine.has(l.id)) && (
          <select className="input" value="" style={{ height: 22, fontSize: 11, width: 110 }} aria-label="Add to list" onChange={(e) => { if (e.target.value) void ops.listBooks(e.target.value, [b.id], true); }}>
            <option value="">+ list</option>
            {lists.filter((l) => !mine.has(l.id)).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        )}
        {!lists.length && <span className="faint" style={{ fontSize: 12 }}>Make a list in the sidebar first</span>}
      </div>
    </div>
  );
}

export function DetailsBody({ b, onPage }: { b: Book; onPage?: boolean }) {
  const { data } = useStore();
  const ops = useOps();
  const [lookup, setLookup] = useState(false);
  const [coverPick, setCoverPick] = useState(false);
  const fields = customCols(data.bk_fields);
  const statusEdited = isEdited(b, 'status', b.status);
  return (
    <>
      <div className="row" style={{ alignItems: 'flex-end', gap: 12 }}>
        {!onPage && <Cover book={b} w={74} h={111} fontSize={11} />}
        <div style={onPage ? { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 } : { display: 'flex', flexDirection: 'column', gap: 4 }}>
          <button type="button" className="btn" onClick={() => setLookup(true)}>Look up online</button>
          <button type="button" className="btn" onClick={() => setCoverPick(true)}>Change cover</button>
          <EpubControls b={b} />
        </div>
      </div>
      <TextField b={b} col={colOf('title')} />
      <label className="field"><span className="label">Subtitle</span><SubtitleInput b={b} /></label>
      <AuthorsField b={b} />
      <div className="field-row">
        <TextField b={b} col={colOf('pub_date')} label="Date of publication" placeholder="16 May 1989" />
        <TextField b={b} col={colOf('pub_year')} label="Year" placeholder="1989 or 750 BC" />
      </div>
      {b.pub_year !== null && (
        <span className="faint" style={{ fontSize: 11, marginTop: -6 }}>
          Year from {YEAR_SOURCE[b.pub_year_source ?? ''] ?? 'unknown source'}{b.pub_year_source === 'you' ? ' (the lookups won’t change it)' : ''}
          {b.wikidata_id && <> · <a className="alink" href={`https://www.wikidata.org/wiki/${b.wikidata_id}`} target="_blank" rel="noreferrer">Wikidata</a></>}
        </span>
      )}
      <label className="row" style={{ gap: 6, fontSize: 12 }}>
        <input type="checkbox" checked={b.pub_year_approx} style={{ accentColor: 'var(--accent)' }} onChange={(e) => void ops.editBooks([b.id], { pub_year_approx: e.target.checked }, 'Approximate year changed')} />
        Approximate year (shows as “c.”)
      </label>
      <div className="field-row">
        <label className="field">
          <span className="label">Status{statusEdited && <button type="button" className="revert" onClick={(e) => { e.preventDefault(); void ops.revertField(b, 'status'); }}>Revert</button>}</span>
          <select className="input" value={b.status} onChange={(e) => void ops.editBooks([b.id], { status: e.target.value as Status }, 'Status changed')}>
            {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          {b.status_locked && <button type="button" className="revert" style={{ color: 'var(--faint)', fontWeight: 500 }} onClick={() => void ops.editBooks([b.id], { status_locked: false }, 'Status set by progress')}>Set by hand · let progress decide</button>}
        </label>
        <TextField b={b} col={colOf('progress')} label="% complete" />
      </div>
      <div className="field"><span className="label">Rating</span><Stars size={18} value={b.rating} onChange={(v) => void ops.editBooks([b.id], { rating: v }, v ? `Rated ${v} star${v > 1 ? 's' : ''}` : 'Rating cleared')} /></div>
      <div className="field-row">
        <TextField b={b} col={colOf('date_started')} />
        <TextField b={b} col={colOf('date_completed')} />
      </div>
      <SeriesField b={b} />
      <TagsField b={b} />
      <ListsField b={b} />
      <TextField b={b} col={colOf('recommended_by')} />
      <TextField b={b} col={colOf('genre')} />
      <div className="field-row">
        <TextField b={b} col={colOf('form')} placeholder="Fiction" />
        <TextField b={b} col={colOf('pages')} />
      </div>
      <div className="field-row">
        <TextField b={b} col={colOf('language')} />
        <TextField b={b} col={colOf('isbn13')} />
      </div>
      <TextField b={b} col={{ ...colOf('title'), key: 'description', label: 'Description', edit: 'description' }} multiline />
      {fields.map((f) => <TextField key={f.key} b={b} col={f} />)}
      <span className="faint" style={{ fontSize: 11 }}>
        Added {dateLabel(b.created_at.slice(0, 10))}{b.source === 'sheet' ? ' · imported from your spreadsheet' : ''}
      </span>
      {lookup && <LookupModal book={b} onClose={() => setLookup(false)} />}
      {coverPick && <CoverPicker book={b} onClose={() => setCoverPick(false)} />}
      <button type="button" className="btn danger ghost" style={{ alignSelf: 'flex-start' }} onClick={() => { if (confirm(`Delete “${b.title}” from your library?`)) void ops.deleteBooks([b.id]); }}><Icon name="trash" size={13} />Delete book</button>
    </>
  );
}

function SubtitleInput({ b }: { b: Book }) {
  const ops = useOps();
  const [v, setV] = useState(b.subtitle ?? '');
  useEffect(() => setV(b.subtitle ?? ''), [b.subtitle]);
  return <input className="input" value={v} aria-label="Subtitle" onChange={(e) => setV(e.target.value)}
    onBlur={() => { if ((b.subtitle ?? '') !== v.trim()) void ops.editBooks([b.id], { subtitle: v.trim() || null }, 'Subtitle changed'); }}
    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLElement).blur(); }} />;
}

export function DetailsPanel({ id, onClose }: { id: string; onClose(): void }) {
  const { ix } = useStore();
  const b = ix.books.get(id);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !(e.target as HTMLElement)?.closest?.('input,textarea,select')) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  if (!b) return null;
  return (
    <aside className="details" aria-label="Book details" key={id}>
      <div className="row">
        <span className="section-label" style={{ padding: 0 }}>Details</span>
        <span className="spacer" />
        <Link className="btn ghost" to={`/book/${b.id}`}>Open page</Link>
        <button type="button" className="btn" onClick={onClose}>Close</button>
      </div>
      <DetailsBody b={b} />
    </aside>
  );
}
