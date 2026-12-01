# Stage 1: Foundation + Library + spreadsheet import

Read `00-overview.md` first. It holds the decisions, design tokens and data model this stage builds on. Build ONLY what this file asks for. Reader, Reading Now, enrichment, author pages and Notes come in later stages, so leave clean placeholders for them and nothing more.

**Goal:** by the end of this stage Asaf can stop using his Books.xlsx spreadsheet on the Mac. His library is imported, and he can browse, sort, filter, edit, rate, tag and organise it in a compact table, in dark or light mode, with back/forward that never loses his place.

---

## 1. Repo and project setup

1. Create a new public GitHub repo under `asafrubin00`, named `book-app` (placeholder until Asaf names it).
2. Scaffold it to match Sav Stanfield (`asafrubin00/savstanfield`):
   - Vite 5 + React 18 + TypeScript 5.6 + react-router-dom 6, plus `@supabase/supabase-js` 2, `idb-keyval`, `xlsx` (SheetJS) and `@dnd-kit/*` (for column and list reordering).
   - Add `@tanstack/react-virtual` for row virtualisation.
   - Add `vitest` as a dev dependency with an `npm test` script.
   - Copy and adapt these from Sav Stanfield rather than rewriting them:
     - `src/lib/nav.tsx` (`useScrollMemory` and `usePageState`)
     - `parseWhen` from `src/lib/edits.ts`
     - `uid`/`now` from `src/lib/util.ts`
     - the Supabase adapter pattern and the local (IndexedDB) fallback from `src/lib/db.ts`
     - the password + magic-link sign-in screen from `App.tsx`
     - `vercel.json` (the SPA rewrite)
   - Do not copy music-specific code.
3. Environment variables (Vercel and `.env.local`): `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, the SAME values as Sav Stanfield's Supabase project `SavStanfield` (ref `wrvemxbzonqkzqaikiht`). Add `.env.example`.
4. README: what it is, stack, setup steps (including "add the deployed URL to Supabase → Authentication → URL Configuration → Redirect URLs"), and local dev. Plain English.

## 2. Database migration: `supabase/001-books.sql`

Create this file exactly. Asaf runs it once in the Supabase SQL editor of the `SavStanfield` project. It must be safe to re-run (`if not exists` / `drop policy if exists`). It must NOT touch any table without the `bk_` prefix.

```sql
-- Book app schema. Lives in the SavStanfield Supabase project; every table is prefixed bk_.
-- Run once: Supabase → SQL Editor → paste → Run. Safe to re-run.

create table if not exists bk_books (
  owner uuid not null default auth.uid(),
  id text not null,
  title text not null,
  subtitle text,
  sort_title text,
  pub_date text,                       -- 'YYYY-MM-DD' or 'YYYY-MM'
  pub_year int,                        -- negative = BC
  pub_year_approx boolean not null default false,
  status text not null default 'unread' check (status in ('unread','reading','on_hold','finished','dnf')),
  status_locked boolean not null default false,
  rating smallint check (rating between 1 and 5),
  progress numeric not null default 0 check (progress between 0 and 100),
  date_started date,
  date_completed date,
  last_opened_at timestamptz,
  series_id text,
  series_index numeric,
  recommended_by text,
  genre text,
  form text,                           -- 'Fiction' | 'Non-fiction' | 'Collection' | free text
  description text,
  pages int,
  language text,
  isbn13 text,
  ol_work_id text,
  google_id text,
  cover_url text,
  cover_custom_key text,
  epub_key text,
  epub_size int,
  epub_sha256 text,
  custom jsonb not null default '{}',
  imported jsonb not null default '{}',
  source text not null default 'manual',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner, id)
);

create table if not exists bk_authors (
  owner uuid not null default auth.uid(),
  id text not null,
  name text not null,
  sort_name text,
  born text,
  died text,
  birthplace text,
  bio text,
  photo_url text,
  ol_author_id text,
  wikidata_id text,
  links jsonb not null default '{}',
  custom jsonb not null default '{}',
  imported jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner, id)
);

