import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CandidateRow, LookupModal } from '../components/Lookup';
import { Cover } from '../components/ui';
import { parseWhen, yearLabel } from '../lib/dates';
import { useEnricher, type ReviewItem, type YearChange } from '../lib/enrich';
import { useOps } from '../lib/ops';
import { confidentPick } from '../lib/review';
import { useStore } from '../lib/store';
import type { Book } from '../lib/types';
import { plural } from '../lib/util';

function MatchItem({ item, book, sure }: { item: ReviewItem; book: Book; sure?: boolean }) {
  const en = useEnricher();
  const { ix } = useStore();
  const cands = [item.cand, ...item.others].filter(Boolean) as NonNullable<ReviewItem['cand']>[];
  const [pick, setPick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [fixTitle, setFixTitle] = useState(true);
  const [fixAuthor, setFixAuthor] = useState(true);
  const [useSeries, setUseSeries] = useState(true);
  const [searching, setSearching] = useState(false);
  const ours = (ix.authorsByBook.get(book.id) ?? []).map((a) => a.name).join(', ');
  const c = cands[pick];
  return (
    <div className="review-item">
      <div className="review-ours">
        <Cover book={book} w={30} h={45} />
        <div style={{ minWidth: 0 }}>
          <Link to={`/book/${book.id}`} className="title-link" style={{ display: 'block', overflowWrap: 'anywhere' }}>{book.title}</Link>
          {sure && <span className="sure-chip" title="Same book with a spelling slip: included in “Accept sure ones”">Sure</span>}
          <span className="muted" style={{ fontSize: 12 }}>{ours || 'No author'}{book.pub_year !== null ? ` · ${yearLabel(book.pub_year, book.pub_year_approx)}` : ''}</span>
          {item.titleFix && <label className="fix"><input type="checkbox" checked={fixTitle} onChange={(e) => setFixTitle(e.target.checked)} />Title → <b>{item.titleFix}</b></label>}
          {item.series && <label className="fix"><input type="checkbox" checked={useSeries} onChange={(e) => setUseSeries(e.target.checked)} />Title → <b>{item.series.name}</b>, series → <b>{item.series.series}</b></label>}
          {item.authorFix && <label className="fix"><input type="checkbox" checked={fixAuthor} onChange={(e) => setFixAuthor(e.target.checked)} />Author → <b>{item.authorFix.to}</b></label>}
        </div>
      </div>
      <div style={{ minWidth: 0 }}>
        <div className="cand-list">{cands.map((x, i) => <CandidateRow key={x.key} c={x} picked={i === pick} onPick={() => setPick(i)} />)}</div>
      </div>
      <div className="review-actions">
        <button type="button" className="btn primary" disabled={busy || !c} onClick={async () => {
          setBusy(true);
          await en.applyCandidate(book, c, { fixTitle: pick === 0 && item.titleFix && fixTitle ? item.titleFix : undefined, fixAuthor: pick === 0 && item.authorFix && fixAuthor ? item.authorFix : undefined, series: pick === 0 && item.series && useSeries ? item.series : undefined });
        }}>Use this</button>
        <button type="button" className="btn ghost" disabled={busy} onClick={() => setSearching(true)}>Search again</button>
        <button type="button" className="btn ghost" disabled={busy} onClick={() => { setBusy(true); void en.dismissReview(book.id); }}>Skip</button>
      </div>
      {searching && <LookupModal book={book} onClose={() => setSearching(false)} />}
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
          <Link to={`/book/${book.id}`} className="title-link" style={{ display: 'block', overflowWrap: 'anywhere' }}>{book.title}</Link>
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

function WdYearItem({ item, book }: { item: ReviewItem; book: Book }) {
  const en = useEnricher();
  const { ix } = useStore();
  const fa = item.fa!;
  const ours = (ix.authorsByBook.get(book.id) ?? []).map((a) => a.name).join(', ');
  return (
    <div className="review-item year">
      <div className="review-ours">
        <Cover book={book} w={30} h={45} />
        <div style={{ minWidth: 0 }}>
          <Link to={`/book/${book.id}`} className="title-link" style={{ display: 'block', overflowWrap: 'anywhere' }}>{book.title}</Link>
          <span className="muted" style={{ fontSize: 12 }}>{ours || 'No author'} · now {book.pub_year !== null ? yearLabel(book.pub_year, book.pub_year_approx) : 'no year'}</span>
        </div>
      </div>
      <div className="muted" style={{ fontSize: 12 }}>
        Wikidata: <a className="alink" href={`https://www.wikidata.org/wiki/${fa.qid}`} target="_blank" rel="noreferrer">{fa.label}</a> {fa.basis === 'written' ? 'written' : 'first published'} <b style={{ color: 'var(--text)' }}>{yearLabel(fa.year, fa.approx)}</b>. Not sure it's the same work.
      </div>
      <div className="review-actions">
        <button type="button" className="btn primary" onClick={() => void en.acceptYear(book.id, fa)}>Use {yearLabel(fa.year, fa.approx)}</button>
        <button type="button" className="btn ghost" onClick={() => void en.dismissReview(book.id)}>Skip</button>
      </div>
    </div>
  );
}

function ChangeItem({ c, book }: { c: YearChange; book: Book }) {
  const en = useEnricher();
  const { ix } = useStore();
  const ours = (ix.authorsByBook.get(book.id) ?? []).map((a) => a.name).join(', ');
  const src: Record<string, string> = { openlibrary: 'Open Library', sheet: 'your sheet', wikidata: 'Wikidata', you: 'you' };
  return (
    <div className="review-item year">
      <div className="review-ours">
        <Cover book={book} w={30} h={45} />
        <div style={{ minWidth: 0 }}>
          <Link to={`/book/${book.id}`} className="title-link" style={{ display: 'block', overflowWrap: 'anywhere' }}>{book.title}</Link>
          <span className="muted" style={{ fontSize: 12 }}>{ours || 'No author'}</span>
        </div>
      </div>
      <div style={{ fontSize: 13 }}>
        <span className="muted" style={{ textDecoration: 'line-through' }}>{c.from.year !== null ? yearLabel(c.from.year, c.from.approx) : '—'}</span>
        <span className="faint" style={{ fontSize: 11 }}> ({src[c.from.source ?? ''] ?? 'earlier'})</span>
        {' → '}<b>{yearLabel(c.to.year, c.to.approx)}</b>
        <span className="faint" style={{ fontSize: 11 }}> (<a className="alink" href={`https://www.wikidata.org/wiki/${c.qid}`} target="_blank" rel="noreferrer">Wikidata</a>)</span>
      </div>
      <div className="review-actions">
        <button type="button" className="btn" onClick={() => void en.keepYearChanges([book.id])}>Keep</button>
        <button type="button" className="btn ghost" onClick={() => void en.undoYearChange(c)}>Put back</button>
      </div>
    </div>
  );
}

/** Everything the lookup wasn't sure about, waiting for a yes or no. */
export function Review() {
  const { data, ix } = useStore();
  const en = useEnricher();
  const [tab, setTab] = useState<'fixes' | 'matches' | 'years' | 'changes'>('fixes');
  const [busyAll, setBusyAll] = useState('');
  const items = useMemo(() => data.bk_cache.filter((r) => r.source === 'review').map((r) => r.payload as ReviewItem).filter((it) => ix.books.has(it.bookId)), [data.bk_cache, ix]);
  const fixes = items.filter((it) => it.kind === 'match' && (it.titleFix || it.authorFix || it.series));
  const matches = items.filter((it) => it.kind === 'match' && !it.titleFix && !it.authorFix && !it.series);
  const years = items.filter((it) => it.kind === 'year' || it.kind === 'wdyear');
  // Held matches that are clearly the same book with only a spelling slip: safe to accept in one go
  const sure = useMemo(() => items.filter((it) => it.kind === 'match').map((it) => {
    const b = ix.books.get(it.bookId)!;
    return { it, pick: confidentPick(it, b.title, (ix.authorsByBook.get(b.id) ?? []).map((a) => a.name)) };
  }).filter((x): x is { it: ReviewItem; pick: NonNullable<ReturnType<typeof confidentPick>> } => !!x.pick), [items, ix]);
  const sureIds = new Set(sure.map((x) => x.it.bookId));
  const changes = useMemo(() => data.bk_cache.filter((r) => r.source === 'wdlog').map((r) => r.payload as YearChange).filter((c) => ix.books.has(c.bookId)), [data.bk_cache, ix]);
  const shown = tab === 'fixes' ? fixes : tab === 'matches' ? matches : tab === 'years' ? years : [];
  return (
    <div className="page" style={{ maxWidth: 1100 }}>
      <div className="row" style={{ marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
        <h1 style={{ margin: 0, whiteSpace: 'nowrap' }}>To check</h1>
        <span className="faint">{plural(items.length + changes.length, 'item')}</span>
        <span className="spacer" />
        <div className="seg seg-scroll" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'fixes'} className={`btn${tab === 'fixes' ? ' on' : ''}`} onClick={() => setTab('fixes')}>Spelling fixes {fixes.length}</button>
          <button type="button" role="tab" aria-selected={tab === 'matches'} className={`btn${tab === 'matches' ? ' on' : ''}`} onClick={() => setTab('matches')}>Unsure matches {matches.length}</button>
          <button type="button" role="tab" aria-selected={tab === 'years'} className={`btn${tab === 'years' ? ' on' : ''}`} onClick={() => setTab('years')}>Years to check {years.length}</button>
          <button type="button" role="tab" aria-selected={tab === 'changes'} className={`btn${tab === 'changes' ? ' on' : ''}`} onClick={() => setTab('changes')}>Year changes {changes.length}</button>
        </div>
        {(tab === 'fixes' || tab === 'matches') && sure.length > 0 && (
          <button type="button" className="btn primary" disabled={!!busyAll} title="Only clear spelling slips in the title or author's surname, where the match is the same book. Everything else stays here for you." onClick={async () => {
            if (!confirm(`Accept the ${sure.length} sure ones? These are the same book with a spelling slip fixed (like Farenheit → Fahrenheit, Bukowksi → Bukowski). The other ${fixes.length + matches.length - sure.length} stay here for you.`)) return;
            let n = 0;
            for (const { it, pick } of sure) {
              setBusyAll(`Accepting ${++n} of ${sure.length}…`);
              const b = ix.books.get(it.bookId);
              if (b) await en.applyCandidate(b, pick.cand, { fixTitle: pick.fixTitle, fixAuthor: pick.fixAuthor });
            }
            setBusyAll('');
          }}>{busyAll || `Accept ${sure.length} sure ones`}</button>
        )}
        {tab === 'changes' && changes.length > 0 && <button type="button" className="btn" onClick={() => void en.keepYearChanges(changes.map((c) => c.bookId))}>Keep all</button>}
      </div>
      <p className="muted" style={{ margin: '0 0 10px', fontSize: 12 }}>
        {tab === 'fixes' && 'Your spelling may be off. Tick what to change, pick the right book, then “Use this”.'}
        {tab === 'matches' && 'Close matches the lookup wasn’t sure about. Pick the right one, or skip.'}
        {tab === 'years' && 'Years Wikidata wasn’t sure about, and old works where Open Library only knows the first printed edition. Type the real year (“c. 750 BC” works), take the suggestion, or skip.'}
        {tab === 'changes' && 'Years the Wikidata check changed: when the text first became available to read. Keep them, or put the old year back (it then stays yours).'}
      </p>
      {tab === 'changes' && (
        <div className="review-list">
          {changes.map((c) => <ChangeItem key={c.bookId} c={c} book={ix.books.get(c.bookId)!} />)}
          {!changes.length && <div className="empty">No year changes to look at.</div>}
        </div>
      )}
      {tab !== 'changes' && shown.length === 0 && <div className="empty">Nothing here. {items.length === 0 && <Link to="/settings" className="alink">Run the lookup from Settings</Link>}</div>}
      <div className="review-list">
        {shown.map((it) => {
          const b = ix.books.get(it.bookId)!;
          return it.kind === 'year' ? <YearItem key={it.bookId} item={it} book={b} /> : it.kind === 'wdyear' ? <WdYearItem key={it.bookId} item={it} book={b} /> : <MatchItem key={it.bookId} item={it} book={b} sure={sureIds.has(it.bookId)} />;
        })}
      </div>
    </div>
  );
}
