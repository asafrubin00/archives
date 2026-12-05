// Archives widgets for Scriptable (https://scriptable.app), made for the iPad (works on iPhone too).
//
// One script, two widgets. Set each widget's Parameter to:
//   reading  (or leave blank) — the books you're in the middle of: cover, title, how far through
//   quote    — one of your highlights or quotes, a different one each day
// Sizes: small shows your current book; medium 3 books; large up to 5; extra large (iPad) up to 8.
// Run it once in the Scriptable app first. If you already use the Sav Stanfield widget, it signs in with the same
// account automatically; otherwise it asks for your email and password (kept in the Keychain).

const SITE = 'https://archives-sand.vercel.app';
const K = { email: 'archives.email', password: 'archives.password', token: 'archives.token', config: 'archives.config' };
const SAV = { email: 'savstanfield.email', password: 'savstanfield.password', config: 'savstanfield.config' };

const C = {
  bg: new Color('#16120d'), bg2: new Color('#221a12'), ink: new Color('#f1e9dc'), muted: new Color('#a99c88'),
  gilt: new Color('#d9bd74'), bar: new Color('#3a2e22'), placeholder: new Color('#3a2a1c'),
};

// ——— Sign-in and data (same account as the web app) ———
const kc = (k) => (Keychain.contains(k) ? Keychain.get(k) : null);
const creds = () => ({ email: kc(K.email) ?? kc(SAV.email), password: kc(K.password) ?? kc(SAV.password) });

async function dbConfig() {
  const saved = kc(K.config) ?? kc(SAV.config);
  if (saved) return JSON.parse(saved);
  const c = await new Request(`${SITE}/api/config`).loadJSON();
  if (!c.supabaseUrl || !c.anonKey) throw new Error('The site isn’t set up for widgets yet');
  Keychain.set(K.config, JSON.stringify(c));
  return c;
}

async function askSignIn() {
  const a = new Alert();
  a.title = 'Sign in to Archives';
  a.message = 'The email and password you use for Archives. Kept in this device’s Keychain.';
  a.addTextField('Email', creds().email ?? '');
  a.addSecureTextField('Password', '');
  a.addAction('Sign in'); a.addCancelAction('Cancel');
  if ((await a.present()) === -1) return false;
  Keychain.set(K.email, a.textFieldValue(0).trim());
  Keychain.set(K.password, a.textFieldValue(1));
  if (Keychain.contains(K.token)) Keychain.remove(K.token);
  await token();
  return true;
}

async function token() {
  const saved = kc(K.token);
  if (saved) { const t = JSON.parse(saved); if (t.exp > Date.now() + 60e3) return t.access; }
  const { email, password } = creds();
  if (!email || !password) throw new Error('NOT_SIGNED_IN');
  const c = await dbConfig();
  const r = new Request(`${c.supabaseUrl}/auth/v1/token?grant_type=password`);
  r.method = 'POST';
  r.headers = { apikey: c.anonKey, 'Content-Type': 'application/json' };
  r.body = JSON.stringify({ email, password });
  const j = await r.loadJSON();
  if (!j.access_token) throw new Error(r.response && r.response.statusCode === 400 ? 'WRONG_PASSWORD' : (j.msg || j.error_description || 'Sign-in failed'));
  Keychain.set(K.token, JSON.stringify({ access: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 }));
  return j.access_token;
}

async function rest(table, query) {
  const c = await dbConfig();
  const r = new Request(`${c.supabaseUrl}/rest/v1/${table}?${query}`);
  r.headers = { apikey: c.anonKey, Authorization: `Bearer ${await token()}` };
  const j = await r.loadJSON();
  if (!Array.isArray(j)) throw new Error(j.message || 'Couldn’t read your library');
  return j;
}
const inList = (ids) => `in.(${ids.map((i) => `"${i}"`).join(',')})`;

/** Authors for some books, in order: { bookId: 'Name, Name' } */
async function authorsFor(ids) {
  if (!ids.length) return {};
  const links = await rest('bk_book_authors', `select=book_id,author_id,position&book_id=${inList(ids)}&order=position.asc`);
  const aids = [...new Set(links.map((l) => l.author_id))];
  const people = aids.length ? await rest('bk_authors', `select=id,name&id=${inList(aids)}`) : [];
  const name = Object.fromEntries(people.map((p) => [p.id, p.name]));
  const out = {};
  for (const l of links) out[l.book_id] = out[l.book_id] ? `${out[l.book_id]}, ${name[l.author_id] ?? ''}` : (name[l.author_id] ?? '');
  return out;
}

