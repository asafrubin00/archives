import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CandidateRow } from '../components/Lookup';
import { Cover } from '../components/ui';
import { parseWhen, yearLabel } from '../lib/dates';
import { useEnricher, type ReviewItem } from '../lib/enrich';
import { useOps } from '../lib/ops';
import { useStore } from '../lib/store';
import type { Book } from '../lib/types';
import { plural } from '../lib/util';

function MatchItem({ item, book }: { item: ReviewItem; book: Book }) {
  const en = useEnricher();
  const { ix } = useStore();
  const cands = [item.cand, ...item.others].filter(Boolean) as NonNullable<ReviewItem['cand']>[];
  const [pick, setPick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [fixTitle, setFixTitle] = useState(true);
  const [fixAuthor, setFixAuthor] = useState(true);
  const ours = (ix.authorsByBook.get(book.id) ?? []).map((a) => a.name).join(', ');
  const c = cands[pick];
  return (
    <div className="review-item">
      <div className="review-ours">
        <Cover book={book} w={30} h={45} />
        <div style={{ minWidth: 0 }}>
          <Link to={`/book/${book.id}`} className="title-link clip" style={{ display: 'block' }}>{book.title}</Link>
          <span className="muted" style={{ fontSize: 12 }}>{ours || 'No author'}{book.pub_year !== null ? ` · ${yearLabel(book.pub_year, book.pub_year_approx)}` : ''}</span>
          {item.titleFix && <label className="fix"><input type="checkbox" checked={fixTitle} onChange={(e) => setFixTitle(e.target.checked)} />Title → <b>{item.titleFix}</b></label>}
          {item.authorFix && <label className="fix"><input type="checkbox" checked={fixAuthor} onChange={(e) => setFixAuthor(e.target.checked)} />Author → <b>{item.authorFix.to}</b></label>}
        </div>
      </div>
      <div style={{ minWidth: 0 }}>
        <div className="cand-list">{cands.map((x, i) => <CandidateRow key={x.key} c={x} picked={i === pick} onPick={() => setPick(i)} />)}</div>
      </div>
      <div className="review-actions">
        <button type="button" className="btn primary" disabled={busy || !c} onClick={async () => {
          setBusy(true);
          await en.applyCandidate(book, c, { fixTitle: pick === 0 && item.titleFix && fixTitle ? item.titleFix : undefined, fixAuthor: pick === 0 && item.authorFix && fixAuthor ? item.authorFix : undefined });
        }}>Use this</button>
        <button type="button" className="btn ghost" disabled={busy} onClick={() => { setBusy(true); void en.dismissReview(book.id); }}>Skip</button>
      </div>
    </div>
  );
}

function YearItem({ item, book }: { item: ReviewItem; book: Book }) {
  const en = useEnricher();
  const ops = useOps();
  const { ix, say } = useStore();
  const [v, setV] = useState('');
  const ours = (ix.authorsByBook.get(book.id) ?? []).map((a) => a.name).join(', ');
  const save = async () => {
    const approx = /^c\.?\s*/i.test(v.trim());
    const p = parseWhen(v.trim().replace(/^c\.?\s*/i, ''));
    if (!p || p.year === null) { say('Type a year like 1605 or 750 BC', { error: true }); return; }
    await ops.editBooks([book.id], { pub_year: p.year, pub_year_approx: approx }, `Year set for “${book.title}”`);
    await en.dismissReview(book.id);
  };
  return (
    <div className="review-item year">
      <div className="review-ours">
        <Cover book={book} w={30} h={45} />
        <div style={{ minWidth: 0 }}>
          <Link to={`/book/${book.id}`} className="title-link clip" style={{ display: 'block' }}>{book.title}</Link>
          <span className="muted" style={{ fontSize: 12 }}>{ours || 'No author'}</span>
        </div>
      </div>
      <div className="muted" style={{ fontSize: 12 }}>Open Library says first published <b style={{ color: 'var(--text)' }}>{item.heldYear}</b>, but that's usually the first printed edition, not when it was written.</div>
      <div className="review-actions">
        <input className="input" style={{ width: 110 }} value={v} placeholder="c. 750 BC" aria-label="Year" onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void save(); }} />
        <button type="button" className="btn primary" disabled={!v.trim()} onClick={() => void save()}>Set</button>
        {item.heldYear && <button type="button" className="btn" onClick={async () => { await ops.editBooks([book.id], { pub_year: item.heldYear! }, `Year set for “${book.title}”`); await en.dismissReview(book.id); }}>Use {item.heldYear}</button>}
        <button type="button" className="btn ghost" onClick={() => void en.dismissReview(book.id)}>Skip</button>
      </div>
    </div>
  );
}

