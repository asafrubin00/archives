import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { readEpubMeta, normaliseAuthor, type EpubMeta } from '../lib/epubmeta';
import { fmtSize, GB, removeEpub, storageUsage, uploadEpub } from '../lib/files';
import { authorScore, bestTitleScore } from '../lib/match';
import { useOps } from '../lib/ops';
import { useStore } from '../lib/store';
import type { Book } from '../lib/types';
import { now } from '../lib/util';
import { Icon, Modal } from './ui';

const ACCEPT = '.epub,application/epub+zip';

/** Fills only what's empty on the book: never overwrites anything you or the lookups have set. */
function gapsFrom(b: Book, m: EpubMeta): Partial<Book> {
  const p: Partial<Book> = {};
  if (!b.language && m.language) p.language = m.language;
  if (!b.subtitle && m.subtitle) p.subtitle = m.subtitle;
  return p;
}

/** Read / Attach / Replace / Remove for one book. */
export function EpubControls({ b, compact }: { b: Book; compact?: boolean }) {
  const { commit, ix, say } = useStore();
  const ops = useOps();
  const nav = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const attach = async (file: File) => {
    setBusy('Reading file…');
    try {
      let meta: EpubMeta | null = null;
      try { meta = await readEpubMeta(file); } catch { /* still upload; it may be a slightly odd EPUB */ }
      setBusy('Uploading… 0%');
      const fields = await uploadEpub(b.id, file, (f) => setBusy(`Uploading… ${Math.round(f * 100)}%`));
      const cur = ix.books.get(b.id) ?? b;
      if (cur.epub_key && cur.epub_key !== fields.epub_key) await removeEpub(cur).catch(() => undefined);
      await commit(cur.epub_key ? 'EPUB replaced' : 'EPUB attached', [{ table: 'bk_books', before: cur, after: { ...cur, ...(meta ? gapsFrom(cur, meta) : {}), ...fields, updated_at: now() } }], { noUndo: true });
      if (meta?.authors.length && !(ix.authorsByBook.get(b.id) ?? []).length) await ops.setAuthors(b.id, meta.authors.map(normaliseAuthor));
    } catch (e) { say((e as Error).message, { error: true }); }
    setBusy(null);
  };
  const remove = async () => {
    if (!window.confirm(`Remove the EPUB from “${b.title}”? The file is deleted from storage. Your bookmarks and reading position stay.`)) return;
    setBusy('Removing…');
    try {
      await removeEpub(b);
      await commit('EPUB removed', [{ table: 'bk_books', before: b, after: { ...b, epub_key: null, epub_size: null, epub_sha256: null, updated_at: now() } }], { noUndo: true });
    } catch (e) { say((e as Error).message, { error: true }); }
    setBusy(null);
  };
  return (
    <>
      <input ref={input} type="file" accept={ACCEPT} hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void attach(f); }} />
      {busy ? <span className="faint" style={{ fontSize: 12, padding: '4px 0' }}>{busy}</span>
        : b.epub_key ? (
          <>
            <button type="button" className="btn primary" onClick={() => nav(`/read/${b.id}`)}><Icon name="book" size={13} />{b.progress > 0 && b.progress < 100 ? `Continue · ${b.progress}%` : 'Read'}</button>
            {!compact && <div className="row" style={{ gap: 4 }}>
              <button type="button" className="btn ghost" style={{ fontSize: 11 }} onClick={() => input.current?.click()}>Replace EPUB</button>
              <button type="button" className="btn ghost" style={{ fontSize: 11 }} onClick={() => void remove()}>Remove</button>
            </div>}
            {!compact && b.epub_size && <span className="faint" style={{ fontSize: 11 }}>EPUB · {fmtSize(b.epub_size)}</span>}
          </>
        ) : <button type="button" className="btn" onClick={() => input.current?.click()}><Icon name="upload" size={13} />Attach EPUB</button>}
    </>
  );
}