/** The books you're in the middle of: most recently read first, then anything else marked Reading. */
async function readingNow(n) {
  // Same rule as the Reading Now shelf: books you've opened, most recent first (position saved, or just opened),
  // then books marked Reading that you haven't opened yet
  const fields = 'select=id,title,cover_url,progress,status,epub_key,updated_at,last_opened_at';
  const states = await rest('bk_reading_state', `select=book_id,updated_at&order=updated_at.desc&limit=${n * 3}`);
  const when = Object.fromEntries(states.map((s) => [s.book_id, s.updated_at]));
  const byState = states.length ? await rest('bk_books', `${fields}&id=${inList(states.map((s) => s.book_id))}`) : [];
  const byOpen = await rest('bk_books', `${fields}&last_opened_at=not.is.null&order=last_opened_at.desc&limit=${n * 3}`);
  const all = new Map([...byOpen, ...byState].map((b) => [b.id, b]));
  const opened = (b) => when[b.id] ?? b.last_opened_at ?? '';
  let books = [...all.values()].filter(opened).sort((a, b) => opened(b).localeCompare(opened(a)));
  if (books.length < n) {
    const more = await rest('bk_books', `${fields}&status=eq.reading&order=updated_at.desc&limit=${n * 2}`);
    for (const b of more) if (!all.has(b.id)) { all.set(b.id, b); books.push(b); }
  }
  books = books.slice(0, n);
  const authors = await authorsFor(books.map((b) => b.id));
  return books.map((b) => ({ ...b, author: authors[b.id] ?? '', when: opened(b) || null }));
}

/** One highlight or quote, the same all day, a different one tomorrow. */
async function quoteOfTheDay() {
  const rows = await rest('bk_annotations', 'select=id,book_id,kind,text,note,cfi_range,chapter_label&kind=in.(highlight,quote)&text=not.is.null&limit=2000');
  const good = rows.filter((r) => r.text && r.text.length > 30 && r.text.length < 420);
  const pool = good.length ? good : rows;
  if (!pool.length) return null;
  const d = new Date();
  const day = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
  const q = pool[(day * 2654435761 >>> 0) % pool.length];
  const [book] = await rest('bk_books', `select=id,title&id=eq.${q.book_id}`);
  const authors = await authorsFor([q.book_id]);
  return { ...q, title: book?.title ?? '', author: authors[q.book_id] ?? '' };
}

// ——— Drawing ———
async function cover(url) {
  if (!url) return null;
  try { return await new Request(url.replace(/-[SL]\.jpg/, '-M.jpg')).loadImage(); } catch (e) { return null; }
}
/** A typeset stand-in when there's no cover: leather colour, the title in gilt. */
function standIn(title, w, h) {
  const ctx = new DrawContext(); ctx.size = new Size(w * 3, h * 3); ctx.opaque = true; ctx.respectScreenScale = false;
  ctx.setFillColor(C.placeholder); ctx.fillRect(new Rect(0, 0, w * 3, h * 3));
  ctx.setStrokeColor(new Color('#d9bd74', 0.6)); ctx.setLineWidth(2); ctx.strokeRect(new Rect(9, 9, w * 3 - 18, h * 3 - 18));
  ctx.setTextColor(C.gilt); const longest = Math.max(...title.split(/\s+/).map((x) => x.length), 1);
  ctx.setFont(new Font('Georgia-Bold', Math.max(10, Math.min(w * 0.42, (w * 3 - 36) / (longest * 0.78))))); // never break a word ctx.setTextAlignedCenter();
  ctx.drawTextInRect(title.toUpperCase(), new Rect(18, h * 0.6, w * 3 - 36, h * 2));
  return ctx.getImage();
}
function addCover(stack, img, title, w, h) {
  const i = stack.addImage(img ?? standIn(title, w, h));
  i.imageSize = new Size(w, h); i.cornerRadius = 3;
  return i;
}
/** A thin progress bar as an image (Scriptable has no bar of its own). */
function bar(pct, width, height = 4) {
  const ctx = new DrawContext(); ctx.size = new Size(width, height); ctx.opaque = false; ctx.respectScreenScale = true;
  const path = (w) => { const p = new Path(); p.addRoundedRect(new Rect(0, 0, w, height), height / 2, height / 2); return p; };
  ctx.addPath(path(width)); ctx.setFillColor(C.bar); ctx.fillPath();
  if (pct > 0) { ctx.addPath(path(Math.max(height, width * Math.min(100, pct) / 100))); ctx.setFillColor(C.gilt); ctx.fillPath(); }
  return ctx.getImage();
}
function ago(iso) {
  if (!iso) return '';
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60e3);
  if (m < 60) return 'just now';
  const h = Math.round(m / 60); if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24); if (d < 7) return d === 1 ? 'yesterday' : `${d} days ago`;
  return `${Math.round(d / 7)}w ago`;
}
const openUrl = (b) => (b.epub_key ? `${SITE}/read/${b.id}` : `${SITE}/book/${b.id}`);