create table if not exists bk_book_authors (
  owner uuid not null default auth.uid(),
  id text not null,
  book_id text not null,
  author_id text not null,
  role text not null default 'author',
  position int not null default 0,
  primary key (owner, id)
);

create table if not exists bk_series (
  owner uuid not null default auth.uid(),
  id text not null,
  name text not null,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner, id)
);

create table if not exists bk_tags (
  owner uuid not null default auth.uid(),
  id text not null,
  name text not null,
  color text,
  position int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner, id)
);

create table if not exists bk_book_tags (
  owner uuid not null default auth.uid(),
  id text not null,
  book_id text not null,
  tag_id text not null,
  primary key (owner, id)
);

create table if not exists bk_lists (
  owner uuid not null default auth.uid(),
  id text not null,
  name text not null,
  description text,
  ranked boolean not null default false,
  position int not null default 0,
  cover_book_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner, id)
);

create table if not exists bk_list_items (
  owner uuid not null default auth.uid(),
  id text not null,
  list_id text not null,
  book_id text not null,
  position int not null default 0,
  primary key (owner, id)
);

create table if not exists bk_fields (
  owner uuid not null default auth.uid(),
  id text not null,
  name text not null,
  type text not null check (type in ('text','number','date','select','multiselect','boolean','url')),
  options jsonb not null default '[]',
  position int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner, id)
);

create table if not exists bk_reading_state (
  owner uuid not null default auth.uid(),
  id text not null,                    -- = book_id
  book_id text not null,
  cfi text,
  percent numeric,
  chapter_label text,
  page_label text,
  device text,
  updated_at timestamptz not null default now(),
  primary key (owner, id)
);

create table if not exists bk_annotations (
  owner uuid not null default auth.uid(),
  id text not null,
  book_id text not null,
  kind text not null check (kind in ('highlight','quote','note','bookmark','pin')),
  cfi_range text,
  text text,
  note text,
  color text,
  chapter_label text,
  page_label text,
  pin_label text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner, id)
);

create table if not exists bk_settings (
  owner uuid not null default auth.uid(),
  id text not null,                    -- = key
  value jsonb not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (owner, id)
);

create table if not exists bk_cache (
  owner uuid not null default auth.uid(),
  id text not null,                    -- source + ':' + query
  source text not null,
  query text not null,
  payload jsonb not null,
  fetched_at timestamptz not null default now(),
  primary key (owner, id)
);

do $$
declare t text;
begin
  foreach t in array array['bk_books','bk_authors','bk_book_authors','bk_series','bk_tags','bk_book_tags','bk_lists','bk_list_items','bk_fields','bk_reading_state','bk_annotations','bk_settings','bk_cache']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists owner_all on %I', t);
    execute format('create policy owner_all on %I for all using (owner = auth.uid()) with check (owner = auth.uid())', t);
  end loop;
end $$;

