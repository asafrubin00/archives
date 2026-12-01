import { useStore } from '../lib/store';
import type { Book } from '../lib/types';
import { Cover } from './ui';

export function BookGrid({ books, onOpen }: { books: Book[]; onOpen(id: string): void }) {
  const { ix } = useStore();
  if (!books.length) return <div className="empty">No books here yet.</div>;
  return (
    <div className="grid">
      {books.map((b) => (
        <button key={b.id} type="button" className="gcard" onClick={() => onOpen(b.id)} aria-label={`Open ${b.title}`}>
          <span style={{ position: 'relative', display: 'block' }}>
            <Cover book={b} w="100%" />
            {b.progress > 0 && <span className="strip" style={{ width: `${b.progress}%` }} />}
          </span>
          <span className="gt">{b.title}</span>
          <span className="ga">{(ix.authorsByBook.get(b.id) ?? []).map((a) => a.name).join(', ') || '—'}</span>
        </button>
      ))}
    </div>
  );
}
