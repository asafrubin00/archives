import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Cover, Icon, Popover } from '../components/ui';
import { usePageState } from '../lib/nav';
import { byPosition, colourHex, COLOURS, download, QUOTE_HEX, readLink, toMarkdown, toText, type Colour } from '../lib/notes';
import { useStore } from '../lib/store';
import type { Annotation } from '../lib/types';
import { norm, now } from '../lib/util';
import { compare } from '../vendor/foliate/epubcfi.js';

type Kind = 'all' | 'highlight' | 'quote' | 'note' | 'pin';
const KINDS: [Kind, string][] = [['all', 'All'], ['highlight', 'Highlights'], ['quote', 'Quotes'], ['note', 'Notes'], ['pin', 'Pins']];

/** Every highlight, quote, note and pin across all your books. */
export function Notes() {
  const { data, ix } = useStore();
  const [q, setQ] = usePageState('q', '');
  const [kind, setKind] = usePageState<Kind>('kind', 'all');
  const [colour, setColour] = usePageState<Colour | null>('colour', null);
  const [bookId, setBookId] = usePageState<string>('book', '');
  const [group, setGroup] = usePageState<'book' | 'none'>('group', 'book');
  const [exp, setExp] = useState(false);
  const all = useMemo(() => data.bk_annotations.filter((a) => a.kind !== 'bookmark'), [data.bk_annotations]);
  const qn = norm(q);
  const shown = all.filter((a) => {
    if (kind === 'note' ? !(a.kind === 'note' || a.note) : kind !== 'all' && a.kind !== kind) return false;
    if (colour && (a.kind !== 'highlight' || (a.color ?? 'yellow') !== colour)) return false;
    if (bookId && a.book_id !== bookId) return false;
    if (qn) {
      const b = ix.books.get(a.book_id);
      const hay = norm([a.text, a.note, a.pin_label, a.chapter_label, b?.title, ...(ix.authorsByBook.get(a.book_id) ?? []).map((x) => x.name)].filter(Boolean).join(' '));
      if (!hay.includes(qn)) return false;
    }
    return true;
  });
  const booksWith = [...new Set(all.map((a) => a.book_id))].map((id) => ix.books.get(id)).filter((b) => !!b).sort((a, b) => a!.title.localeCompare(b!.title));
  // Grouped: books by most recent activity, each in reading order. Flat: newest first.
  const groups = useMemo(() => {
    if (group === 'none') return [['', [...shown].sort((a, b) => b.created_at.localeCompare(a.created_at))] as const];
    const m = new Map<string, Annotation[]>();
    for (const a of shown) m.set(a.book_id, [...(m.get(a.book_id) ?? []), a]);
    const latest = (xs: Annotation[]) => xs.reduce((t, a) => (a.created_at > t ? a.created_at : t), '');
    return [...m.entries()].sort((a, b) => latest(b[1]).localeCompare(latest(a[1]))).map(([id, xs]) => [id, xs.sort(byPosition(compare))] as const);
  }, [shown, group]);
  const exportAs = (fmt: 'md' | 'txt') => {
    const ordered = groups.flatMap(([, xs]) => xs);
    const name = bookId && ix.books.get(bookId) ? `${ix.books.get(bookId)!.title} notes` : 'Archives notes';
    if (fmt === 'md') download(`${name}.md`, toMarkdown(ordered, ix));
    else download(`${name}.txt`, toText(ordered, ix), 'text/plain');
  };

  return (
    <div className="page notes-page">
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
        <h1 style={{ margin: 0 }}>Notes</h1>
        <span className="faint" style={{ fontSize: 12 }}>{shown.length}{shown.length !== all.length ? ` of ${all.length}` : ''}</span>
        <span className="spacer" />
        <input className="input" style={{ width: 200 }} type="search" placeholder="Search notes…" aria-label="Search notes" value={q} onChange={(e) => setQ(e.target.value)} />
        <span style={{ position: 'relative' }}>
          <button type="button" className="btn" disabled={!shown.length} aria-expanded={exp} onClick={() => setExp(!exp)}><Icon name="upload" size={13} />Export</button>
          <Popover open={exp} onClose={() => setExp(false)} style={{ right: 0, top: 34, width: 260 }}>
            <button type="button" className="opt-btn" onClick={() => { exportAs('md'); setExp(false); }}>Markdown (.md), pastes into Notion</button>
            <button type="button" className="opt-btn" onClick={() => { exportAs('txt'); setExp(false); }}>Plain text (.txt)</button>
            <div className="faint" style={{ fontSize: 11, padding: '4px 8px' }}>Exports what’s shown: {shown.length}</div>
          </Popover>
        </span>
      </div>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
        <div className="seg" role="group" aria-label="Kind">
          {KINDS.map(([k, l]) => <button key={k} type="button" className={`btn${kind === k ? ' on' : ''}`} onClick={() => setKind(k)}>{l}</button>)}
        </div>
        <div className="row" style={{ gap: 4 }} role="group" aria-label="Colour">
          {(Object.keys(COLOURS) as Colour[]).map((c) => (
            <button key={c} type="button" className={`dotbtn small${colour === c ? ' on' : ''}`} style={{ background: COLOURS[c].hex }} aria-label={`Only ${COLOURS[c].label}`} aria-pressed={colour === c} onClick={() => setColour(colour === c ? null : c)} />
          ))}
        </div>
        <select className="input" style={{ maxWidth: 240 }} aria-label="Book" value={bookId} onChange={(e) => setBookId(e.target.value)}>
          <option value="">All books</option>
          {booksWith.map((b) => <option key={b!.id} value={b!.id}>{b!.title}</option>)}
        </select>
        <span className="spacer" />
        <div className="seg" role="group" aria-label="Group">
          <button type="button" className={`btn${group === 'book' ? ' on' : ''}`} onClick={() => setGroup('book')}>By book</button>
          <button type="button" className={`btn${group === 'none' ? ' on' : ''}`} onClick={() => setGroup('none')}>Newest first</button>
        </div>
      </div>
      {!all.length && <div className="empty">Nothing yet. In the Reader, select some text to highlight it, save a quote or add a note.</div>}
      {all.length > 0 && !shown.length && <div className="empty">Nothing matches.</div>}
      {groups.map(([id, xs]) => {
        const b = id ? ix.books.get(id) : undefined;
        return (
          <section key={id || 'all'} className="notes-group">
            {b && (
              <Link to={`/book/${b.id}`} className="notes-book">
                <Cover book={b} w={22} h={33} />
                <b>{b.title}</b>
                <span className="faint">{(ix.authorsByBook.get(b.id) ?? []).map((a) => a.name).join(', ')} · {xs.length}</span>
              </Link>
            )}
            {xs.map((a) => <NoteRow key={a.id} a={a} showBook={!b} />)}
          </section>
        );
      })}
    </div>
  );
}

