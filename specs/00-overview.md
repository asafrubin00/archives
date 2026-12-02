# Book app: product spec and build plan

App name: **Archives** (repo `asafrubin00/archives`). Logo: an ancient leather-bound book, realistic but clean (`public/mark.svg`, `public/icon.svg`).

This file is the source of truth for the whole app. Each stage gets its own spec file (`01-…`, `02-…`), written once the stage before it is verified. Build only what the current stage spec asks for.

Design reference: the Claude Design canvas "Book app prototype — iPad mini", page "v2 — full concept". It has five screens: Reading Now (oak table), Reader, Library, Author page, Notes. The look and behaviour shown there is the target, made COMPACT. Where the prototype and this spec disagree, this spec wins.

---

## 1. What it is

A private, installable web app (PWA) that does two jobs:

1. **A book information library**, modelled on Sav Stanfield. It holds every book Asaf has read, is reading or is interested in, thousands of them. Most have no file attached.
2. **An EPUB reader** for the books he owns as EPUBs. Reading position, bookmarks, highlights and notes sync across devices.

One user (Asaf). The main reading device is an **iPad mini**, in portrait and landscape. Library editing happens mostly on a **MacBook**. It also has to work on an **iPhone** in both orientations. It gets mirrored to an LG TV from the iPad, so it needs no TV-specific build, but landscape has to look good full screen.

## 2. Decisions already made (do not revisit)

- **PWA, not a native app.** No App Store and no Apple developer fee. Installed from Safari with "Add to Home Screen" (and "Add to Dock" on the Mac).
- **Budget £0.** Free tiers only.
- **Stack mirrors Sav Stanfield** (repo `asafrubin00/savstanfield`): Vite + React 18 + TypeScript, react-router-dom v6, `@supabase/supabase-js`, deployed on Vercel. Server-side keys live in Vercel functions under `api/`. Reuse Sav Stanfield's patterns and code where they fit, especially:
  - `src/lib/nav.tsx` (`useScrollMemory` and `usePageState`) for back/forward that returns to the same scroll position and state
  - `src/lib/edits.ts` (`parseWhen` for dates)
  - its sortable, column-customisable tables
  - its inline editing (`EditCell`) and bulk select (`BulkBar`)
  - its undo
  - its sign-in (email + password, which works inside the home-screen app)
- **Database: the existing Supabase project `SavStanfield`** (ref `wrvemxbzonqkzqaikiht`, eu-west-1). The free plan allows 2 active projects and both are in use, so the book app shares this one.
  - Every book table is prefixed `bk_`, so nothing collides with Sav Stanfield's tables (`artists`, `lists`, `annotations` and so on).
  - Same RLS model as Sav Stanfield: `owner uuid default auth.uid()`, primary key `(owner, id)`, with an `owner_all` policy on every table.
  - Same auth users: Asaf signs in with the same email and password he uses for Sav Stanfield.
  - Add the book app's Vercel URL to Supabase → Authentication → URL Configuration → Redirect URLs.
- **EPUB files: Cloudflare R2** (10 GB free, no download fees).
  - Uploads and downloads go through presigned URLs created by a Vercel function. The R2 keys never reach the browser.
  - iCloud stays Asaf's own backup only. The app does not read iCloud.
  - Postgres stores only the R2 object key, size and hash.
- **Reading engine: foliate-js** (MIT). Not Readium, which is native-only. Not epub.js.
- **Dark mode is the default.** A light/dark toggle is visible on every screen and remembered per device. The Reader has its own reading themes (Night, Black, Paper, Sepia), separate from the app theme.
- **COMPACT OVER ROOMY.** This is the overriding design rule. See section 4.

## 3. Accounts and free-tier limits

| Service | Use | Free limit that matters |
|---|---|---|
| Supabase (`SavStanfield`) | All data except EPUB files | 500 MB database per project. Book records are tiny. |
| Cloudflare R2 | EPUB files, custom cover images | 10 GB storage, 1M writes / 10M reads a month, egress free. Enabling R2 asks for a card. Show used/10 GB in Settings, warn at 8 GB, and block uploads at 9.5 GB. |
| Vercel (Hobby) | Hosting and `api/` functions | Personal use is fine. |
| Open Library | Search, metadata, covers, author data | Free, no key. Send a descriptive User-Agent. Cache results in Postgres. |
| Google Books | Second source for search and metadata | Free with an API key. Server-side only. |
| Wikipedia / Wikidata | Author bios, birth and death dates, photos | Free. |
| Goodreads | None | No API. Asaf can import a Goodreads CSV export later through the general spreadsheet importer. |

