import { EpubBulk, StorageMeter } from '../components/Epub';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../components/ui';
import { useEnricher } from '../lib/enrich';
import { mode } from '../lib/db';
import { planImport, readSheet, type ImportPlan } from '../lib/importSheet';
import { useOps } from '../lib/ops';
import { useStore } from '../lib/store';
import { plural } from '../lib/util';

/** Settings → Import: reads Books.xlsx (or any .xlsx / .csv with Title, Author, Year, Status columns), previews, then imports. */
export function Settings() {
  const { data, undo } = useStore();
  const ops = useOps();
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [file, setFile] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  const read = async (f: File) => {
    setErr(''); setDone(null); setFile(f.name);
    try {
      const XLSX = await import('xlsx');
      const wb = XLSX.read(await f.arrayBuffer());
      const rows = wb.SheetNames.flatMap((n) => readSheet(n, XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[n], { defval: null })));
      if (!rows.length) { setErr('No books found. The sheet needs a Title (or Book Title) column.'); return; }
      setPlan(planImport(rows, { books: data.bk_books, authors: data.bk_authors, bookAuthors: data.bk_book_authors, tags: data.bk_tags, bookTags: data.bk_book_tags }));
    } catch (e) { setErr(`Couldn't read that file: ${(e as Error).message}`); }
  };

  return (
    <div className="page" style={{ maxWidth: 720, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <h1>Settings &amp; import</h1>
      <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="row"><b>Import a spreadsheet</b><span className="spacer" /><span className="faint">{mode === 'cloud' ? 'Saving to your account' : 'Browser-only mode: saved on this device'}</span></div>
        <p className="muted" style={{ margin: 0 }}>Your Books.xlsx, or any .xlsx / .csv with Title, Author, Year and Status columns. Importing again updates what’s there and never overwrites your edits.</p>
        <label className="btn" style={{ alignSelf: 'flex-start' }}>
          <Icon name="plus" size={13} />Choose file
          <input type="file" accept=".xlsx,.xls,.csv" className="sr" onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ''; }} />
        </label>
        {err && <p style={{ color: 'var(--danger)', margin: 0 }}>{err}</p>}
        {plan && !done && (
          <>
            <div className="faint">{file}</div>
            <div className="stats">
              <div className="stat"><b className="num">{plan.newBooks.length}</b><span>new books</span></div>
              <div className="stat"><b className="num">{plan.updates.length}</b><span>updated</span></div>
              <div className="stat"><b className="num">{plan.newAuthors.length}</b><span>new authors</span></div>
              <div className="stat"><b className="num">{plan.unchanged}</b><span>unchanged</span></div>
            </div>
            {plan.flags.length > 0 && (
              <>
                <b style={{ fontSize: 12 }}>Worth a look ({plan.flags.length})</b>
                <div className="flag-list">
                  {plan.flags.map((f, i) => <div key={i}><b style={{ flex: 1 }}>{f.title}</b><span className="muted">{f.author || '—'}</span><span style={{ color: 'var(--accent)' }}>{f.reason}</span></div>)}
                </div>
                <span className="faint" style={{ fontSize: 12 }}>These still import. Fix them in the Library afterwards (e.g. type “750 BC” as the year).</span>
              </>
            )}
            <div className="row">
              <button type="button" className="btn ghost" onClick={() => setPlan(null)}>Cancel</button>
              <button type="button" className="btn primary" disabled={busy || (!plan.newBooks.length && !plan.updates.length && !plan.newBookAuthors.length)} onClick={async () => {
                setBusy(true);
                await ops.applyImport(plan);
                setBusy(false);
                setDone(`Imported ${plural(plan.newBooks.length, 'new book')}, updated ${plan.updates.length}.`);
                setPlan(null);
              }}>{busy ? 'Importing…' : 'Import'}</button>
            </div>
          </>
        )}
        {done && <div className="row"><span>{done}</span><button type="button" className="btn" onClick={() => { undo(); setDone(null); }}><Icon name="undo" size={13} />Undo import</button></div>}
      </section>
      <FillIn />
      <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <b>EPUBs</b>
        <p className="muted" style={{ margin: 0 }}>Add many EPUBs at once. Each is matched to a book you already have, or added as a new one. To add one to a single book, use Attach EPUB on that book.</p>
        <div className="row" style={{ alignItems: 'flex-start', gap: 14, flexWrap: 'wrap' }}><EpubBulk /><StorageMeter /></div>
      </section>
      <section className="panel">
        <b>Your library</b>
        <div className="stats" style={{ marginTop: 10 }}>
          <div className="stat"><b className="num">{data.bk_books.length}</b><span>books</span></div>
          <div className="stat"><b className="num">{data.bk_authors.length}</b><span>authors</span></div>
          <div className="stat"><b className="num">{data.bk_lists.length}</b><span>lists</span></div>
          <div className="stat"><b className="num">{data.bk_tags.length}</b><span>tags</span></div>
        </div>
      </section>
    </div>
  );
}

