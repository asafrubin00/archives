import type { VercelRequest, VercelResponse } from '@vercel/node';
import { AwsClient } from 'aws4fetch';

// EPUB storage on Cloudflare R2. The browser asks this function for a short-lived signed link, then uploads or
// downloads the file straight to/from R2. The R2 keys stay here, on the server.
//
// Env (Vercel → Settings → Environment Variables): R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET.

type Env = Record<string, string | undefined>;

export const LIMIT = 10 * 1024 ** 3; // R2's free 10 GB
const BLOCK_AT = 9.5 * 1024 ** 3;

const users = new Map<string, { id: string; exp: number }>();

/** Checks the Supabase sign-in token and returns the user's id. */
async function userId(authHeader: string | undefined, env: Env): Promise<string | null> {
  const base = env.SUPABASE_URL ?? env.VITE_SUPABASE_URL;
  const anon = env.SUPABASE_ANON_KEY ?? env.VITE_SUPABASE_ANON_KEY;
  const token = authHeader?.replace(/^Bearer\s+/i, '');
  if (!base || !anon || !token) return null;
  const hit = users.get(token);
  if (hit && hit.exp > Date.now()) return hit.id;
  const r = await fetch(`${base}/auth/v1/user`, { headers: { apikey: anon, Authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  const u = (await r.json()) as { id?: string };
  if (!u.id) return null;
  users.set(token, { id: u.id, exp: Date.now() + 10 * 60_000 });
  return u.id;
}

function r2(env: Env) {
  if (!env.R2_ACCOUNT_ID || !env.R2_ACCESS_KEY_ID || !env.R2_SECRET_ACCESS_KEY || !env.R2_BUCKET) return null;
  return {
    client: new AwsClient({ accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY, service: 's3', region: 'auto' }),
    base: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${env.R2_BUCKET}`,
  };
}

const enc = (key: string) => key.split('/').map(encodeURIComponent).join('/');

async function signed(s: NonNullable<ReturnType<typeof r2>>, method: 'GET' | 'PUT', key: string) {
  const req = await s.client.sign(new Request(`${s.base}/${enc(key)}?X-Amz-Expires=900`, { method }), { aws: { signQuery: true } });
  return req.url;
}

/** Total bytes stored under a prefix. */
async function usage(s: NonNullable<ReturnType<typeof r2>>, prefix: string) {
  let bytes = 0, files = 0, token: string | null = null;
  do {
    const q = new URLSearchParams({ 'list-type': '2', prefix, 'max-keys': '1000' });
    if (token) q.set('continuation-token', token);
    const r = await s.client.fetch(`${s.base}?${q}`);
    if (!r.ok) throw new Error(`R2 list failed (${r.status})`);
    const xml = await r.text();
    for (const m of xml.matchAll(/<Size>(\d+)<\/Size>/g)) { bytes += Number(m[1]); files++; }
    token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? xml.match(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/)?.[1] ?? null : null;
  } while (token);
  return { bytes, files };
}

export async function handle(body: Record<string, unknown>, authHeader: string | undefined, env: Env): Promise<{ status: number; json: unknown }> {
  const s = r2(env);
  if (!s) return { status: 501, json: { error: 'EPUB storage isn’t set up yet (R2 settings missing in Vercel).' } };
  const uid = await userId(authHeader, env);
  if (!uid) return { status: 401, json: { error: 'Sign in first' } };
  const mine = `epub/${uid}/`;
  const key = typeof body.key === 'string' ? body.key : '';
  if (key && (!key.startsWith(mine) || key.includes('..'))) return { status: 403, json: { error: 'Not your file' } };
  try {
    switch (body.action) {
      case 'upload': {
        const bookId = String(body.bookId ?? '').replace(/[^\w-]/g, '');
        const hash = String(body.sha256 ?? '').replace(/[^a-f0-9]/g, '').slice(0, 12);
        const size = Number(body.size ?? 0);
        if (!bookId || !hash) return { status: 400, json: { error: 'Missing book or file hash' } };
        const used = await usage(s, mine);
        if (used.bytes + size > BLOCK_AT) return { status: 507, json: { error: `Storage nearly full (${(used.bytes / 1024 ** 3).toFixed(1)} of 10 GB). Remove some EPUBs first.` } };
        const k = `${mine}${bookId}-${hash}.epub`;
        return { status: 200, json: { key: k, url: await signed(s, 'PUT', k) } };
      }
      case 'download':
        if (!key) return { status: 400, json: { error: 'Missing key' } };
        return { status: 200, json: { url: await signed(s, 'GET', key) } };
      case 'delete': {
        if (!key) return { status: 400, json: { error: 'Missing key' } };
        const r = await s.client.fetch(`${s.base}/${enc(key)}`, { method: 'DELETE' });
        return { status: r.ok || r.status === 404 ? 200 : 502, json: { ok: r.ok } };
      }
      case 'usage':
        return { status: 200, json: { ...(await usage(s, mine)), limit: LIMIT } };
      default:
        return { status: 400, json: { error: 'Unknown action' } };
    }
  } catch (e) {
    return { status: 502, json: { error: (e as Error).message } };
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') { res.status(405).json({ error: 'POST only' }); return; }
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body ?? {});
  const out = await handle(body, req.headers.authorization, process.env);
  res.setHeader('Cache-Control', 'no-store');
  res.status(out.status).json(out.json);
}