## 4. Design system

**The look:** RubiCo Desk / Sav Stanfield. Understated, sleek, clean, modern, never gaudy. If in doubt, make it smaller and tighter.

**Density (hard numbers):**
- Base UI text: 13 px. Small labels: 11 px. Page titles: 15–18 px bold. Large display titles only on Reading Now and the Author header.
- Table rows: 34 px. Table header: 30 px. Sidebar rows: 28 px. Buttons: 28–30 px tall on Mac.
- Touch targets: at least 36 px on iPad/iPhone. Use invisible hit areas so the visuals can stay compact.
- Page padding: 14 px on Mac and iPad, 10 px on iPhone. Gaps: 6 / 8 / 10 / 14 px. Nothing above 18 px except the reader's text margins.
- No hero banners, no large empty cards, no 40 px section gaps.

**Colour tokens** (CSS variables on `:root[data-theme]`):

| Token | Dark (default) | Light |
|---|---|---|
| `--bg` | `#111110` | `#FBFAF8` |
| `--panel` | `#181817` | `#FFFFFF` |
| `--chip` | `#222220` | `#EFEDE8` |
| `--line` | `#2C2B28` | `#E2DFD8` |
| `--line-soft` | `#1D1C1B` | `#EEECE7` |
| `--text` | `#ECE9E3` | `#1B1A18` |
| `--muted` | `#A39E95` | `#5F5B54` |
| `--faint` | `#85807A` | `#6E6A63` |
| `--accent` | `#D4A24C` | `#9A6B1F` (darker so text passes contrast) |
| `--selected` | `#22201B` | `#F4ECDC` |

Status colours: Reading `#D4A24C`, Finished `#6FA36B`, Unread `#7D7A74`, On Hold `#6E9BD1`, DNF `#C2584A`.

All text must meet WCAG AA contrast (4.5:1) in both themes.

**Type:**
- UI: Inter.
- Titles and book names in display places: Source Serif 4.
- Reader text: Literata by default. Source Serif 4 and Inter as choices, plus system fonts Georgia and Charter.

**Motion:**
- Animate only `transform` and `opacity`. Never width, height, top or left.
- Easing `cubic-bezier(.2,.8,.2,1)`, 150–350 ms.
- Respect `prefers-reduced-motion`.
- The iPad mini (60 Hz screen) must hold 60 fps on every screen. Check this with Safari Web Inspector timelines, not by eye.

**Breakpoints and layouts:**
- iPhone portrait (≤ 430 px):
  - single column
  - bottom tab bar
  - Library table collapses to compact two-line rows (cover thumb, title, then author · year · status)
- iPhone landscape: same as iPhone portrait, but with more columns visible in the table.
- iPad mini portrait (744 px wide):
  - top floating nav
  - Library table shows the default columns
  - the sidebar is a slide-over
- iPad mini landscape (1133 px) and wider: sidebar visible.
- Mac (≥ 1280 px): sidebar, table and details panel side by side, as in the prototype.

**Icons:** inline stroke SVG (Lucide is fine). No emoji.

## 5. Navigation

**Sections:** Reading Now · Library · Authors · Notes, plus a Settings page with import, storage use, sign-out and column presets.

**Back and forward buttons are always visible** in the top bar on every screen except inside the Reader, which has its own back.
- They use browser history.
- Reuse Sav Stanfield's `useScrollMemory` / `usePageState`, so going back returns to the exact scroll position, filters, sort and selection.
- Keyboard: Cmd+[ / Cmd+], and Alt+← / Alt+→.

**Every entity has a URL:**
- `/book/:id`
- `/author/:id`
- `/list/:id`
- `/tag/:id`
- `/read/:id`, which opens the Reader at the saved position
- `/read/:id?at=<cfi>`, which opens the Reader at a specific location

**Everything links.** Clicking any book title anywhere opens that book. Clicking any author name opens that author. Tags and lists are links too.

**Global search:** the `/` key, or the search field in the top bar. It searches books, authors, tags, lists, and note/highlight text.

## 6. Data model (Supabase, all tables `bk_*`)

Every table has `owner uuid not null default auth.uid()`, `id text not null`, `created_at` and `updated_at`, primary key `(owner, id)`, RLS on, and the `owner_all` policy. This is exactly Sav Stanfield's pattern. Ids are client-generated (`uid()` as in Sav Stanfield).