/** Settings → Fill in details: looks every book up on Open Library, in the background. */
function FillIn() {
  const { data, setting } = useStore();
  const needsRepair = !setting('repair.series.v1', false);
  const en = useEnricher();
  const s = en.state;
  const looked = new Set(data.bk_cache.filter((r) => r.source === 'match').map((r) => r.id.slice(6)));
  const remaining = data.bk_books.filter((b) => !looked.has(b.id) && !b.ol_work_id).length;
  const toCheck = data.bk_cache.filter((r) => r.source === 'review' || r.source === 'wdlog').length;
  const yearChecked = new Set(data.bk_cache.filter((r) => r.source === 'wd').map((r) => r.id.slice(3)));
  const yearsLeft = data.bk_books.filter((b) => !yearChecked.has(b.id)).length;
  const fromWikidata = data.bk_books.filter((b) => b.pub_year_source === 'wikidata').length;
  const covers = data.bk_books.filter((b) => b.cover_url).length;
  const pct = s.total ? Math.round((s.done / s.total) * 100) : 0;
  const mins = Math.max(1, Math.round((remaining * 2.4 + yearsLeft * 1.3) / 60));
  return (
    <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="row"><b>Fill in details from Open Library</b><span className="spacer" />{toCheck > 0 && <Link to="/review" className="btn">To check <b>{toCheck}</b></Link>}</div>
      <p className="muted" style={{ margin: 0 }}>Covers, page counts, descriptions and author details from Open Library; then every year is checked against Wikidata. Fills empty fields only, and never touches a year you've typed. Anything it isn't sure about waits in “To check”.</p>
      <p className="faint" style={{ margin: 0, fontSize: 12 }}><b>The year rule:</b> one book = one work, not an edition. Its year is when the text was first available to the public to read — a magazine serial counts, the original language counts (Crime and Punishment → 1866). Works never published in that sense, like the Iliad, use when they were written, marked “c.”.</p>
      <div className="stats">
        <div className="stat"><b className="num">{remaining}</b><span>still to look up</span></div>
        <div className="stat"><b className="num">{covers}</b><span>books with covers</span></div>
        <div className="stat"><b className="num">{toCheck}</b><span>to check</span></div>
        <div className="stat"><b className="num">{fromWikidata}</b><span>years from Wikidata</span></div>
      </div>
      {s.running && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="row" style={{ fontSize: 12 }}><span className="muted">{s.phase === 'authors' ? 'Authors' : s.phase === 'years' ? 'Years (Wikidata)' : 'Books'} {s.done} of {s.total}</span><span className="faint clip" style={{ flex: 1 }}>{s.current}</span><span className="num">{pct}%</span></div>
          <div className="bar"><span style={{ width: `${pct}%`, transition: 'width .4s' }} /></div>
          {s.phase === 'books' && <span className="faint" style={{ fontSize: 12 }}>Filled in {s.applied} · to check {s.review} · not found {s.none}. Keep this tab open; you can use the rest of the app meanwhile.</span>}
        </div>
      )}
      {s.error && <p style={{ color: 'var(--danger)', margin: 0 }}>{s.error}. Press Start to carry on where it stopped.</p>}
      <div className="row">
        {s.running
          ? <button type="button" className="btn" onClick={en.pause}>Pause</button>
          : (() => {
            const authorsLeft = data.bk_authors.some((a) => a.ol_author_id && !data.bk_cache.some((r) => r.id === `author:${a.id}`));
            if (remaining === 0 && yearsLeft === 0 && !authorsLeft && !needsRepair) return <span className="muted">Everything’s been looked up. New books get looked up when you press Start again.</span>;
            return <button type="button" className="btn primary" onClick={en.start}>{remaining < data.bk_books.length ? 'Carry on' : 'Start'}</button>;
          })()}
        {!s.running && (remaining > 0 || yearsLeft > 0) && <span className="faint" style={{ fontSize: 12 }}>About {mins} min: {remaining} books to look up, {yearsLeft} years to check (about one request a second).</span>}
      </div>
    </section>
  );
}
