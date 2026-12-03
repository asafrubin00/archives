import { createStore, del, get, keys, set } from 'idb-keyval';
import { mode, supabase } from './db';
import type { Book } from './types';

// EPUB files. In the cloud they live on Cloudflare R2 (through /api/epub); every opened file is also kept on this
// device, so books open instantly and work offline. Local mode (no Supabase) keeps them on the device only.

const cache = createStore('archives-epubs', 'files');
// Stored as raw bytes, not as a Blob/File: iPad browsers (WebKit) can lose the data behind a Blob kept in IndexedDB,
// which then fails to open with "The object can not be found here."
interface Cached { sha: string; buf?: ArrayBuffer; blob?: Blob; at: number }
const EPUB_TYPE = 'application/epub+zip';

async function keepOnDevice(bookId: string, sha: string, data: Blob | ArrayBuffer) {
  try {
    const buf = data instanceof ArrayBuffer ? data : await data.arrayBuffer();
    await set(bookId, { sha, buf, at: Date.now() } satisfies Cached, cache);
    keep();
  } catch { /* storage full or blocked: the book still opens, it just downloads again next time */ }
}

/** This device's copy, if it's there, current and still readable. */
async function fromDevice(book: Book): Promise<Blob | null> {
  let hit: Cached | undefined;
  try { hit = await get<Cached>(book.id, cache); } catch { return null; }
  if (!hit || (book.epub_sha256 && hit.sha !== book.epub_sha256)) return null;
  try {
    const buf = hit.buf ?? (hit.blob ? await hit.blob.arrayBuffer() : null); // reading proves the bytes are really there
    if (!buf || !buf.byteLength) throw new Error('empty');
    if (!hit.buf) void keepOnDevice(book.id, hit.sha, buf); // upgrade an old Blob entry to bytes
    return new File([buf], 'book.epub', { type: EPUB_TYPE }); // a File, not a Blob: the EPUB reader looks at the file name
  } catch {
    await del(book.id, cache).catch(() => undefined);
    return null;
  }
}

export async function sha256(blob: Blob): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function api<T>(body: Record<string, unknown>): Promise<T> {
  const { data } = await supabase!.auth.getSession();
  const r = await fetch('/api/epub', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token ?? ''}` },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({ error: `Storage error (${r.status})` }));
  if (!r.ok) throw new Error((j as { error?: string }).error ?? `Storage error (${r.status})`);
  return j as T;
}

let persisted = false;
/** Asks the browser not to clear the offline copies when space runs low. */
function keep() {
  if (persisted) return;
  persisted = true;
  void navigator.storage?.persist?.();
}

/** Uploads a file for a book. Returns the fields to save on the book. */
export async function uploadEpub(bookId: string, file: Blob, onProgress?: (fraction: number) => void): Promise<Pick<Book, 'epub_key' | 'epub_size' | 'epub_sha256'>> {
  const sha = await sha256(file);
  let key = `local:${bookId}`;
  if (mode === 'cloud') {
    const { key: k, url } = await api<{ key: string; url: string }>({ action: 'upload', bookId, sha256: sha, size: file.size });
    await put(url, file, onProgress);
    key = k;
  }
  await keepOnDevice(bookId, sha, file);
  return { epub_key: key, epub_size: file.size, epub_sha256: sha };
}

/** PUT with upload progress (fetch can't report it). */
function put(url: string, file: Blob, onProgress?: (fraction: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('PUT', url);
    x.setRequestHeader('Content-Type', 'application/epub+zip');
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded / e.total); };
    x.onload = () => (x.status < 300 ? resolve() : reject(new Error(`Upload failed (${x.status})`)));
    x.onerror = () => reject(new Error('Upload failed: couldn’t reach storage. Check the R2 CORS setting.'));
    x.send(file);
  });
}

/** The book's file: from this device if it's here and current, otherwise downloaded (and kept for next time). */
export async function getEpub(book: Book, onProgress?: (fraction: number) => void): Promise<Blob> {
  if (!book.epub_key) throw new Error('This book has no EPUB attached.');
  const here = await fromDevice(book);
  if (here) return here;
  if (book.epub_key.startsWith('local:')) throw new Error('This EPUB was added on another device and only lives there.');
  const { url } = await api<{ url: string }>({ action: 'download', key: book.epub_key });
  const buf = await (await download(url, onProgress)).arrayBuffer();
  void keepOnDevice(book.id, book.epub_sha256 ?? '', buf);
  return new File([buf], 'book.epub', { type: EPUB_TYPE }); // a File, not a Blob: the EPUB reader looks at the file name
}

async function download(url: string, onProgress?: (fraction: number) => void): Promise<Blob> {
  const r = await fetch(url);
  if (!r.ok || !r.body) throw new Error(`Download failed (${r.status})`);
  const total = Number(r.headers.get('content-length') ?? 0);
  const reader = r.body.getReader();
  const parts: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); got += value.length;
    if (total) onProgress?.(got / total);
  }
  return new Blob(parts as BlobPart[], { type: EPUB_TYPE });
}

export async function isOnDevice(bookId: string) {
  return (await keys(cache)).includes(bookId);
}

/** Deletes the stored file (and this device's copy). */
export async function removeEpub(book: Book) {
  if (mode === 'cloud' && book.epub_key && !book.epub_key.startsWith('local:')) await api({ action: 'delete', key: book.epub_key });
  await del(book.id, cache);
}

export async function storageUsage(): Promise<{ bytes: number; files: number; limit: number } | null> {
  if (mode !== 'cloud') return null;
  return api({ action: 'usage' });
}

export const GB = 1024 ** 3;
export const fmtSize = (n: number) => (n >= GB ? `${(n / GB).toFixed(2)} GB` : n >= 1024 ** 2 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Drops this device's copy, so the next open downloads a fresh one. */
export async function forgetOnDevice(bookId: string) {
  await del(bookId, cache).catch(() => undefined);
}

/** Removes every book file kept on this device (on sign-out). */
export async function clearDeviceBooks() {
  const { clear } = await import('idb-keyval');
  await clear(cache).catch(() => undefined);
}