**`bk_books`**
- `title text not null`, `subtitle text`, `sort_title text`
- `pub_date text`: ISO `YYYY-MM-DD`, or partial `YYYY-MM` when only month and year are known.
- **The year rule (applies everywhere):** one book = one WORK, never an edition. `pub_year` is when the text was FIRST AVAILABLE TO THE PUBLIC TO READ: a magazine serial counts (At the Mountains of Madness → 1936), the original language counts (Crime and Punishment → 1866), plays count from first printing (Hamlet → 1602 per Wikidata). Works never published in that sense (ancient texts) use when they were written, marked approximate (Iliad → c. 800 BC).
  - Source order: Wikidata (earliest P577 publication date, else P571 inception) → Open Library's earliest edition only when Wikidata has nothing → never an edition year.
  - `pub_year_source` records where it came from (`wikidata | openlibrary | sheet | you`). A year Asaf types is `you` and is never changed by a lookup. `wikidata_id` links the work.
  - Open Library duplicates of the same work (same title + first author) are merged into one result.
- `pub_year int`: NEGATIVE for BC (the Iliad is −750). `pub_year_approx boolean` displays as "c. 750 BC".
- `status text`, one of `unread | reading | on_hold | finished | dnf`
  - It sets itself from progress: more than 0% means reading, and 100% means finished, which also fills `date_completed` with today if it's empty.
  - `status_locked boolean`: true when Asaf sets the status by hand. A locked status never changes automatically.
- `rating smallint`, 1–5 or null. Whole stars only.
- `progress numeric`, 0–100.
- `date_started date`, `date_completed date`
- `last_opened_at timestamptz`: drives the Reading Now table.
- `series_id text`, `series_index numeric`
- `recommended_by text`, e.g. "Modern Wisdom"
- `genre text`, `form text` (Fiction / Non-fiction), `description text`, `pages int`, `language text`, `isbn13 text`, `ol_work_id text`, `google_id text`
- `cover_url text`: from a source. `cover_custom_key text`: Asaf's own cover in R2. The custom cover wins.
- `epub_key text`, `epub_size int`, `epub_sha256 text`: null when there's no file.
- `custom jsonb default '{}'`: values for user-defined fields (see `bk_fields`).
- `imported jsonb default '{}'`: the ORIGINAL value of every field as it came from import or enrichment, keyed by field name. This powers "Edited · Revert".
- `source text`: `sheet | openlibrary | google | manual`

**`bk_authors`**
- `name`, `sort_name`, `born text`, `died text`, `birthplace text`, `bio text`, `photo_url text`, `ol_author_id text`, `wikidata_id text`, `links jsonb`, `imported jsonb`, `custom jsonb`

**`bk_book_authors`**
- `book_id`, `author_id`, `role` (`author | translator | editor | illustrator`), `position int`
- Co-authors are separate links, never a combined name string. "Robert Jordan & Brandon Sanderson" becomes two authors.

**`bk_series`**
- `name`, `description`

**`bk_tags`** and **`bk_book_tags`**
- tags: `name`, `color`, `position`
- book tags: `book_id`, `tag_id`

**`bk_lists`** and **`bk_list_items`**
- lists: `name`, `description`, `ranked boolean`, `position`, `cover_book_id`
- list items: `list_id`, `book_id`, `position`
- Lists are hand-ordered collections. "Reading List" is created by default and works as the reading queue.

**`bk_fields`**
- `name`, `type` (`text | number | date | select | multiselect | boolean | url`), `options jsonb`, `position`
- These are user-defined columns. They appear in tables, filters, sorting and the details panel exactly like built-in fields.

**`bk_reading_state`**
- One row per book with an EPUB.
- `book_id` (unique), `cfi text` (the saved READING position), `percent numeric`, `chapter_label text`, `page_label text`, `device text`, `updated_at`
- Only real reading moves this. Jumping through the contents does not.

**`bk_annotations`**
- `book_id`
- `kind`, one of `highlight | quote | note | bookmark | pin`
- `cfi_range text`, `text text` (the selected passage), `note text`, `color text`, `chapter_label text`, `page_label text`
- `pin_label text`: a pin is a page or image Asaf can open over the current page in one tap, e.g. a map.

**`bk_settings`**
- `key text`, `value jsonb`
- Holds reader preferences, saved table views (columns, order, widths, sort, filters) for each table, and the theme.