/** One highlight / quote / note / pin. Shared with the book page. */
export function NoteRow({ a, showBook }: { a: Annotation; showBook?: boolean }) {
  const { ix, commit } = useStore();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(a.note ?? '');
  const b = ix.books.get(a.book_id);
  const stripe = a.kind === 'quote' ? QUOTE_HEX : a.kind === 'pin' ? 'var(--accent)' : a.kind === 'note' ? 'var(--faint)' : colourHex(a.color);
  const save = () => {
    const v = draft.trim() || null;
    if (v !== a.note) void commit('Note saved', [{ table: 'bk_annotations', before: a, after: { ...a, note: v, updated_at: now() } }], { quiet: true });
    setEditing(false);
  };
  const where = [a.chapter_label, a.page_label && `p. ${a.page_label}`].filter(Boolean).join(' · ');
  return (
    <div className="note-row">
      <span className="stripe" style={{ background: stripe }} />
      <div style={{ minWidth: 0, flex: 1 }}>
        {a.kind === 'pin' ? <div style={{ fontWeight: 600 }}>📌 {a.pin_label || 'Pinned page'}</div>
          : a.text ? <div className="note-text">{a.kind === 'quote' ? `“${a.text}”` : a.text}</div>
          : <div style={{ fontWeight: 600, fontSize: 12 }}>Page note</div>}
        {editing ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
            <textarea className="input" rows={3} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save(); if (e.key === 'Escape') setEditing(false); }} />
            <div className="row" style={{ gap: 6 }}><span className="spacer" /><button type="button" className="btn ghost" onClick={() => setEditing(false)}>Cancel</button><button type="button" className="btn primary" onClick={save}>Save</button></div>
          </div>
        ) : a.note && <div className="note-note" onClick={() => { setDraft(a.note ?? ''); setEditing(true); }}>{a.note}</div>}
        <div className="note-meta">
          {showBook && b && <><Link className="alink" to={`/book/${b.id}`}>{b.title}</Link><span>·</span></>}
          <span>{where}</span>
          <span className="spacer" />
          {a.kind === 'highlight' && (Object.keys(COLOURS) as Colour[]).map((c) => (
            <button key={c} type="button" className={`dotbtn tiny${(a.color ?? 'yellow') === c ? ' on' : ''}`} style={{ background: COLOURS[c].hex }} aria-label={`Make it ${COLOURS[c].label}`}
              onClick={() => void commit('Colour changed', [{ table: 'bk_annotations', before: a, after: { ...a, color: c, updated_at: now() } }], { quiet: true })} />
          ))}
          {a.kind !== 'pin' && !editing && <button type="button" className="btn ghost tiny" onClick={() => { setDraft(a.note ?? ''); setEditing(true); }}>{a.note ? 'Edit note' : 'Add note'}</button>}
          {b?.epub_key && <Link className="btn ghost tiny" to={readLink(a)}>Open</Link>}
          <button type="button" className="btn ghost tiny" aria-label="Delete" onClick={() => void commit(`${a.kind === 'pin' ? 'Pin' : a.kind === 'quote' ? 'Quote' : a.kind === 'note' ? 'Note' : 'Highlight'} deleted`, [{ table: 'bk_annotations', before: a, after: null }])}><Icon name="trash" size={12} /></button>
        </div>
      </div>
    </div>
  );
}