function header(w, text, sub) {
  const h = w.addStack(); h.centerAlignContent();
  const t = h.addText(text.toUpperCase()); t.font = Font.heavySystemFont(11); t.textColor = C.gilt;
  if (sub) { h.addSpacer(6); const s = h.addText(sub); s.font = Font.mediumSystemFont(11); s.textColor = C.muted; }
  w.addSpacer(8);
}
function message(w, text) {
  w.addSpacer();
  const t = w.addText(text); t.font = Font.systemFont(12); t.textColor = C.muted;
  w.addSpacer();
}

async function readingWidget(w, family) {
  const n = { small: 1, medium: 3, large: 5, extraLarge: 8 }[family] ?? 3;
  const books = await readingNow(n);
  w.url = SITE;
  if (!books.length) { header(w, 'Reading now'); message(w, 'Nothing on the go. Open a book in Archives and it shows up here.'); return; }

  if (family === 'small') {
    const b = books[0]; w.url = openUrl(b);
    const top = w.addStack(); top.topAlignContent();
    addCover(top, await cover(b.cover_url), b.title, 46, 69);
    top.addSpacer();
    const pc = top.addText(`${b.progress}%`); pc.font = new Font('Georgia-Bold', 20); pc.textColor = C.gilt;
    w.addSpacer(6);
    const t = w.addText(b.title); t.font = new Font('Georgia-Bold', 13); t.textColor = C.ink; t.lineLimit = 2;
    const a = w.addText(b.author); a.font = Font.systemFont(10); a.textColor = C.muted; a.lineLimit = 1;
    w.addSpacer(5);
    w.addImage(bar(b.progress, 130)).imageSize = new Size(130, 4);
    return;
  }

  if (family === 'medium' || family === 'extraLarge') {
    // Covers side by side, like books on a shelf
    header(w, 'Reading now');
    const row = w.addStack(); row.topAlignContent();
    const coverW = family === 'medium' ? 60 : 82, coverH = coverW * 1.5;
    for (const [i, b] of books.entries()) {
      if (i) row.addSpacer();
      const col = row.addStack(); col.layoutVertically(); col.url = openUrl(b); col.size = new Size(coverW, 0);
      addCover(col, await cover(b.cover_url), b.title, coverW, coverH);
      col.addSpacer(5);
      col.addImage(bar(b.progress, coverW, 3)).imageSize = new Size(coverW, 3);
      col.addSpacer(3);
      const t = col.addText(b.title); t.font = new Font('Georgia-Bold', family === 'medium' ? 10 : 12); t.textColor = C.ink; t.lineLimit = family === 'medium' ? 1 : 2;
      if (family === 'extraLarge') { const a = col.addText(b.author); a.font = Font.systemFont(10); a.textColor = C.muted; a.lineLimit = 1; }
    }
    if (books.length < (family === 'medium' ? 3 : 8)) row.addSpacer();
    return;
  }

  // Large: a list with progress
  header(w, 'Reading now');
  for (const [i, b] of books.entries()) {
    if (i) w.addSpacer(6);
    const s = w.addStack(); s.centerAlignContent(); s.url = openUrl(b);
    addCover(s, await cover(b.cover_url), b.title, 30, 45);
    s.addSpacer(10);
    const col = s.addStack(); col.layoutVertically();
    const t = col.addText(b.title); t.font = new Font('Georgia-Bold', 14); t.textColor = C.ink; t.lineLimit = 1;
    const a = col.addText([b.author, ago(b.when)].filter(Boolean).join(' · ')); a.font = Font.systemFont(11); a.textColor = C.muted; a.lineLimit = 1;
    col.addSpacer(3);
    const br = col.addStack(); br.centerAlignContent();
    br.addImage(bar(b.progress, 170)).imageSize = new Size(170, 4);
    br.addSpacer(8);
    const pc = br.addText(`${b.progress}%`); pc.font = Font.mediumSystemFont(11); pc.textColor = C.gilt;
    s.addSpacer();
  }
}