**`bk_cache`**
- `source text`, `query text`, `payload jsonb`, `fetched_at`
- External API responses, so the same book is never looked up twice.

## 7. Features by section

### Reading Now: the oak table
- Background: a photorealistic oak tabletop. Use a CC0 photo or texture (e.g. Poly Haven), served as AVIF/WebP in 1× and 2× sizes.
- Lighting:
  - Dark mode: warm candle or lamp light from the upper left, with a vignette.
  - Light mode: daylight.
  - Lighting is a static overlay image or gradient, never a live effect.
- Books: the 8 most recently opened books (`last_opened_at`), or 5 on iPhone portrait.
  - Each book shows its REAL cover image.
  - The fallback when there's no cover is a typographic cover that must never overflow: title clamped to 3 lines, auto-shrunk to fit.
- Each book is a CSS 3D object:
  - cover face
  - visible page-block edge on the right and bottom
  - soft contact shadow plus a drop shadow
  - a small random rotation and position from a fixed seed per book, so the layout is stable between visits
- Tap a book:
  - It lifts, rotates level and centres, using a FLIP animation from its table position to the centre. The rest of the table dims.
  - Next to it: cover, title, author, first-published year, and a progress bar with %.
  - Buttons: **Continue reading**, which opens `/read/:id` at the saved position, and **Put it back**, which reverses the animation.
- Nothing else on the screen except faint corner icons for navigation and the theme toggle.
- Performance: the scene is images and transforms only. No WebGL. 60 fps on the iPad mini.

### Library
- **List view is the default.** A compact sortable table with resizable, reorderable, show/hide columns.
- Default columns: cover thumb · Title · Author · Date of publication · Year of publication · Rating · % Complete.
- Available columns: every field in `bk_books`, plus Tags, Lists, Series, Recommended by, Date completed, Date started, and every `bk_fields` custom field.
- Grid view: compact covers (minimum 104 px wide on Mac), with a progress strip.
- Left sidebar:
  - Status, with counts: All / Reading / Unread / On Hold / Finished / DNF
  - Lists (create, rename, reorder, delete)
  - Tags (create, rename, recolour, delete)
- Filtering:
  - by any column
  - several filters at once, combined with AND
  - saved as named views
