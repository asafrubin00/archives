import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { get, set } from 'idb-keyval';
import { TABLES, type DataSet, type TableName, type Tables } from './types';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabase: SupabaseClient | null = url && key ? createClient(url, key) : null;
export const mode: 'cloud' | 'local' = supabase ? 'cloud' : 'local';

export function emptyData(): DataSet {
  return Object.fromEntries(TABLES.map((t) => [t, []])) as unknown as DataSet;
}

export interface Adapter {
  loadAll(): Promise<DataSet>;
  upsert<T extends TableName>(table: T, rows: Tables[T][]): Promise<void>;
  remove(table: TableName, ids: string[]): Promise<void>;
}

const CHUNK = 500;

/** Strip the owner column Supabase returns; the app never needs it. */
function clean<T>(row: T & { owner?: string }): T {
  const { owner: _o, ...rest } = row;
  void _o;
  return rest as T;
}

const cloudAdapter: Adapter = {
  async loadAll() {
    const out = emptyData();
    await Promise.all(TABLES.map(async (t) => {
      const rows: unknown[] = [];
      for (let from = 0; ; from += 1000) {
        // A fixed order matters: without it, pages can overlap or skip rows
        const { data, error } = await supabase!.from(t).select('*').order('id').range(from, from + 999);
        if (error) {
          if (/does not exist|schema cache|PGRST205|42P01/i.test(`${error.code} ${error.message}`)) throw new Error('SETUP');
          throw new Error(`Loading ${t}: ${error.message}`);
        }
        rows.push(...data.map(clean));
        if (data.length < 1000) break;
      }
      (out as Record<string, unknown[]>)[t] = rows;
    }));
    return out;
  },
  async upsert(table, rows) {
    // The database rejects a batch that touches the same row twice — keep only the last version of each
    const uniq = [...new Map((rows as { id: string }[]).map((r) => [r.id, r])).values()];
    for (let i = 0; i < uniq.length; i += CHUNK) {
      const { error } = await supabase!.from(table).upsert(uniq.slice(i, i + CHUNK) as never[], { onConflict: 'owner,id' });
      if (error) throw new Error(`Saving ${table}: ${error.message}`);
    }
  },
  async remove(table, ids) {
    for (let i = 0; i < ids.length; i += 150) {
      const { error } = await supabase!.from(table).delete().in('id', ids.slice(i, i + 150));
      if (error) throw new Error(`Deleting from ${table}: ${error.message}`);
    }
  },
};

/** Browser-only mode (no Supabase configured): everything lives in IndexedDB on this device. */
const localAdapter: Adapter = {
  async loadAll() {
    const out = emptyData();
    for (const t of TABLES) (out as Record<string, unknown[]>)[t] = (await get(`archives:${t}`)) ?? [];
    return out;
  },
  async upsert(table, rows) {
    const cur: { id: string }[] = (await get(`archives:${table}`)) ?? [];
    const m = new Map(cur.map((r) => [r.id, r]));
    for (const r of rows as { id: string }[]) m.set(r.id, r);
    await set(`archives:${table}`, [...m.values()]);
  },
  async remove(table, ids) {
    const cur: { id: string }[] = (await get(`archives:${table}`)) ?? [];
    const drop = new Set(ids);
    await set(`archives:${table}`, cur.filter((r) => !drop.has(r.id)));
  },
};

export const adapter: Adapter = supabase ? cloudAdapter : localAdapter;
