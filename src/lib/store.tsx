import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { adapter, emptyData } from './db';
import type { Annotation, Author, Book, DataSet, ReadingState, Row, Setting, TableName } from './types';
import { nameKey, now } from './util';

/** One row changing: created (before null), deleted (after null) or edited. Undo swaps before and after. */
export interface Change { table: TableName; before: Row | null; after: Row | null }
interface Step { label: string; changes: Change[] }

export interface Indexes {
  books: Map<string, Book>;
  authors: Map<string, Author>;
  authorByKey: Map<string, Author>;
  authorsByBook: Map<string, Author[]>;
  booksByAuthor: Map<string, string[]>;
  tagsByBook: Map<string, string[]>;
  booksByTag: Map<string, string[]>;
  itemsByList: Map<string, { book_id: string; position: number; id: string }[]>;
  listsByBook: Map<string, string[]>;
  settings: Map<string, unknown>;
  series: Map<string, { id: string; name: string }>;
  readingState: Map<string, ReadingState>;
  annotationsByBook: Map<string, Annotation[]>;
}

interface Toast { id: number; text: string; undo?: boolean; error?: boolean }

interface Store {
  data: DataSet;
  ix: Indexes;
  loading: boolean;
  error: string | null;
  /** quiet: no message; noUndo: background bookkeeping that shouldn't sit on the undo stack. */
  commit(label: string, changes: Change[], opts?: { quiet?: boolean; noUndo?: boolean }): Promise<void>;
  undo(): void;
  redo(): void;
  canUndo: boolean;
  canRedo: boolean;
  setting<T>(key: string, fallback: T): T;
  saveSetting(key: string, value: unknown): void;
  toast: Toast | null;
  say(text: string, opts?: { undo?: boolean; error?: boolean }): void;
}

const Ctx = createContext<Store | null>(null);
export const useStore = () => {
  const s = useContext(Ctx);
  if (!s) throw new Error('useStore outside StoreProvider');
  return s;
};

function buildIndexes(d: DataSet): Indexes {
  const books = new Map(d.bk_books.map((b) => [b.id, b]));
  const authors = new Map(d.bk_authors.map((a) => [a.id, a]));
  const authorByKey = new Map(d.bk_authors.map((a) => [nameKey(a.name), a]));
  const authorsByBook = new Map<string, Author[]>();
  const booksByAuthor = new Map<string, string[]>();
  for (const ba of [...d.bk_book_authors].sort((a, b) => a.position - b.position)) {
    const a = authors.get(ba.author_id);
    if (!a || !books.has(ba.book_id)) continue;
    authorsByBook.set(ba.book_id, [...(authorsByBook.get(ba.book_id) ?? []), a]);
    booksByAuthor.set(a.id, [...(booksByAuthor.get(a.id) ?? []), ba.book_id]);
  }
  const tagsByBook = new Map<string, string[]>();
  const booksByTag = new Map<string, string[]>();
  for (const bt of d.bk_book_tags) {
    tagsByBook.set(bt.book_id, [...(tagsByBook.get(bt.book_id) ?? []), bt.tag_id]);
    booksByTag.set(bt.tag_id, [...(booksByTag.get(bt.tag_id) ?? []), bt.book_id]);
  }
  const itemsByList = new Map<string, { book_id: string; position: number; id: string }[]>();
  const listsByBook = new Map<string, string[]>();
  for (const li of d.bk_list_items) {
    itemsByList.set(li.list_id, [...(itemsByList.get(li.list_id) ?? []), li]);
    listsByBook.set(li.book_id, [...(listsByBook.get(li.book_id) ?? []), li.list_id]);
  }
  for (const v of itemsByList.values()) v.sort((a, b) => a.position - b.position);
  const settings = new Map(d.bk_settings.map((s) => [s.id, s.value]));
  const series = new Map(d.bk_series.map((x) => [x.id, x]));
  const readingState = new Map(d.bk_reading_state.map((r) => [r.book_id, r]));
  const annotationsByBook = new Map<string, Annotation[]>();
  for (const a of d.bk_annotations) annotationsByBook.set(a.book_id, [...(annotationsByBook.get(a.book_id) ?? []), a]);
  return { books, authors, authorByKey, authorsByBook, booksByAuthor, tagsByBook, booksByTag, itemsByList, listsByBook, settings, series, readingState, annotationsByBook };
}

/** Applies row states to a data set, returning a new one (only the touched tables are copied). */
export function applyStates(d: DataSet, states: { table: TableName; id: string; row: Row | null }[]): DataSet {
  const next = { ...d } as Record<TableName, Row[]>;
  const byTable = new Map<TableName, Map<string, Row | null>>();
  for (const s of states) { if (!byTable.has(s.table)) byTable.set(s.table, new Map()); byTable.get(s.table)!.set(s.id, s.row); }
  for (const [t, m] of byTable) {
    const kept = (next[t] as Row[]).filter((r) => !m.has(r.id));
    for (const row of m.values()) if (row) kept.push(row);
    next[t] = kept;
  }
  return next as unknown as DataSet;
}