- Sorting: by any column, plus a secondary sort with shift-click.
- Editing:
  - Click a cell to edit it inline.
  - The details panel edits every field.
  - Bulk select (as in Sav Stanfield's BulkBar) to set status, rating, tags, lists or author on many books at once.
- Undo: Cmd+Z and a visible Undo button for every edit, including bulk edits.
- "Edited · Revert" on any field that differs from `imported`.
- **+ Add book:**
  - Search Open Library and Google Books, then add with one click.
  - Or add by hand with only a title.
  - No EPUB is needed.
- **Attach EPUB** on any book: uploads to R2 and fills any missing metadata from the EPUB itself (title, author, cover, language).

### Authors (list)
- The same idea as Sav Stanfield's Artists tab: a compact table of every author.
- Columns: photo, name, books in library, finished, unread, average rating, born, died. All of them can be customised, sorted and filtered.

### Author page
- Header (compact): name, born/died and birthplace, the counts, a "read so far" bar, and their series with progress, e.g. "The Dark Tower 8 of 8".
- Bibliography table: the same full table component as Library, with customisable columns, sorting, filtering and inline editing.
  - Every row links to its book.
  - "Import bibliography" pulls the author's works from Open Library, as unread records, after a review step.
- "Edit author" edits every author field, with revert.

### Book page (`/book/:id`)
- Cover, every field (editable), tags, lists, series (with previous/next in series), notes and highlights for this book, and Read / Attach EPUB.

### Reader (`/read/:id`)
- foliate-js, paginated by default, with scroll as an option.
- Two-page spread in landscape on iPad and Mac. A single page in portrait.
- Top bar, which fades out while reading and comes back with a tap in the middle:
  - Back
  - Contents
  - Search in book
  - Bookmark toggle
  - Aa
- **Contents drawer**, with tabs Contents / Bookmarks / Highlights / Pinned.
  - The contents list is the EPUB's own nested contents, all levels, with page numbers.
  - Tapping an entry jumps straight there.
- **Jump history:**
  - Every jump (contents, bookmark, highlight, search result, link) pushes the current location onto a jump stack, and a "Back to p. N" pill appears.
  - Asaf can jump repeatedly. The pill always returns to the last REAL reading position (`bk_reading_state`).
  - Swiping or turning pages from a jumped location does not overwrite the reading position until he has read more than 2 pages there. Then the app asks once: "Continue from here?"
- **Bookmarks:** tap the icon to toggle. Each bookmark is listed with its chapter, page and an auto-snippet.
- **Highlights:** select text to get Highlight (4 colours), Add note, Save quote, Copy, Pin page.
- **Notes:** on a selection, or a free note on the page.
- **Pinned:** pin any page or image, such as a map. One tap opens it in an overlay without moving the reading position, and it closes back to where he was.
- **Aa panel:**
  - theme
  - font
  - size
  - line spacing
  - margins
  - justification
  - hyphenation
  - layout (Pages / Scroll)
  - page turn (Curl / Slide / None)
  - Settings are saved per device, with an option to apply to all devices.
- **Page curl:** the page follows the finger and curls over realistically, like Apple Books. Built in Stage 7.
- Position syncs to `bk_reading_state` on every page turn (debounced 2 s) and when the app goes to the background.
- Offline: opened EPUBs are cached in IndexedDB. Request persistent storage. Annotations made offline queue up and sync when the device is back online.

### Notes
- Everything from `bk_annotations` across every book, COMPACT: a dense list, not roomy cards.
- Filter by type, book, author, tag, colour and date. Full-text search.
- Each item links to the exact spot in the Reader.
- Export to Markdown, per book or everything.

### Import
- **Books.xlsx** (Asaf's spreadsheet, which he will attach to the Stage 1 build).
  - Sheet `Library` has columns Year, Title, Author, Status: 389 rows.
    - Year `0` means ancient or unknown, so set it null and flag it for review.
    - An empty Status means `unread`. "Finished" means `finished`. "Reading" means `reading`.
    - "N/A" as author means no author link.
    - "Collection" in brackets in a title is removed from the title and stored as `form`/type "Collection".
  - Sheet `Modern Wisdom Reading List` has columns Book Title, Status, Author, Genre, Fiction / Non-Fiction: 197 rows.
    - Titles are in ALL CAPS: convert to title case.
    - `recommended_by = "Modern Wisdom"`.
    - Genre goes to `genre`. Fiction / Non-Fiction goes to `form`.
- Re-importing updates matches by normalised title + author. It never duplicates.
- Misspellings (e.g. "Necrinomicon", "Picketty", "Dostoyevsky" vs "Dostoevsky"): the enrichment step proposes corrections in a review list that Asaf approves. Never correct silently.
- No ratings exist in the sheet. Ratings start empty.

## 8. Performance budget
- First load on the iPad mini over 4G: under 2 s to usable. Code-split the Reader and Reading Now.
- The Library table virtualises rows. It must scroll smoothly with 5,000 books.
- Cover thumbnails are lazy-loaded at the size they're shown.
- No layout shift when covers load (fixed aspect boxes).

## 9. Build stages

Each stage ends with something Asaf can use, and is verified before the next spec is written.

1. **Foundation + Library + spreadsheet import.** Shell, theme, back/forward, sign-in, schema, Library table and grid, editing, undo, tags, lists, statuses, custom fields, Books.xlsx import. *Replaces the spreadsheet on the Mac.*
2. **Enrichment.** Open Library / Google Books / Wikipedia lookups, covers, dates, descriptions, author data, add-by-search, the misspelling review list, the bk_cache table.
3. **Authors + Book pages.** Authors tab, author page with bibliography table and import, book page, global search.
4. **Reader core.** R2 upload via presigned URLs, foliate-js, contents drawer, jump history and back pill, bookmarks, Aa panel, position sync, offline cache.
5. **Annotations + Notes.** Highlights, quotes, notes, pins, the Notes section, Markdown export.
6. **Reading Now oak table.**
7. **Page curl.**
8. **PWA polish.** Manifest and icons, install on iPad / iPhone / Mac, persistent storage, an orientation and size QA pass on every screen, and a 60 fps pass on the iPad mini.

## 10. Verification (every stage)
- `npx tsc --noEmit`, `npx vitest run` and `npm run build` must all pass. Claude verifies independently by cloning the public repo with `git clone --depth 5` and running them itself.
- Each stage spec lists acceptance checks. Asaf checks them on the iPad mini and the Mac.

## 11. Still open

- Whether the Reader's highlight colours get names (e.g. gold = "quote-worthy") that become filters in Notes.