interface Row { file: File; meta: EpubMeta | null; error?: string; target: string | 'new' | 'skip'; done?: 'ok' | string }

/** Settings → Add EPUBs: pick many files; each is matched to a book in your library or added as a new one. */
export function EpubBulk() {
  const store = useStore();
  const { data, ix } = store;
  const ops = useOps();
  const opsRef = useRef(ops); opsRef.current = ops;
  const storeRef = useRef(store); storeRef.current = store;
  const input = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [reading, setReading] = useState(false);
  const [running, setRunning] = useState<string | null>(null);

  const pick = async (files: File[]) => {
    setReading(true);
    const out: Row[] = [];
    for (const file of files) {
      try {
        const meta = await readEpubMeta(file);
        const authors = meta.authors.map(normaliseAuthor);
        let best: { b: Book; s: number } | null = null;
        for (const b of data.bk_books) {
          const t = bestTitleScore(b.title, meta.title);
          if (t < 0.85) continue;
          const s = t * 0.7 + authorScore((ix.authorsByBook.get(b.id) ?? []).map((a) => a.name), authors) * 0.3;
          if (!best || s > best.s) best = { b, s };
        }
        out.push({ file, meta: { ...meta, authors }, target: best && best.s >= 0.8 ? best.b.id : 'new' });
      } catch (e) { out.push({ file, meta: null, error: (e as Error).message || 'Not a readable EPUB', target: 'skip' }); }
      setRows([...out]);
    }
    setReading(false);
  };

  const run = async () => {
    if (!rows) return;
    const todo = rows.map((r, i) => [r, i] as const).filter(([r]) => r.target !== 'skip' && !r.done);
    let n = 0;
    for (const [r, i] of todo) {
      n++;
      setRunning(`Uploading ${n} of ${todo.length}: ${r.meta?.title ?? r.file.name}`);
      try {
        let book: Book | undefined;
        if (r.target === 'new') {
          book = await opsRef.current.addBook({ title: r.meta!.title, authors: r.meta!.authors, year: null, status: 'unread' });
        } else book = storeRef.current.ix.books.get(r.target);
        if (!book) throw new Error('Book not found');
        const fields = await uploadEpub(book.id, r.file, (f) => setRunning(`Uploading ${n} of ${todo.length}: ${r.meta?.title ?? r.file.name} · ${Math.round(f * 100)}%`));
        if (book.epub_key && book.epub_key !== fields.epub_key) await removeEpub(book).catch(() => undefined);
        await storeRef.current.commit('EPUB attached', [{ table: 'bk_books', before: book, after: { ...book, ...(r.meta ? gapsFrom(book, r.meta) : {}), ...fields, updated_at: now() } }], { quiet: true, noUndo: true });
        r.done = 'ok';
      } catch (e) { r.done = (e as Error).message; }
      setRows((cur) => cur && cur.map((x, j) => (j === i ? { ...r } : x)));
      await new Promise((res) => setTimeout(res, 0)); // let the library catch up before the next file
    }
    setRunning(null);
    const added = todo.filter(([r]) => r.target === 'new' && r.done === 'ok').length;
    storeRef.current.say(`EPUBs added${added ? `. ${added} new book${added > 1 ? 's' : ''}: run Look up on the Library page to fill in their details` : ''}`);
  };

  const sorted = [...data.bk_books].sort((a, b) => a.title.localeCompare(b.title));
  return (
    <>
      <input ref={input} type="file" accept={ACCEPT} multiple hidden onChange={(e) => { const fs = [...(e.target.files ?? [])]; e.target.value = ''; if (fs.length) void pick(fs); }} />
      <button type="button" className="btn" onClick={() => input.current?.click()}><Icon name="upload" size={13} />Add EPUBs…</button>
      {rows && (
        <Modal title="Add EPUBs" wide onClose={() => { if (!running) setRows(null); }}>
          <div className="muted" style={{ fontSize: 12 }}>{reading ? `Reading ${rows.length} file${rows.length > 1 ? 's' : ''}…` : 'Each file is matched to a book you already have, by title and author. Change any match, or skip it.'}</div>
          <div style={{ maxHeight: '55vh', overflowY: 'auto', border: '1px solid var(--line)', borderRadius: 8 }}>
            <table className="mini-table">
              <thead><tr><th>File</th><th style={{ width: '45%' }}>Goes to</th><th style={{ width: 70 }} /></tr></thead>
              <tbody>
                {rows.map((r, i) => {
                  const tb = r.target !== 'new' && r.target !== 'skip' ? ix.books.get(r.target) : undefined;
                  return (
                    <tr key={i} style={{ cursor: 'default' }}>
                      <td><b style={{ overflowWrap: 'anywhere' }}>{r.meta?.title ?? r.file.name}</b><div className="faint" style={{ fontSize: 11 }}>{r.meta?.authors.join(', ') || r.error} · {fmtSize(r.file.size)}</div></td>
                      <td>
                        <select className="input" style={{ width: '100%' }} disabled={!!running || !!r.done || !r.meta} value={r.target} aria-label="Goes to"
                          onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, target: e.target.value } : x)))}>
                          <option value="new">New book</option>
                          <option value="skip">Skip</option>
                          {sorted.map((b) => <option key={b.id} value={b.id}>{b.title}{b.epub_key ? ' (has EPUB: replace)' : ''}</option>)}
                        </select>
                        {tb?.epub_key && !r.done && <div className="faint" style={{ fontSize: 11, color: 'var(--accent)' }}>Replaces its current EPUB</div>}
                      </td>
                      <td style={{ fontSize: 12 }}>{r.done === 'ok' ? <span style={{ color: '#6FA36B' }}>Done</span> : r.done ? <span style={{ color: 'var(--danger)' }} title={r.done}>Failed</span> : ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {rows.some((r) => r.done && r.done !== 'ok') && <div style={{ fontSize: 12, color: 'var(--danger)' }}>{rows.find((r) => r.done && r.done !== 'ok')!.done}</div>}
          <div className="row">
            <span className="faint" style={{ fontSize: 12 }}>{running ?? `${rows.filter((r) => r.target !== 'skip' && !r.done).length} to add`}</span>
            <span className="spacer" />
            <button type="button" className="btn ghost" disabled={!!running} onClick={() => setRows(null)}>{rows.every((r) => r.done || r.target === 'skip') ? 'Close' : 'Cancel'}</button>
            <button type="button" className="btn primary" disabled={reading || !!running || !rows.some((r) => r.target !== 'skip' && !r.done)} onClick={() => void run()}>Add</button>
          </div>
        </Modal>
      )}
    </>
  );
}

/** Settings: how much of the free 10 GB the EPUBs use. */
export function StorageMeter() {
  const [u, setU] = useState<{ bytes: number; files: number; limit: number } | null | 'err' | 'wait'>('wait');
  const [err, setErr] = useState('');
  useEffect(() => { storageUsage().then(setU).catch((e: Error) => { setU('err'); setErr(e.message); }); }, []);
  if (u === 'wait') return <span className="faint" style={{ fontSize: 12 }}>Checking storage…</span>;
  if (u === null) return <span className="faint" style={{ fontSize: 12 }}>Local mode: EPUBs are kept on this device only.</span>;
  if (u === 'err') return <span className="faint" style={{ fontSize: 12 }}>{err}</span>;
  const pct = Math.min(100, (u.bytes / u.limit) * 100);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxWidth: 360 }}>
      <span className="bar"><span style={{ width: `${pct}%`, background: u.bytes > 8 * GB ? 'var(--danger)' : undefined }} /></span>
      <span className="faint" style={{ fontSize: 12 }}>{fmtSize(u.bytes)} of 10 GB · {u.files} file{u.files === 1 ? '' : 's'}{u.bytes > 8 * GB ? ' · getting full' : ''}</span>
    </div>
  );
}

