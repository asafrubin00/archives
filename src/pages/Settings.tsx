import { useState } from 'react';
import { Icon } from '../components/ui';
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
