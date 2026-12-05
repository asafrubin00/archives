# Archives

My own e-book reader and book library, built because none of the existing ones did both well. One app for every book I've read, am reading or want to read (most of them without a file), plus a reader for the ones I own as EPUBs. It runs on an iPad mini, iPhone and Mac, works offline, and costs nothing to run.

**Live:** [archives-sand.vercel.app](https://archives-sand.vercel.app) (private: sign-in required)

![Reading Now: books in progress on the middle shelf of an old library bookcase](docs/screens/table.jpg)

## What it does

**Reading Now: an old library bookcase.** The books I'm in the middle of stand on the lit middle shelf as antique leather-bound volumes; the shelves above and below are full of decorative old books, soft and out of focus. Every spine is painted on a canvas from photo textures of real leather and wood: aged, rubbed leather, raised bands, gilt tooling and a title label, seeded per book so it always looks the same. Hover (or tap) and one glows. Click (or tap again) and it slides out, turns to show its cover and comes to the middle, with **Continue reading** and **Put it back**. The library is painted once; the books you're reading are small 3D boxes in CSS so they can move, which keeps it smooth on an iPad mini.

![A book picked up](docs/screens/table-picked.jpg)

**A reader with a real page turn.** The page follows your finger and rolls over like paper: print on the front of the roll, the back of the page with the print faintly through it, and a shadow on the page underneath. Let go past halfway and it turns, or let go early and it springs back.

![The page curl, mid-turn](docs/screens/curl.jpg)

How the curl works: the book itself is live HTML in an iframe, which can't bend. So after each page turn the app takes a picture of the page (cloning the page into an SVG `foreignObject` and drawing it to a canvas). When you turn, WebGL lays that picture on a grid and wraps it round a cylinder, while the real book has already moved to the next page underneath. If WebGL isn't there, it falls back to a flat 2D fold.

Everything else a reader needs:
- two pages side by side in landscape, one in portrait
- contents with page numbers, and search inside the book
- bookmarks, highlights in four colours, quotes, notes, and pinned pages (for maps and family trees)
- jumping around doesn't lose your place: a "Back to p. 112" pill, and "Continue from here?" once you've read on
- themes (Night, Black, Paper, Sepia), font, size, spacing and margins, saved per device or everywhere
- your place syncs across devices

![Reading, with a highlight and a quote](docs/screens/reader.jpg)

**A library like a spreadsheet you can actually use.** A compact table of every book, with any column shown, hidden, resized or sorted, filters you can save, lists, tags, custom fields, bulk edits, and Undo for everything. Author pages, series pages and a search across all of it. Importing an author's bibliography lets you tick exactly the works you want.

![The library](docs/screens/library.jpg)

**Notes in one place.** Every highlight, quote, note and pin across all books, filtered by kind, colour or book, and exported to Markdown (pastes straight into Notion) or plain text.

![Notes](docs/screens/notes.jpg)

## The year rule

The problem that nearly drove me mad: every book has dozens of editions, each with a different year. *Crime and Punishment* turns up as 1866, 1917, 1993 and 2003 depending on where you look.

The rule: **one book is a work, not an edition.** Its year is when the text first became available for the public to read.
- A magazine serial counts, so *Crime and Punishment* is 1866.
- The original language counts, not the English translation.
- Texts never "published" in that sense, like the *Iliad*, use when they were written, marked "c.".

Open Library supplies covers and details. Every year is then checked against Wikidata's first-publication date. The check only accepts an exact title match in English with the right author, and anything it isn't sure about goes into a "To check" list rather than being changed quietly. A year I type myself is never overwritten.

## How it's built

- **App:** Vite, React 18, TypeScript, react-router. Installable on the home screen as an app (manifest, service worker).
- **EPUB rendering:** [foliate-js](https://github.com/johnfactotum/foliate-js), vendored with one small change (it skips its own swipe handling when the curl is on).
- **Data:** Supabase (Postgres with row-level security), shared with my music app, Sav Stanfield, with every table prefixed `bk_`.
- **EPUB files:** Cloudflare R2.
  - The browser gets a short-lived signed link from a Vercel function, then uploads or downloads straight to R2.
  - The storage keys never leave the server.
- **Offline:**
  - The library is copied to IndexedDB, so the app opens instantly and with no signal.
  - Changes made offline wait in an outbox and sync in order when the connection's back.
  - Opened books are kept on the device. They're stored as raw bytes, because iPad Safari can lose the data behind Blobs kept in IndexedDB.
- **Security:** a Content-Security-Policy blocks scripts inside EPUBs. A test checks the policy's hash of the one inline script in `index.html`.
- **Book data:** Open Library, plus Wikidata (SPARQL), both called straight from the browser.
- **Tests:** Vitest for the logic, covering matching, the year rule, import merging, the offline outbox and notes export. Every stage was also run through headless Chrome and WebKit with Playwright.

**Cost: £0.** Vercel Hobby, Supabase free tier, R2's free 10 GB, and free public data sources.

## Running it yourself

1. In Supabase, run `supabase/001-books.sql`, then `supabase/002-year-source.sql`.
2. Deploy to Vercel and set these environment variables:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `R2_ACCOUNT_ID`
   - `R2_ACCESS_KEY_ID`
   - `R2_SECRET_ACCESS_KEY`
   - `R2_BUCKET`
3. On the R2 bucket, allow `GET` and `PUT` from your site's address (CORS).

With no Supabase settings at all, it runs entirely in the browser (IndexedDB), which is handy for trying it out.

```
npm install
npm run dev
```

Checks: `npx tsc --noEmit -p tsconfig.app.json`, `npm test`, `npm run build`.

The full spec is in [`specs/00-overview.md`](specs/00-overview.md).

## Credits

- [foliate-js](https://github.com/johnfactotum/foliate-js) by John Factotum (MIT)
- Textures: [Leather White](https://polyhaven.com/a/leather_white), [Fabric Leather 02](https://polyhaven.com/a/fabric_leather_02), [Dark Wood](https://polyhaven.com/a/dark_wood) and [Oak Wood Planks](https://polyhaven.com/a/oak_wood_planks) from Poly Haven (CC0)
- Book data: [Open Library](https://openlibrary.org) and [Wikidata](https://www.wikidata.org)
- The screenshots use *Moby-Dick* (public domain) and typeset stand-in covers.

Built with Claude Code.