/** Everything the lookup wasn't sure about, waiting for a yes or no. */
export function Review() {
  const { data, ix } = useStore();
  const en = useEnricher();
  const [tab, setTab] = useState<'fixes' | 'matches' | 'years'>('fixes');
  const [busyAll, setBusyAll] = useState(false);
  const items = useMemo(() => data.bk_cache.filter((r) => r.source === 'review').map((r) => r.payload as ReviewItem).filter((it) => ix.books.has(it.bookId)), [data.bk_cache, ix]);
  const fixes = items.filter((it) => it.kind === 'match' && (it.titleFix || it.authorFix));
  const matches = items.filter((it) => it.kind === 'match' && !it.titleFix && !it.authorFix);
  const years = items.filter((it) => it.kind === 'year');
  const shown = tab === 'fixes' ? fixes : tab === 'matches' ? matches : years;
  return (
    <div className="page" style={{ maxWidth: 1100 }}>
      <div className="row" style={{ marginBottom: 10 }}>
        <h1 style={{ margin: 0 }}>To check</h1>
        <span className="faint">{plural(items.length, 'item')}</span>
        <span className="spacer" />
        <div className="seg" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'fixes'} className={`btn${tab === 'fixes' ? ' on' : ''}`} onClick={() => setTab('fixes')}>Spelling fixes {fixes.length}</button>
          <button type="button" role="tab" aria-selected={tab === 'matches'} className={`btn${tab === 'matches' ? ' on' : ''}`} onClick={() => setTab('matches')}>Unsure matches {matches.length}</button>
          <button type="button" role="tab" aria-selected={tab === 'years'} className={`btn${tab === 'years' ? ' on' : ''}`} onClick={() => setTab('years')}>Ancient years {years.length}</button>
        </div>
        {tab === 'fixes' && fixes.length > 0 && (
          <button type="button" className="btn" disabled={busyAll} onClick={async () => {
            if (!confirm(`Accept all ${fixes.length} suggested fixes (and fill those books in)?`)) return;
            setBusyAll(true);
            for (const it of fixes) {
              const b = ix.books.get(it.bookId);
              if (b && it.cand) await en.applyCandidate(b, it.cand, { fixTitle: it.titleFix, fixAuthor: it.authorFix });
            }
            setBusyAll(false);
          }}>{busyAll ? 'Accepting…' : 'Accept all fixes'}</button>
        )}
      </div>
      <p className="muted" style={{ margin: '0 0 10px', fontSize: 12 }}>
        {tab === 'fixes' && 'Your spelling may be off. Tick what to change, pick the right book, then “Use this”.'}
        {tab === 'matches' && 'Close matches the lookup wasn’t sure about. Pick the right one, or skip.'}
        {tab === 'years' && 'Old works: Open Library gives the first printed edition. Type the real year (“c. 750 BC” works), or skip.'}
      </p>
      {shown.length === 0 && <div className="empty">Nothing here. {items.length === 0 && <Link to="/settings" className="alink">Run the lookup from Settings</Link>}</div>}
      <div className="review-list">
        {shown.map((it) => {
          const b = ix.books.get(it.bookId)!;
          return it.kind === 'year' ? <YearItem key={it.bookId} item={it} book={b} /> : <MatchItem key={it.bookId} item={it} book={b} />;
        })}
      </div>
    </div>
  );
}
