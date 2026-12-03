import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { isEdited } from '../lib/books';
import { useEnricher } from '../lib/enrich';
import { mergeDuplicates, toCandidate, type Candidate } from '../lib/match';
import { searchAuthors, worksByAuthor, type OLAuthorHit } from '../lib/openlibrary';
import { useOps } from '../lib/ops';
import { useStore } from '../lib/store';
import type { Author } from '../lib/types';
import { nameKey, norm, sortTitle } from '../lib/util';
import { yearLabel } from '../lib/dates';
import { AuthorPhoto } from '../pages/Authors';
import { Icon, Modal } from './ui';

/** The top of an author's page: who they are, how much of them you've read, their series, and the actions. */
export function AuthorHeader({ author }: { author: Author }) {
  const { ix } = useStore();
  const [editing, setEditing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [bioOpen, setBioOpen] = useState(false);
  const books = (ix.booksByAuthor.get(author.id) ?? []).map((id) => ix.books.get(id)!).filter(Boolean);
  const finished = books.filter((b) => b.status === 'finished').length;
  const rated = books.filter((b) => b.rating);
  const avg = rated.length ? rated.reduce((s, b) => s + b.rating!, 0) / rated.length : null;
  const series = useMemo(() => {
    const m = new Map<string, { name: string; total: number; done: number }>();
    for (const b of books) {
      if (!b.series_id) continue;
      const s = ix.series.get(b.series_id);
      if (!s) continue;
      const e = m.get(s.id) ?? { name: s.name, total: 0, done: 0 };
      e.total++; if (b.status === 'finished') e.done++;
      m.set(s.id, e);
    }
    return [...m.entries()];
  }, [books, ix]);
  const life = [author.born && `Born ${author.born}`, author.died && `died ${author.died}`, author.birthplace].filter(Boolean).join(' · ');
  const pct = books.length ? Math.round((finished / books.length) * 100) : 0;
  return (
    <div className="author-head">
      <AuthorPhoto a={author} size={64} />
      <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <h1 style={{ margin: 0, fontFamily: 'var(--serif)', fontSize: 24, fontWeight: 700 }}>{author.name}</h1>
          <span className="spacer" />
          <button type="button" className="btn primary" onClick={() => setImporting(true)}><Icon name="plus" size={13} />Import bibliography</button>
          <button type="button" className="btn" onClick={() => setEditing(true)}>Edit author</button>
        </div>
        {life && <span className="muted" style={{ fontSize: 12 }}>{life}</span>}
        <div className="row" style={{ gap: 14, flexWrap: 'wrap', fontSize: 12 }}>
          <span><b className="num">{books.length}</b> <span className="muted">in library</span></span>
          <span><b className="num">{finished}</b> <span className="muted">finished</span></span>
          <span><b className="num">{books.filter((b) => b.status === 'unread').length}</b> <span className="muted">unread</span></span>
          {avg && <span><span style={{ color: 'var(--accent)' }}>★</span> <b>{avg.toFixed(1)}</b> <span className="muted">your average</span></span>}
          <span className="row" style={{ gap: 6, minWidth: 160 }}><span className="bar" style={{ width: 90, flex: 'none' }}><span style={{ width: `${pct}%` }} /></span><span className="muted">{pct}% read</span></span>
        </div>
        {series.length > 0 && (
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            {series.map(([id, s]) => (
              <Link key={id} to={`/series/${id}`} className="chip">{s.name} <span style={{ color: s.done === s.total ? '#6FA36B' : 'var(--faint)' }}>{s.done} of {s.total}</span></Link>
            ))}
          </div>
        )}
        {author.bio && (
          <p className={`bio${bioOpen ? ' open' : ''}`} onClick={() => setBioOpen(!bioOpen)} title={bioOpen ? 'Click to shorten' : 'Click to read more'}>{author.bio}</p>
        )}
      </div>
      {editing && <EditAuthor author={author} onClose={() => setEditing(false)} />}
      {importing && <BibliographyImporter author={author} onClose={() => setImporting(false)} />}
    </div>
  );
}

const FIELDS: { k: keyof Author; label: string; multiline?: boolean; placeholder?: string }[] = [
  { k: 'name', label: 'Name' }, { k: 'sort_name', label: 'Sorts as', placeholder: 'King, Stephen' },
  { k: 'born', label: 'Born', placeholder: '21 September 1947' }, { k: 'died', label: 'Died' }, { k: 'birthplace', label: 'Birthplace' },
  { k: 'photo_url', label: 'Photo link', placeholder: 'https://…' }, { k: 'bio', label: 'Bio', multiline: true },
];

/** Every field of an author, with "Edited · Revert" against what the lookups found. */
function EditAuthor({ author, onClose }: { author: Author; onClose(): void }) {
  const ops = useOps();
  const { ix } = useStore();
  const [draft, setDraft] = useState<Record<string, string>>(() => Object.fromEntries(FIELDS.map((f) => [f.k, String(author[f.k] ?? '')])));
  const clash = draft.name.trim() && nameKey(draft.name) !== nameKey(author.name) ? ix.authorByKey.get(nameKey(draft.name)) : undefined;
  const save = async () => {
    const patch: Partial<Author> = {};
    for (const f of FIELDS) {
      const v = draft[f.k].trim() || null;
      if (v !== (author[f.k] ?? null)) (patch as Record<string, unknown>)[f.k] = v;
    }
    if (!patch.name && 'name' in patch) delete patch.name; // an author always needs a name
    if (Object.keys(patch).length) await ops.updateAuthor(author, patch, `Updated ${draft.name || author.name}`);
    onClose();
  };
  return (
    <Modal title={`Edit ${author.name}`} onClose={onClose}>
      {FIELDS.map((f) => {
        const edited = isEdited(author, f.k as string, author[f.k]);
        return (
          <label key={f.k} className="field">
            <span className="label">{f.label}{edited && <button type="button" className="revert" onClick={(e) => { e.preventDefault(); setDraft({ ...draft, [f.k]: String(author.imported[f.k as string] ?? '') }); }}>Edited · Revert</button>}</span>
            {f.multiline
              ? <textarea className="input" rows={5} value={draft[f.k]} onChange={(e) => setDraft({ ...draft, [f.k]: e.target.value })} />
              : <input className="input" value={draft[f.k]} placeholder={f.placeholder} onChange={(e) => setDraft({ ...draft, [f.k]: e.target.value })} />}
          </label>
        );
      })}
      {clash && <p style={{ margin: 0, fontSize: 12, color: 'var(--accent)' }}>There's already an author called “{clash.name}”. Saving keeps them as two separate authors.</p>}
      <div className="row"><span className="spacer" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button type="button" className="btn primary" onClick={() => void save()}>Save</button></div>
    </Modal>
  );
}

interface WorkRow { c: Candidate; have: string | null }

/**
 * Import bibliography, as in Sav Stanfield's discography import: everything Open Library has by this author, and you
 * tick exactly what you want — one book, three and a poem, or the lot.
 */
function BibliographyImporter({ author, onClose }: { author: Author; onClose(): void }) {
  const { ix } = useStore();
  const ops = useOps();
  const en = useEnricher();
  const [olKey, setOlKey] = useState<string | null>(author.ol_author_id);
  const [choices, setChoices] = useState<OLAuthorHit[] | null>(null);
  const [rows, setRows] = useState<WorkRow[] | null>(null);
  const [status, setStatus] = useState('');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [q, setQ] = useState('');
  const [minEd, setMinEd] = useState(2);
  const [hideHave, setHideHave] = useState(false);
  const [sort, setSort] = useState<{ k: 'title' | 'year' | 'editions'; dir: 1 | -1 }>({ k: 'editions', dir: -1 });
  const [busy, setBusy] = useState(false);

  // Find the author on Open Library first, if the book lookups didn't link them
  useEffect(() => {
    if (olKey) return;
    setStatus(`Finding ${author.name} on Open Library…`);
    searchAuthors(author.name).then((hits) => {
      const exact = hits.filter((h) => nameKey(h.name) === nameKey(author.name));
      if (exact.length === 1) { setOlKey(exact[0].key); void ops.updateAuthor(author, { ol_author_id: exact[0].key }, 'Linked to Open Library'); }
      else if (hits.length) { setChoices(hits); setStatus(`Which ${author.name}?`); }
      else setStatus('Couldn’t find this author on Open Library. Check the spelling of their name (Edit author).');
    }).catch((e: Error) => setStatus(e.message));
  }, [olKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!olKey) return;
    setStatus('Loading their works…');
    worksByAuthor(olKey).then((docs) => {
      const mine = (ix.booksByAuthor.get(author.id) ?? []).map((id) => ix.books.get(id)!).filter(Boolean);
      const haveByTitle = new Map(mine.map((b) => [norm(sortTitle(b.title.split(':').pop()!.trim())), b.id]));
      const haveByKey = new Map(mine.filter((b) => b.ol_work_id).map((b) => [b.ol_work_id!, b.id]));
      const cands = mergeDuplicates(docs.map((d) => toCandidate(d, { title: d.title, authors: [author.name] })));
      setRows(cands.map((c) => ({ c, have: haveByKey.get(c.key) ?? haveByTitle.get(norm(sortTitle(c.title))) ?? null })));
      setStatus(`${cands.length} works on Open Library. Years shown are Open Library’s; Wikidata corrects them after import.`);
    }).catch((e: Error) => setStatus(e.message));
  }, [olKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const qn = norm(q);
  const visible = (rows ?? [])
    .filter((r) => (qn ? norm(r.c.title).includes(qn) : r.c.editions >= minEd))
    .filter((r) => !hideHave || !r.have)
    .sort((a, b) => {
      const va = sort.k === 'title' ? sortTitle(a.c.title).toLowerCase() : sort.k === 'year' ? a.c.year ?? 99999 : a.c.editions;
      const vb = sort.k === 'title' ? sortTitle(b.c.title).toLowerCase() : sort.k === 'year' ? b.c.year ?? 99999 : b.c.editions;
      return (typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb))) * sort.dir;
    });
  const th = (k: typeof sort.k, label: string, w?: number) => (
    <th scope="col" style={{ width: w }}><button type="button" style={{ all: 'unset', cursor: 'pointer' }} onClick={() => setSort({ k, dir: sort.k === k ? (-sort.dir as 1 | -1) : k === 'editions' ? -1 : 1 })}>{label}{sort.k === k ? (sort.dir > 0 ? ' ↑' : ' ↓') : ''}</button></th>
  );

  return (
    <Modal title={`Import ${author.name}’s bibliography`} onClose={onClose} wide>
      <div className="muted" style={{ fontSize: 12 }}>{status}</div>
      {choices && !olKey && (
        <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
          {choices.map((h) => (
            <button key={h.key} type="button" className="btn" onClick={() => { setOlKey(h.key); setChoices(null); void ops.updateAuthor(author, { ol_author_id: h.key }, 'Linked to Open Library'); }}>
              {h.name}{h.birth_date ? ` (${h.birth_date}${h.death_date ? `–${h.death_date}` : ''})` : ''}{h.top_work ? ` · ${h.top_work}` : ''}
            </button>
          ))}
        </div>
      )}
      {rows && (
        <>
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            <input className="input" style={{ width: 200 }} placeholder="Search all their works…" aria-label="Search works" value={q} onChange={(e) => setQ(e.target.value)} />
            {!qn && (
              <div className="seg" role="group" aria-label="Show">
                {[[2, 'Known works'], [1, 'Everything']].map(([n, l]) => <button key={n} type="button" className={`btn${minEd === n ? ' on' : ''}`} onClick={() => setMinEd(n as number)}>{l} {rows.filter((r) => r.c.editions >= (n as number)).length}</button>)}
              </div>
            )}
            <label className="row" style={{ gap: 5, fontSize: 12 }}><input type="checkbox" checked={hideHave} onChange={(e) => setHideHave(e.target.checked)} />Hide ones I have</label>
            <span className="spacer" />
            <button type="button" className="btn" onClick={() => setSel(new Set([...sel, ...visible.filter((r) => !r.have).map((r) => r.c.key)]))}>Select all shown</button>
            <button type="button" className="btn ghost" onClick={() => setSel(new Set())}>Select none</button>
          </div>
          <div style={{ maxHeight: '55vh', overflowY: 'auto', border: '1px solid var(--line)', borderRadius: 8 }}>
            <table className="mini-table">
              <thead><tr><th style={{ width: 30 }} /><th style={{ width: 36 }} />{th('title', 'Title')}{th('year', 'Year', 80)}{th('editions', 'Editions', 80)}<th style={{ width: 90 }} /></tr></thead>
              <tbody>
                {visible.map((r) => (
                  <tr key={r.c.key} style={{ opacity: r.have ? 0.55 : 1 }} onClick={() => { if (r.have) return; const n = new Set(sel); if (n.has(r.c.key)) n.delete(r.c.key); else n.add(r.c.key); setSel(n); }}>
                    <td><input type="checkbox" disabled={!!r.have} checked={sel.has(r.c.key)} aria-label={`Select ${r.c.title}`} onChange={() => undefined} /></td>
                    <td><span className="cand-cover" style={{ display: 'block' }}>{r.c.cover && <img src={r.c.cover.replace('-M.jpg', '-S.jpg')} alt="" loading="lazy" />}</span></td>
                    <td><b style={{ overflowWrap: 'anywhere' }}>{r.c.title}</b>{r.c.authors.length > 1 && <div className="faint" style={{ fontSize: 11 }}>with {r.c.authors.filter((n) => nameKey(n) !== nameKey(author.name)).slice(0, 3).join(', ')}</div>}</td>
                    <td className="num muted">{r.c.year ? yearLabel(r.c.year) : '—'}</td>
                    <td className="num muted">{r.c.editions}</td>
                    <td style={{ fontSize: 12 }}>{r.have ? <Link className="alink" to={`/book/${r.have}`} onClick={onClose}>In library</Link> : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!visible.length && <div className="empty">Nothing to show. {!qn && minEd > 1 && <button type="button" className="btn" onClick={() => setMinEd(1)}>Show everything</button>}</div>}
          </div>
          <div className="row"><span className="faint" style={{ fontSize: 12 }}>Added as Unread. Covers and details come with them; years are checked against Wikidata straight after.</span><span className="spacer" />
            <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
            <button type="button" className="btn primary" disabled={!sel.size || busy} onClick={async () => {
              setBusy(true);
              const chosen = (rows ?? []).filter((r) => sel.has(r.c.key) && !r.have).map((r) => r.c);
              await ops.importWorks(author, chosen);
              en.start(); // checks the new books' years (only books not yet checked are looked at)
              onClose();
            }}>{busy ? 'Adding…' : `Add ${sel.size} to library`}</button>
          </div>
        </>
      )}
    </Modal>
  );
}
