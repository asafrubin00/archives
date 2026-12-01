# Archives

A private library and reader for books. It does two jobs: a book information library holding every book read, being read or wanted (thousands, most without a file), and, from Stage 4, an EPUB reader that syncs across iPad, iPhone and Mac.

Dark by default, compact, and built to be added to the home screen.

## What works now (Stage 1)

- **Library:**
  - compact table by default: cover, title, author, published, year, rating, % complete
  - grid view
  - every column can be shown, hidden, reordered, resized and sorted (shift-click adds a second sort)
- **Filters:**
  - any column, combined with AND
  - can be saved as named views in the sidebar
- **Editing:**
  - click any cell to edit it; the details panel has every field
  - "Edited · Revert" on anything changed since import
  - Undo for everything (Cmd+Z, or the Undo button in the message after each change)
- **Statuses:** Reading, Unread, On Hold, Finished, DNF.
  - Status follows progress unless you set it by hand.
  - Finishing a book fills "Date completed".
- **Lists:** your own collections, which can be ranked and reordered by drag. A "Reading List" is made for you.
- **Tags:** your own, with colours. Add them to the table as a column and filter by them.
- **Custom fields:** add any field (text, number, date, choice, yes/no, link). It works like a built-in column.
- **Bulk changes:** tick rows (shift-click for a range), then set status, rating, tags, lists or "Recommended by" on all of them at once.
- **Import:** your Books.xlsx, or any .xlsx/.csv with Title, Author, Year and Status columns. There's a preview first, it never duplicates books, and it never overwrites your edits.
- **Back and forward** everywhere, returning you to the same scroll position. Cmd+[ and Cmd+] also work.
- **Light/dark toggle** in the top bar.

## Stack

- Vite + React + TypeScript, mirroring Sav Stanfield.
- Supabase: Archives lives in the **SavStanfield** project. Every table is prefixed `bk_`, so nothing touches Sav Stanfield's own tables.
- Sign-in is the same email and password as Sav Stanfield.
- Without Supabase settings, the app runs in browser-only mode (IndexedDB), which is handy for trying it out.

## Setup

1. In Supabase (project SavStanfield), open the SQL Editor, paste in `supabase/001-books.sql` and click Run. It's safe to run more than once.
2. Deploy to Vercel (import this repo) and set two environment variables, the same values Sav Stanfield uses:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
3. In Supabase → Authentication → URL Configuration, add the Vercel URL to **Redirect URLs**.
4. Sign in, open **Settings & import** from the account menu, and choose Books.xlsx.

## Local dev

```
cp .env.example .env.local   # fill in, or leave empty for browser-only mode
npm install
npm run dev
```

Checks: `npx tsc --noEmit -p tsconfig.app.json`, `npm test`, `npm run build`.

## Plan

The full spec is in `specs/00-overview.md`, and the Stage 1 spec is in `specs/01-stage1-foundation-library.md`.

The stages:
1. Library (done)
2. Online lookups and covers
3. Authors and book pages
4. Reader
5. Highlights and Notes
6. The oak table
7. Page curl
8. Home-screen polish
