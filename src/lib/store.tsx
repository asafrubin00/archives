import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { adapter, emptyData, mode } from './db';
import { addToOutbox, dropSent, isOffline, loadCopy, outbox, saveCopy, serial, type Pending } from './offline';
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
  /** Set while working from the copy on this device: when that copy was made, and how many changes are waiting. */
  offline: { since: string; waiting: number } | null;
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

  const [offline, setOffline] = useState<{ since: string; waiting: number } | null>(null);
  const writesSinceLoad = useRef(0);
  const offlineRef = useRef(offline);
  offlineRef.current = offline;

  /** Sends changes made offline, oldest first. Stops at the first one that still can't go. */
  const flush = useCallback(() => serial(async () => {
    const list = await outbox();
    if (!list.length) return true;
    let sent = 0;
    for (const p of list) {
      try {
        for (const [t, rows] of p.ups) await adapter.upsert(t, rows as never[]);
        for (const [t, ids] of p.dels) await adapter.remove(t, ids);
        sent++;
      } catch (e) {
        if (!isOffline(e)) { sent++; continue; } // the database refused it: drop it rather than block everything behind it
        break;
      }
    }
    await dropSent(sent);
    const left = (await outbox()).length;
    if (!left && sent) setToast({ id: Date.now(), text: `Back online: ${sent} change${sent > 1 ? 's' : ''} synced` });
    return !left;
  }), []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // Open straight away from the copy on this device, then refresh from the server
      const copy = mode === 'cloud' ? await loadCopy() : null;
      if (copy && !cancelled) { setData(copy.data); setLoading(false); }
      try {
        if (mode === 'cloud') await flush();
        writesSinceLoad.current = 0;
        let d = await adapter.loadAll();
        if (writesSinceLoad.current) { await new Promise((r) => setTimeout(r, 1200)); d = await adapter.loadAll(); }
        if (cancelled) return;
        setData(d); setLoading(false); setOffline(null);
      } catch (e) {
        if (cancelled) return;
        if (copy) setOffline({ since: copy.at, waiting: (await outbox()).length }); // keep working from the device copy
        else { setError((e as Error).message); setLoading(false); }
      }
    })();
    return () => { cancelled = true; };
  }, [flush]);

  // Keep the device copy up to date (cloud mode; local mode already lives on the device)
  useEffect(() => {
    if (mode !== 'cloud' || loading) return;
    const t = setTimeout(() => void saveCopy(data), 1500);
    return () => clearTimeout(t);
  }, [data, loading]);

  // Connection back: send what's waiting
  useEffect(() => {
    if (mode !== 'cloud') return;
    const on = () => void flush().then((ok) => { if (ok) setOffline(null); });
    window.addEventListener('online', on);
    const t = setInterval(() => { if (navigator.onLine) on(); }, 60_000);
    return () => { window.removeEventListener('online', on); clearInterval(t); };
  }, [flush]);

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
    writesSinceLoad.current++;
    const ups = new Map<TableName, Row[]>();
    const dels = new Map<TableName, string[]>();
    for (const s of states) {
      if (s.row) ups.set(s.table, [...(ups.get(s.table) ?? []), s.row]);
      else dels.set(s.table, [...(dels.get(s.table) ?? []), s.id]);
    }
    // Parents before children on create; children before parents on delete
    const order: TableName[] = ['bk_authors', 'bk_series', 'bk_tags', 'bk_lists', 'bk_fields', 'bk_books', 'bk_book_authors', 'bk_book_tags', 'bk_list_items', 'bk_settings', 'bk_cache', 'bk_reading_state', 'bk_annotations'];
    const pending: Pending = {
      at: now(),
      ups: order.filter((t) => ups.has(t)).map((t) => [t, ups.get(t)!]),
      dels: [...order].reverse().filter((t) => dels.has(t)).map((t) => [t, dels.get(t)!]),
    };
    const queue = async () => {
      await serial(() => addToOutbox(pending));
      const waiting = (await outbox()).length;
      if (!offlineRef.current) setToast({ id: Date.now(), text: 'Offline: your changes are saved on this device and will sync when you’re back online' });
      setOffline((o) => ({ since: o?.since ?? now(), waiting }));
      return true;
    };
    // Changes already waiting go first, so this one waits its turn behind them
    if (mode === 'cloud' && (await outbox()).length) { await queue(); void flush().then((ok) => { if (ok) setOffline(null); }); return true; }
    try {
      for (const [t, rows] of pending.ups) await adapter.upsert(t, rows as never[]);
      for (const [t, ids] of pending.dels) await adapter.remove(t, ids);
      return true;
    } catch (e) {
      if (mode === 'cloud' && isOffline(e)) return queue();
      setData((d) => applyStates(d, old));
      say(`Couldn't save: ${(e as Error).message}`, { error: true });
      return false;
    }
  }, [say, flush]);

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
    setting, saveSetting, toast, say, offline,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