async function quoteWidget(w, family) {
  const q = await quoteOfTheDay();
  header(w, 'From your notes');
  if (!q) { w.url = `${SITE}/notes`; message(w, 'No highlights yet. Highlight something in the Reader and it can turn up here.'); return; }
  w.url = `${SITE}/read/${q.book_id}${q.cfi_range ? `?at=${encodeURIComponent(q.cfi_range)}` : ''}`;
  const size = { small: 12, medium: 14, large: 18, extraLarge: 20 }[family] ?? 14;
  w.addSpacer();
  const t = w.addText(`“${q.text.replace(/\s+/g, ' ').trim()}”`);
  t.font = new Font('Georgia', size); t.textColor = C.ink; t.minimumScaleFactor = 0.6;
  t.lineLimit = { small: 6, medium: 4, large: 10, extraLarge: 10 }[family] ?? 4;
  if (q.note && family !== 'small') { w.addSpacer(6); const n = w.addText(q.note); n.font = new Font('Georgia-Italic', size - 3); n.textColor = C.muted; n.lineLimit = 2; }
  w.addSpacer();
  const by = w.addText(`${q.title}${q.author ? ` · ${q.author}` : ''}`); by.font = Font.mediumSystemFont(11); by.textColor = C.gilt; by.lineLimit = 1;
}

async function build(kind, family) {
  const w = new ListWidget();
  const g = new LinearGradient(); g.colors = [C.bg2, C.bg]; g.locations = [0, 1]; w.backgroundGradient = g;
  w.setPadding(14, 16, 14, 16);
  try {
    if (kind === 'quote') await quoteWidget(w, family); else await readingWidget(w, family);
  } catch (e) {
    header(w, kind === 'quote' ? 'From your notes' : 'Reading now');
    const m = String(e && e.message || e);
    message(w, m === 'NOT_SIGNED_IN' ? 'Open this script in Scriptable to sign in.' : m === 'WRONG_PASSWORD' ? 'Password didn’t work. Open the script in Scriptable to sign in again.' : `Couldn’t load: ${m}`);
  }
  w.addSpacer();
  w.refreshAfterDate = new Date(Date.now() + 30 * 60e3); // iOS decides the real timing; this asks for about every 30 min
  return w;
}

// ——— Run ———
const kind = /quote|note|highlight/i.test(String(args.widgetParameter || '')) ? 'quote' : 'reading';
const signInError = async (e) => { const a = new Alert(); a.title = 'Couldn’t sign in'; a.message = String(e.message === 'WRONG_PASSWORD' ? 'Wrong email or password.' : e.message); a.addAction('OK'); await a.present(); };
if (config.runsInWidget) {
  Script.setWidget(await build(kind, config.widgetFamily || 'medium'));
} else {
  let signedIn = !!(creds().email && creds().password);
  if (signedIn) { try { await token(); } catch (e) { signedIn = false; } }
  if (!signedIn) { try { signedIn = await askSignIn(); } catch (e) { await signInError(e); } }
  if (signedIn) {
    const m = new Alert(); m.title = 'Archives widgets';
    m.addAction('Preview Reading now'); m.addAction('Preview From your notes'); m.addAction('Sign in again'); m.addCancelAction('Done');
    const i = await m.present();
    if (i === 0) (await build('reading', 'large')).presentLarge();
    else if (i === 1) (await build('quote', 'large')).presentLarge();
    else if (i === 2) { try { await askSignIn(); } catch (e) { await signInError(e); } }
  }
}
Script.complete();