create index if not exists bk_book_authors_book_idx on bk_book_authors (owner, book_id);
create index if not exists bk_book_authors_author_idx on bk_book_authors (owner, author_id);
create index if not exists bk_book_tags_book_idx on bk_book_tags (owner, book_id);
create index if not exists bk_list_items_list_idx on bk_list_items (owner, list_id);
create index if not exists bk_annotations_book_idx on bk_annotations (owner, book_id);
create index if not exists bk_books_status_idx on bk_books (owner, status);
```

## 3. App shell

**Theme:**
- CSS variables exactly as in overview section 4. `data-theme="dark"` is the default on first load.
- The toggle sits in the top bar on every screen. The choice is saved in `localStorage` (per device) and in `bk_settings` key `theme`.

**Top bar** (46 px on Mac, 44 px on iPad):
- Back and Forward buttons (disabled when there's nowhere to go)
- the section nav: Reading Now · Library · Authors · Notes
- search field (UI only this stage; it filters the current table)
- theme toggle
- account menu (Settings, Sign out)

**Routes:**
- `/` is Reading Now: placeholder this stage, a simple compact list of `reading` books.
- `/library` (default after sign-in this stage)
- `/library/status/:status`
- `/list/:id`
- `/tag/:id`
- `/book/:id`: a simple details page this stage, reusing the details panel full width.
- `/authors` and `/author/:id`: placeholders that say "Coming in Stage 3".
- `/notes`: placeholder.
- `/settings`

**Back/forward:** use the copied `useScrollMemory` + `usePageState` so that going back restores scroll position, sort, filters, view (list or grid), the selected row and open panels.
- Filter and sort changes REPLACE the history entry.
- Opening a book, list, tag or status PUSHES one.
- Keyboard: Cmd+[ / Cmd+], Alt+← / Alt+→, `/` focuses search, Esc closes panels.

**Phone (≤ 430 px):** the section nav becomes a bottom tab bar, and the back/forward buttons stay top-left.

## 4. Library

The layout matches the prototype's Library screen (Mac): left sidebar 196 px, table, and a details panel 300 px that slides in from the right when a row is opened.

### 4.1 Sidebar
- **Status:** All · Reading · Unread · On Hold · Finished · DNF, each with a count and a coloured dot.
- **Lists:** "+" creates a list. Lists can be renamed inline, reordered by drag and deleted (with a confirm prompt). Clicking a list opens `/list/:id`, the same table filtered to that list, plus a "Rank" toggle that shows a # column and lets Asaf reorder rows by drag when `ranked` is true. A default list "Reading List" is created on first run.
- **Tags:** "+" creates a tag. Tags can be renamed, recoloured from 8 preset colours and deleted. Clicking a tag opens `/tag/:id`.
- On iPad portrait the sidebar is a slide-over from a button. On iPad landscape and Mac it is always visible.

### 4.2 Table (list view, the default)
- Row 34 px, header 30 px sticky, 13 px text, virtualised with `@tanstack/react-virtual`. It must scroll smoothly with 5,000 rows.
- **Default columns, in order:**
  - Cover thumb (20×30, typographic fallback block coloured from a hash of the title)
  - Title (bold, links to `/book/:id`)
  - Author (links to `/author/:id`; several authors comma-separated, each a separate link)
  - Date of publication
  - Year of publication (negative shows as "750 BC"; approximate shows as "c. 750 BC")
  - Rating (5 clickable stars; click the current value to clear it)
  - % Complete (thin bar + number)
- **Optional columns** (in the Columns menu):
  - Status
  - Date completed
  - Date started
  - Tags (chips)
  - Lists
  - Series (+ index)
  - Recommended by
  - Genre
  - Form
  - Pages
  - Language
  - ISBN
  - Added (`created_at`)
  - every custom field from `bk_fields`
- **Columns menu:**
  - show/hide with checkboxes
  - drag to reorder
  - "+ New field" creates a `bk_fields` row (name + type, with options for select types)
  - "Reset to default"
- Column widths can be dragged from the header edge.
- Column setup (visible columns, order, widths, sort, filters) is saved PER VIEW in `bk_settings` under key `view:<route>`, so the Library, each list and each tag remember their own setup.
- **Sorting:** click a header to sort by it, click again to flip, shift-click to add a secondary sort. Empty values always sort last. Titles sort by `sort_title`, which defaults to the title without a leading "The", "A" or "An".
- **Filtering:** a "Filter" button adds rules (field, operator, value), combined with AND.
  - Operators depend on type: text contains / is / is empty; number and year = ≠ < > between; date before / after / between; select is / is not; rating ≥.
  - Active filters show as removable chips above the table.
  - "Save view" saves the current filters, columns and sort as a named view, listed under the sidebar's Status section.
- **Inline editing:** click any editable cell to edit it in place (adapt Sav Stanfield's `EditCell`). Enter saves, Esc cancels, Tab moves to the next cell. Saving is optimistic, with an error toast that rolls back if the save fails.
- **Bulk select:** checkbox column on hover, shift-click for a range, Cmd+A for all visible rows. A bulk bar (adapt Sav Stanfield's `BulkBar`) can:
  - set status
  - set rating
  - add/remove tag
  - add to list
  - set "Recommended by"
  - delete (with a confirm prompt)
- **Undo:** every edit, inline or bulk, goes on an undo stack (at least 50 steps). Cmd+Z / Cmd+Shift+Z, plus a visible Undo button in a toast after each change, e.g. "Rating set on 12 books · Undo".

### 4.3 Grid view
- A List | Grid toggle sits in the table toolbar and is remembered per view.
- Covers at minimum 104 px wide (Mac) / 96 px (iPad), aspect 2:3, gap 16×14. Title (12 px, one line) and author (11 px, muted) underneath, and a 3 px progress strip on the cover.
- Typographic fallback cover: title in Source Serif 4, clamped to 3 lines, auto-shrinking from 14 px to 10 px to fit. Text must NEVER overflow the cover.
- The same filters and sort as the table.

### 4.4 Details panel / book page
- Opens when a title or cover is clicked. Esc or Close shuts it.
- Fields, all editable:
  - Title
  - Subtitle
  - Authors (multi, with role)
  - Date of publication
  - Year of publication
  - Approximate year (checkbox)
  - Status (with a "locked" indicator when set by hand)
  - Rating
  - Progress
  - Date started
  - Date completed
  - Series + index
  - Tags
  - Lists
  - Recommended by
  - Genre
  - Form
  - Pages
  - Language
  - ISBN
  - Description
  - every custom field
- **Edited · Revert:** if a field's value differs from `imported[field]`, show "Edited · Revert" beside its label. Revert restores the imported value and goes on the undo stack too.
- Dates accept any reasonable input via `parseWhen` ("16 May 1989", "1989-05-16", "May 1989", "1989"). Typing only a year fills `pub_year` and leaves `pub_date` empty. Typing a full date fills both.
- **Status rules:**
  - Setting status by hand sets `status_locked = true`.
  - A "Let progress decide" link unlocks it.
  - Setting status to Finished fills `date_completed` with today if it's empty.
  - Setting progress to 100 does the same unless the status is locked.
- "Cover" and "Attach EPUB" buttons are shown but disabled, with "Coming soon" tooltips (Stage 2 and Stage 4).

### 4.5 Add book
- "+ Add book" opens a compact form: title (required), author(s), year, status. Save adds the book and opens its details panel.
- Search-to-add from Open Library comes in Stage 2. Leave a disabled "Search online" tab.

## 5. Import: Books.xlsx

Settings → Import → choose a file (.xlsx or .csv). Parse it in the browser with SheetJS.

**Sheet `Library`** (columns: Year, Title, Author, Status):
- Year
  - A number other than 0 becomes `pub_year`.
  - `0` or empty becomes null, and the row is flagged "Year missing" in the review list.
- Title
  - Trim it.
  - If it ends in " (Collection)", strip that and set `form = 'Collection'`.
- Author
  - "N/A" or empty means no author.
  - Split co-authors on " & " and " and " into separate authors. "Stephen J. Dubner & Steven D. Levitt" becomes two.
  - Reuse an existing author when the normalised name matches (lower case, punctuation and spaces collapsed, "J.R.R." = "J. R. R.").
- Status
  - "Finished" → `finished`
  - "Reading" → `reading`
  - empty → `unread`
  - anything else → keep as a tag named after the value, status `unread`

**Sheet `Modern Wisdom Reading List`** (columns: Book Title, Status, Author, Genre, Fiction / Non-Fiction):
- Book Title: convert ALL CAPS to title case. Keep small words (a, an, the, of, and, in, on, to, for) lower case unless they're first. Keep a subtitle after ":" in title case too.
- Genre: replace line breaks with ", " and store in `genre`.
- Fiction / Non-Fiction goes to `form`.
- Set `recommended_by = 'Modern Wisdom'`.
- Status: same mapping as the Library sheet.

**Matching and re-import:**
- A row matches an existing book when the normalised title + the normalised first author are equal.
- A matching row UPDATES only the fields that came from the sheet and are not edited, i.e. where the current value still equals `imported[field]`. Asaf's edits are never overwritten.
- A row that appears in both sheets is one book: merge them, so the book keeps the Library sheet's year and status AND gets `recommended_by = 'Modern Wisdom'`.
- Every imported field value is also written to `imported[field]`.
- Set `source = 'sheet'`.

**Before writing anything, show a preview screen:**
- counts: new books, updated books, new authors, unchanged
- a review list of flagged rows (year missing, possible duplicate titles)
- then an "Import" button

**After import:** a summary with Undo, which deletes the books and authors that import created and reverts the updates.

Write it in `src/lib/importSheet.ts` with pure functions (row → book/author records, title-case, name normalisation, matching), covered by unit tests (section 7).

## 6. Data layer
- Adapt Sav Stanfield's `db.ts` adapter: `loadAll`, `upsert(table, rows)`, `remove(table, ids)`, paged loading in 1,000-row chunks, the `clean()` that strips `owner`, and the local IndexedDB mode when no Supabase env vars are set.
- An in-memory store with indexes:
  - books by id
  - authors by id and by normalised name
  - authors by book
  - books by author
  - tags by book
  - books by tag
  - list items by list
- Every write updates the store optimistically, then persists. A failed write rolls back and shows a toast.
- `updated_at` is set on every write.

## 7. Tests (vitest)
- `importSheet`:
  - status mapping
  - year 0 → null + flag
  - "(Collection)" stripping
  - co-author splitting
  - title-casing of ALL CAPS titles, including small words and subtitles
  - name normalisation ("J.R.R. Tolkien" = "J. R. R. Tolkien")
  - matching across the two sheets
  - re-import that doesn't overwrite edited fields
- Year display: −750 + approx → "c. 750 BC"; 1989 → "1989".
- `parseWhen` cases (copy Sav Stanfield's behaviour).
- Status rules:
  - progress 100 → finished + date_completed (unless locked)
  - a manual status locks it
- Sorting: empty values last; `sort_title` ignores leading articles.
- Undo stack: edit → undo → redo restores exact values, including bulk edits.

## 8. Acceptance checks (Asaf, on Mac and iPad mini)
1. Sign in with the same email + password as Sav Stanfield.
2. Run `supabase/001-books.sql`, then import Books.xlsx.
   - The preview shows the counts and a review list (ancient books flagged for missing year).
   - After import, All shows about 580 books (389 + 197, minus any merged).
3. The Library opens in LIST view, dark mode, with the seven default columns, compact (34 px rows).
4. Sort by Year, then by Author with shift-click. Filter Status = Finished AND Year between 1980 and 1999. Save that as a view and reopen it.
5. Open a book, change its year, see "Edited · Revert", click Revert. Cmd+Z restores the edit.
6. Rate 5 books from the table. Bulk-select 10 books and add the tag "Sci-fi". Undo from the toast.
7. Create a list "Russian winters", add 3 books, turn on Rank and reorder them.
8. Add a custom field "Where I bought it" (text), show it as a column, fill it in for one book.
9. Toggle to light mode and back. Every screen follows, and the choice survives a reload.
10. Open a book, then a tag, then a list. Back × 3 returns to the Library at the same scroll position, sort and filters. Forward works too.
11. iPad mini portrait and landscape:
    - the table is usable
    - the sidebar slides over in portrait
    - nothing overflows
    - scrolling 580 rows is smooth
12. iPhone: bottom tabs, and compact two-line rows in the table.
13. Grid view: covers are compact and neat, and no title text spills outside a cover.

## 9. Out of scope for this stage
Reader, EPUB upload, R2, Reading Now table, Open Library / Google Books / Wikipedia lookups, cover images, author pages, Notes, page curl, the PWA manifest and offline mode.

## 10. Hand-back
When done, push to `main` and report:
- the repo URL
- the Vercel URL
- the commit hash
- anything not done or done differently, with the reason

Claude will verify by cloning (`git clone --depth 5`) and running `npx tsc --noEmit`, `npx vitest run` and `npm run build`.
