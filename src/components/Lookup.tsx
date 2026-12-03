import { useEffect, useState } from 'react';
import { yearLabel } from '../lib/dates';
import { useEnricher } from '../lib/enrich';
import { splitSeries, titleScore, toCandidate, type Candidate, type FirstAppeared } from '../lib/match';
import { coverUrl, getWork, searchAny, type OLDoc } from '../lib/openlibrary';
import { useOps } from '../lib/ops';
import { useStore } from '../lib/store';
import { STATUS_LABEL, type Book, type Status } from '../lib/types';
import { Modal } from './ui';

/** Free-text results keep Open Library's own order (it ranks by relevance). */
const rankFallback = (docs: OLDoc[]) => docs.map((d) => toCandidate(d, { title: d.title, authors: [] }));

/** One search result, compact: cover, title, author · year · editions. */
export function CandidateRow({ c, picked, onPick, right }: { c: Candidate; picked?: boolean; onPick?: () => void; right?: React.ReactNode }) {
  return (
    <div className="cand" data-picked={picked || undefined} onClick={onPick} role={onPick ? 'button' : undefined} tabIndex={onPick ? 0 : undefined}
      onKeyDown={(e) => { if (onPick && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onPick(); } }}>
      <span className="cand-cover">{c.cover ? <img src={c.cover.replace('-M.jpg', '-S.jpg')} alt="" loading="lazy" /> : null}</span>
      <span style={{ minWidth: 0, flex: 1 }}>
        <b style={{ display: 'block', overflowWrap: 'anywhere' }}>{c.title}{c.subtitle ? <span className="muted" style={{ fontWeight: 400 }}>: {c.subtitle}</span> : null}</b>
        <span className="muted clip" style={{ display: 'block', fontSize: 12 }}>{c.authors.slice(0, 3).join(', ') || '—'} · {c.editions} edition{c.editions === 1 ? '' : 's'}{c.year ? ` on file since ${yearLabel(c.year)}` : ''}</span>
      </span>
      {right}
    </div>
  );
}

