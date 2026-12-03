import { createStore, del, get, set } from 'idb-keyval';
import type { DataSet, Row, TableName } from './types';

// Working without a connection (cloud mode).
// - A copy of the whole library is kept on the device after every load and change, so the app opens instantly and
//   still opens with no signal.
// - Changes made offline (reading position, highlights, edits) wait in an outbox and are sent, in order, once the
//   connection is back.

const store = createStore('archives-offline', 'kv');

export async function saveCopy(data: DataSet) {
  try { await set('data', { at: new Date().toISOString(), data }, store); } catch { /* full or blocked: not fatal */ }
}
export async function loadCopy(): Promise<{ at: string; data: DataSet } | null> {
  try { return (await get('data', store)) ?? null; } catch { return null; }
}
export async function clearCopy() { await del('data', store).catch(() => undefined); await del('outbox', store).catch(() => undefined); }

/** One saved change: rows to write and rows to delete, already in a safe order. */
export interface Pending { at: string; ups: [TableName, Row[]][]; dels: [TableName, string[]][] }

export async function outbox(): Promise<Pending[]> { try { return (await get('outbox', store)) ?? []; } catch { return []; } }
/** Adds a change. Back-to-back writes (like your reading position on every page) fold into one entry. */
export async function addToOutbox(p: Pending) {
  const cur = await outbox();
  const last = cur[cur.length - 1];
  if (last && !last.dels.length && !p.dels.length) {
    const m = new Map(last.ups.map(([t, rows]) => [t, new Map(rows.map((r) => [r.id, r]))]));
    for (const [t, rows] of p.ups) { const tm = m.get(t) ?? new Map(); for (const r of rows) tm.set(r.id, r); m.set(t, tm); }
    // keep the table order of the first entry, then any new tables in the order they came
    const order = [...last.ups.map(([t]) => t), ...p.ups.map(([t]) => t).filter((t) => !last.ups.some(([x]) => x === t))];
    cur[cur.length - 1] = { at: p.at, ups: order.map((t) => [t, [...m.get(t)!.values()]]), dels: [] };
    await set('outbox', cur, store);
  } else await set('outbox', [...cur, p], store);
}
/** Drops the first `n` entries (the ones just sent), keeping anything added meanwhile. */
export async function dropSent(n: number) { const cur = await outbox(); await set('outbox', cur.slice(n), store); }

let chain: Promise<unknown> = Promise.resolve();
/** Runs outbox jobs one at a time, so two syncs can't trip over each other. */
export function serial<T>(job: () => Promise<T>): Promise<T> {
  const next = chain.then(job, job);
  chain = next.catch(() => undefined);
  return next;
}

/** True when a save failed because there's no connection, rather than because the database said no. */
export function isOffline(e: unknown) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  return /failed to fetch|load failed|network|networkerror|fetch failed|timed out|offline/i.test(String((e as Error)?.message ?? e));
}
