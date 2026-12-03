import { useState } from 'react';
import { EpubControls } from '../components/Epub';
import { byPosition, download, toMarkdown } from '../lib/notes';
import { compare } from '../vendor/foliate/epubcfi.js';
import { NoteRow } from './Notes';
import { Link, useParams } from 'react-router-dom';
import { DetailsBody } from '../components/Details';
import { Cover } from '../components/ui';
import { yearLabel } from '../lib/dates';
import { useStore } from '../lib/store';
import { STATUS_COLOR, STATUS_LABEL } from '../lib/types';

export function BookPage() {
  const { id } = useParams();
  const { data, ix } = useStore();
  const b = id ? ix.books.get(id) : undefined;
  if (!b) return <div className="empty">That book isn’t in your library. <Link to="/library" className="alink">Back to the Library</Link></div>;
  const authors = ix.authorsByBook.get(b.id) ?? [];
  const series = b.series_id ? ix.series.get(b.series_id) : undefined;
  const inSeries = series ? data.bk_books.filter((x) => x.series_id === series.id)
    .sort((x, y) => (x.series_index ?? 9999) - (y.series_index ?? 9999) || (x.pub_year ?? 9999) - (y.pub_year ?? 9999)) : [];
  const at = inSeries.findIndex((x) => x.id === b.id);
  const prev = at > 0 ? inSeries[at - 1] : undefined, next = at >= 0 && at < inSeries.length - 1 ? inSeries[at + 1] : undefined;
  return (
    <div className="page" style={{ maxWidth: 640 }}>
      <div className="row" style={{ gap: 14, alignItems: 'flex-end', marginBottom: 14 }}>
        <Cover book={b} w={96} h={144} fontSize={13} />
        <div>
          <h1 style={{ margin: 0, fontFamily: 'var(--serif)', fontSize: 26 }}>{b.title}</h1>
          {b.subtitle && <div className="muted">{b.subtitle}</div>}
          <div style={{ marginTop: 4 }}>{authors.map((a, i) => <span key={a.id}>{i > 0 && ', '}<Link className="alink" to={`/author/${a.id}`}>{a.name}</Link></span>)}{b.pub_year !== null && <span className="muted"> · {yearLabel(b.pub_year, b.pub_year_approx)}</span>}</div>
          <div className="row" style={{ marginTop: 6, gap: 6 }}><span className="dot" style={{ background: STATUS_COLOR[b.status] }} />{STATUS_LABEL[b.status]}</div>
          {b.epub_key && <div className="row" style={{ marginTop: 8 }}><EpubControls b={b} compact /></div>}
        </div>
      </div>
      {series && (
        <div className="row panel" style={{ padding: '6px 10px', marginBottom: 10, gap: 8, fontSize: 12 }}>
          {prev ? <Link className="alink" to={`/book/${prev.id}`}>← {prev.title}</Link> : <span className="faint">First in series</span>}
          <span className="spacer" />
          <Link className="alink" to={`/series/${series.id}`}><b>{series.name}</b> · {at + 1} of {inSeries.length}</Link>
          <span className="spacer" />
          {next ? <Link className="alink" to={`/book/${next.id}`}>{next.title} →</Link> : <span className="faint">Last in series</span>}
        </div>
      )}
      <BookNotes bookId={b.id} title={b.title} />
      <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}><DetailsBody b={b} /></div>
    </div>
  );
}

/** This book's highlights, quotes, notes and pins, in reading order. */
function BookNotes({ bookId, title }: { bookId: string; title: string }) {
  const { ix } = useStore();
  const [open, setOpen] = useState(false);
  const xs = (ix.annotationsByBook.get(bookId) ?? []).filter((a) => a.kind !== 'bookmark').sort(byPosition(compare));
  if (!xs.length) return null;
  const shown = open ? xs : xs.slice(0, 5);
  return (
    <section className="panel" style={{ marginBottom: 10, padding: '8px 10px' }}>
      <div className="row" style={{ gap: 8, marginBottom: 4 }}>
        <b>Notes &amp; highlights</b><span className="faint" style={{ fontSize: 12 }}>{xs.length}</span>
        <span className="spacer" />
        <button type="button" className="btn ghost tiny" onClick={() => download(`${title} notes.md`, toMarkdown(xs, ix))}>Export .md</button>
        <Link className="btn ghost tiny" to="/notes">All notes</Link>
      </div>
      {shown.map((a) => <NoteRow key={a.id} a={a} />)}
      {xs.length > 5 && <button type="button" className="btn ghost tiny" style={{ marginTop: 4 }} onClick={() => setOpen(!open)}>{open ? 'Show fewer' : `Show all ${xs.length}`}</button>}
    </section>
  );
}

/** Stage 1 stand-in for the oak table: what you're reading, compact. */
export function ReadingNow() {
  const { data, ix } = useStore();
  const opened = (b: { id: string; last_opened_at: string | null }) => ix.readingState.get(b.id)?.updated_at ?? b.last_opened_at ?? '';
  const reading = data.bk_books.filter((b) => b.status === 'reading').sort((a, b) => opened(b).localeCompare(opened(a)));
  return (
    <div className="page">
      <h1>Reading Now</h1>
      <p className="muted" style={{ marginTop: -6 }}>The oak table arrives in Stage 6. For now: what you’re reading, last opened first. Tap one with an EPUB to carry on.</p>
      {reading.length ? (
        <div className="grid" style={{ padding: 0, gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))' }}>
          {reading.map((b) => (
            <Link key={b.id} to={b.epub_key ? `/read/${b.id}` : `/book/${b.id}`} className="gcard" title={b.epub_key ? 'Continue reading' : 'No EPUB attached yet'}>
              <Cover book={b} w="100%" />
              {b.progress > 0 && <span className="bar" style={{ marginTop: 2 }}><span style={{ width: `${b.progress}%` }} /></span>}
              <span className="gt">{b.title}</span>
              <span className="ga">{(ix.authorsByBook.get(b.id) ?? []).map((a) => a.name).join(', ')}</span>
            </Link>
          ))}
        </div>
      ) : <div className="empty">Nothing marked as Reading yet. <Link to="/library" className="alink">Open the Library</Link></div>}
    </div>
  );
}

export function Placeholder({ title, stage }: { title: string; stage: number }) {
  return <div className="page"><h1>{title}</h1><p className="muted">Coming in Stage {stage}.</p></div>;
}