/** "Look up online" for one book: pick the right result, optionally take its spelling. */
export function LookupModal({ book, onClose }: { book: Book; onClose(): void }) {
  const en = useEnricher();
  const { ix } = useStore();
  const [cands, setCands] = useState<Candidate[] | null>(null);
  const [q, setQ] = useState('');
  const [searched, setSearched] = useState(false);
  const [err, setErr] = useState('');
  const [pick, setPick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [fixTitle, setFixTitle] = useState(true);
  const [fixAuthor, setFixAuthor] = useState(true);
  const [fa, setFa] = useState<FirstAppeared | null | undefined>(undefined);
  useEffect(() => {
    en.candidatesFor(book).then((c) => setCands(c.slice(0, 8))).catch((e: Error) => setErr(e.message));
    en.firstAppearedFor(book).then(setFa).catch(() => setFa(null));
  }, [book.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const c = cands?.[pick];
  const ours = ix.authorsByBook.get(book.id)?.[0]?.name;
  const sp = splitSeries(book.title);
  const isSeriesBook = !!(c && sp && titleScore(sp.name, c.title) === 1 && titleScore(sp.series, c.title) < 1);
  const [useSeries, setUseSeries] = useState(true);
  const titleDiff = c && !isSeriesBook && c.title.split(':')[0].trim().toLowerCase() !== book.title.split(':')[0].trim().toLowerCase();
  const authorDiff = c && ours && c.authors[0] && c.authors[0].toLowerCase() !== ours.toLowerCase();
  return (
    <Modal title={`Look up “${book.title}”`} onClose={onClose}>
      <div className="faint" style={{ fontSize: 12 }}>
        {fa === undefined && 'Checking Wikidata for when it first appeared…'}
        {fa && <>First {fa.basis === 'written' ? 'written' : 'published'} <b style={{ color: 'var(--text)' }}>{yearLabel(fa.year, fa.approx)}</b> (<a className="alink" href={`https://www.wikidata.org/wiki/${fa.qid}`} target="_blank" rel="noreferrer">Wikidata</a>). That's the year the book gets, whichever result you pick{book.pub_year_source === 'you' ? ', unless you set the year yourself' : ''}.</>}
        {fa === null && 'Wikidata doesn’t know this one, so the year comes from the earliest edition Open Library has.'}
      </div>
      <div className="row">
        <input className="input" style={{ flex: 1 }} value={q} placeholder="Not listed? Search a different title or author" aria-label="Search again"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && q.trim()) { setCands(null); setPick(0); setSearched(true); en.searchFor(book, q.trim()).then((c) => setCands(c.slice(0, 10))).catch((x: Error) => setErr(x.message)); } }} />
        <button type="button" className="btn" disabled={!q.trim()} onClick={() => { setCands(null); setPick(0); setSearched(true); en.searchFor(book, q.trim()).then((c) => setCands(c.slice(0, 10))).catch((x: Error) => setErr(x.message)); }}>Search</button>
      </div>
      {!cands && !err && <p className="muted">Searching Open Library…</p>}
      {err && <p style={{ color: 'var(--danger)' }}>{err}</p>}
      {cands && !cands.length && <p className="muted">{searched ? 'Nothing found for that. Try fewer words, or just the author.' : 'Nothing found. Search a different title or author above.'}</p>}
      {cands && cands.length > 0 && (
        <>
          <div className="cand-list">{cands.map((x, i) => <CandidateRow key={x.key} c={x} picked={i === pick} onPick={() => setPick(i)} />)}</div>
          <span className="faint" style={{ fontSize: 12 }}>Fills in empty fields only, plus the cover. Anything you've typed stays.</span>
          {isSeriesBook && <label className="row" style={{ fontSize: 12 }}><input type="checkbox" checked={useSeries} onChange={(e) => setUseSeries(e.target.checked)} />Title → “{sp!.name}”, series → “{sp!.series}”</label>}
          {titleDiff && <label className="row" style={{ fontSize: 12 }}><input type="checkbox" checked={fixTitle} onChange={(e) => setFixTitle(e.target.checked)} />Also change the title to “{c!.title}”</label>}
          {authorDiff && <label className="row" style={{ fontSize: 12 }}><input type="checkbox" checked={fixAuthor} onChange={(e) => setFixAuthor(e.target.checked)} />Also rename “{ours}” to “{c!.authors[0]}” (on all their books)</label>}
          <div className="row"><span className="spacer" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
            <button type="button" className="btn primary" disabled={busy} onClick={async () => {
              setBusy(true);
              await en.applyCandidate(book, c!, { fixTitle: titleDiff && fixTitle ? c!.title : undefined, fixAuthor: authorDiff && fixAuthor ? { from: ours!, to: c!.authors[0] } : undefined, series: isSeriesBook && useSeries ? sp! : undefined });
              onClose();
            }}>{busy ? 'Filling in…' : 'Use this one'}</button>
          </div>
        </>
      )}
    </Modal>
  );
}

/** Choose a cover: every cover Open Library has for this work, or paste an image link. */
export function CoverPicker({ book, onClose }: { book: Book; onClose(): void }) {
  const ops = useOps();
  const [ids, setIds] = useState<number[] | null>(null);
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!book.ol_work_id) { setIds([]); return; }
    getWork(book.ol_work_id).then((w) => setIds((w?.covers ?? []).filter((x) => x > 0).slice(0, 24))).catch(() => setIds([]));
  }, [book.ol_work_id]);
  const set = (u: string | null) => { void ops.editBooks([book.id], { cover_url: u }, u ? 'Cover changed' : 'Cover removed'); onClose(); };
  return (
    <Modal title="Choose a cover" onClose={onClose}>
      {!book.ol_work_id && <p className="muted" style={{ margin: 0 }}>Look this book up online first to see its covers, or paste an image link below.</p>}
      {ids === null && <p className="muted">Loading covers…</p>}
      {ids && ids.length > 0 && (
        <div className="cover-grid">
          {ids.map((id) => (
            <button key={id} type="button" className="cover-opt" aria-label="Use this cover" onClick={() => set(coverUrl(id, 'M'))}>
              <img src={coverUrl(id, 'S').replace('-S.jpg', '-M.jpg')} alt="" loading="lazy" />
            </button>
          ))}
        </div>
      )}
      <label className="field"><span className="label">Or paste an image link</span>
        <div className="row"><input className="input" style={{ flex: 1 }} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…jpg" />
          <button type="button" className="btn primary" disabled={!/^https:\/\/\S+$/.test(url.trim())} onClick={() => set(url.trim())}>Use</button></div>
      </label>
      {book.cover_url && <button type="button" className="btn ghost danger" style={{ alignSelf: 'flex-start' }} onClick={() => set(null)}>Remove cover</button>}
    </Modal>
  );
}

/** Add book → Search online: type anything, pick the right book, it's added with its details. */
export function SearchAdd({ onDone }: { onDone(id: string | null): void }) {
  const ops = useOps();
  const en = useEnricher();
  const [q, setQ] = useState('');
  const [res, setRes] = useState<Candidate[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [status, setStatus] = useState<Status>('unread');
  const search = async () => {
    if (!q.trim()) return;
    setErr(''); setRes(null); setBusy(true);
    try { setRes(rankFallback(await searchAny(q.trim()))); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  return (
    <>
      <div className="row">
        <input className="input" style={{ flex: 1 }} autoFocus value={q} placeholder="Title, author, or both" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void search(); }} />
        <button type="button" className="btn primary" disabled={busy || !q.trim()} onClick={() => void search()}>{busy ? 'Searching…' : 'Search'}</button>
      </div>
      <label className="row" style={{ fontSize: 12 }}><span className="label">Add as</span>
        <select className="input" style={{ height: 26 }} value={status} onChange={(e) => setStatus(e.target.value as Status)}>{Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </label>
      {err && <p style={{ color: 'var(--danger)', margin: 0 }}>{err}</p>}
      {res && !res.length && <p className="muted" style={{ margin: 0 }}>Nothing found.</p>}
      {res && res.length > 0 && (
        <div className="cand-list">
          {res.map((c) => (
            <CandidateRow key={c.key} c={c} right={<button type="button" className="btn" disabled={busy} onClick={async (e) => {
              e.stopPropagation();
              setBusy(true);
              const b = await ops.addBook({ title: c.title, authors: c.authors.slice(0, 3), year: c.year, status });
              await en.applyCandidate(b, c);
              onDone(b.id);
            }}>Add</button>} />
          ))}
        </div>
      )}
    </>
  );
}