const rowId = (c: Change) => (c.after ?? c.before)!.id;

export function StoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<DataSet>(emptyData);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const undoStack = useRef<Step[]>([]);
  const redoStack = useRef<Step[]>([]);
  const [, bump] = useState(0);
  const dataRef = useRef(data);
  dataRef.current = data;

  useEffect(() => {
    adapter.loadAll().then((d) => { setData(d); setLoading(false); }).catch((e: Error) => { setError(e.message); setLoading(false); });
  }, []);

  const say = useCallback((text: string, opts: { undo?: boolean; error?: boolean } = {}) => {
    setToast({ id: Date.now(), text, ...opts });
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast((cur) => (cur?.id === toast.id ? null : cur)), toast.undo ? 7000 : 4000);
    return () => clearTimeout(t);
  }, [toast]);

  /** Shows the new state at once, then saves it; if saving fails, puts the old state back. */
  const persist = useCallback(async (changes: Change[], forward: boolean) => {
    const states = changes.map((c) => ({ table: c.table, id: rowId(c), row: forward ? c.after : c.before }));
    const old = changes.map((c) => ({ table: c.table, id: rowId(c), row: forward ? c.before : c.after }));
    setData((d) => applyStates(d, states));
    try {
      const ups = new Map<TableName, Row[]>();
      const dels = new Map<TableName, string[]>();
      for (const s of states) {
        if (s.row) ups.set(s.table, [...(ups.get(s.table) ?? []), s.row]);
        else dels.set(s.table, [...(dels.get(s.table) ?? []), s.id]);
      }
      // Parents before children on create; children before parents on delete
      const order: TableName[] = ['bk_authors', 'bk_series', 'bk_tags', 'bk_lists', 'bk_fields', 'bk_books', 'bk_book_authors', 'bk_book_tags', 'bk_list_items', 'bk_settings', 'bk_cache', 'bk_reading_state', 'bk_annotations'];
      for (const t of order) if (ups.has(t)) await adapter.upsert(t, ups.get(t)! as never[]);
      for (const t of [...order].reverse()) if (dels.has(t)) await adapter.remove(t, dels.get(t)!);
      return true;
    } catch (e) {
      setData((d) => applyStates(d, old));
      say(`Couldn't save: ${(e as Error).message}`, { error: true });
      return false;
    }
  }, [say]);

  const commit = useCallback(async (label: string, changes: Change[], opts: { quiet?: boolean; noUndo?: boolean } = {}) => {
    const real = changes.filter((c) => JSON.stringify(c.before) !== JSON.stringify(c.after));
    if (!real.length) return;
    const ok = await persist(real, true);
    if (!ok || opts.noUndo) return;
    undoStack.current = [...undoStack.current.slice(-99), { label, changes: real }];
    redoStack.current = [];
    bump((n) => n + 1);
    if (!opts.quiet) say(label, { undo: true });
  }, [persist, say]);

  const undo = useCallback(() => {
    const step = undoStack.current.pop();
    if (!step) return;
    redoStack.current.push(step);
    bump((n) => n + 1);
    void persist(step.changes, false).then((ok) => ok && say(`Undone: ${step.label}`));
  }, [persist, say]);

  const redo = useCallback(() => {
    const step = redoStack.current.pop();
    if (!step) return;
    undoStack.current.push(step);
    bump((n) => n + 1);
    void persist(step.changes, true).then((ok) => ok && say(`Redone: ${step.label}`));
  }, [persist, say]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      e.preventDefault();
      if (e.shiftKey) redo(); else undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo]);

  const ix = useMemo(() => buildIndexes(data), [data]);

  const setting = useCallback(<T,>(k: string, fallback: T): T => (ix.settings.has(k) ? (ix.settings.get(k) as T) : fallback), [ix]);
  const saveTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const saveSetting = useCallback((k: string, value: unknown) => {
    const row: Setting = { id: k, value, updated_at: now() };
    setData((d) => applyStates(d, [{ table: 'bk_settings', id: k, row }]));
    // Settings change often (column widths while dragging): save once things settle
    clearTimeout(saveTimers.current.get(k));
    saveTimers.current.set(k, setTimeout(() => { adapter.upsert('bk_settings', [row]).catch(() => undefined); }, 600));
  }, []);

  const value: Store = {
    data, ix, loading, error, commit, undo, redo,
    canUndo: undoStack.current.length > 0, canRedo: redoStack.current.length > 0,
    setting, saveSetting, toast, say,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
