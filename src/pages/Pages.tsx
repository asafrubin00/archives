import { Link, useParams } from 'react-router-dom';
import { DetailsBody } from '../components/Details';
import { Cover } from '../components/ui';
import { yearLabel } from '../lib/dates';
import { useStore } from '../lib/store';
import { STATUS_COLOR, STATUS_LABEL } from '../lib/types';

export function BookPage() {
  const { id } = useParams();
  const { ix } = useStore();
  const b = id ? ix.books.get(id) : undefined;
  if (!b) return <div className="empty">That book isn’t in your library. <Link to="/library" className="alink">Back to the Library</Link></div>;
  const authors = ix.authorsByBook.get(b.id) ?? [];
  return (
    <div className="page" style={{ maxWidth: 640 }}>
      <div className="row" style={{ gap: 14, alignItems: 'flex-end', marginBottom: 14 }}>
        <Cover book={b} w={96} h={144} fontSize={13} />
        <div>
          <h1 style={{ margin: 0, fontFamily: 'var(--serif)', fontSize: 26 }}>{b.title}</h1>
          {b.subtitle && <div className="muted">{b.subtitle}</div>}
          <div style={{ marginTop: 4 }}>{authors.map((a, i) => <span key={a.id}>{i > 0 && ', '}<Link className="alink" to={`/author/${a.id}`}>{a.name}</Link></span>)}{b.pub_year !== null && <span className="muted"> · {yearLabel(b.pub_year, b.pub_year_approx)}</span>}</div>
          <div className="row" style={{ marginTop: 6, gap: 6 }}><span className="dot" style={{ background: STATUS_COLOR[b.status] }} />{STATUS_LABEL[b.status]}</div>
        </div>
      </div>
      <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}><DetailsBody b={b} /></div>
    </div>
  );
}

/** Stage 1 stand-in for the oak table: what you're reading, compact. */
export function ReadingNow() {
  const { data, ix } = useStore();
  const reading = data.bk_books.filter((b) => b.status === 'reading');
  return (
    <div className="page">
      <h1>Reading Now</h1>
      <p className="muted" style={{ marginTop: -6 }}>The oak table arrives in Stage 6. For now, here’s what you’re reading.</p>
      {reading.length ? (
        <div className="grid" style={{ padding: 0, gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))' }}>
          {reading.map((b) => (
            <Link key={b.id} to={`/book/${b.id}`} className="gcard">
              <Cover book={b} w="100%" />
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

export function AuthorStub() {
  const { id } = useParams();
  const { ix } = useStore();
  const a = id ? ix.authors.get(id) : undefined;
  const books = (a && ix.booksByAuthor.get(a.id)) ?? [];
  if (!a) return <Placeholder title="Authors" stage={3} />;
  return (
    <div className="page">
      <h1 style={{ fontFamily: 'var(--serif)', fontSize: 24 }}>{a.name}</h1>
      <p className="muted" style={{ marginTop: -6 }}>The full author page arrives in Stage 3. Books in your library:</p>
      <div className="panel" style={{ padding: 6 }}>
        {books.map((id) => ix.books.get(id)).filter(Boolean).sort((x, y) => (x!.pub_year ?? 9999) - (y!.pub_year ?? 9999)).map((b) => (
          <Link key={b!.id} to={`/book/${b!.id}`} className="row" style={{ height: 32, padding: '0 8px', borderBottom: '1px solid var(--line-soft)' }}>
            <span className="num faint" style={{ width: 70 }}>{yearLabel(b!.pub_year, b!.pub_year_approx)}</span>
            <b style={{ flex: 1 }}>{b!.title}</b>
            <span className="dot" style={{ background: STATUS_COLOR[b!.status] }} />{STATUS_LABEL[b!.status]}
          </Link>
        ))}
      </div>
    </div>
  );
}
