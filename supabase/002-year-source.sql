-- Archives: where each book's year came from, and its Wikidata item. Safe to re-run.
-- Run: Supabase → SavStanfield → SQL Editor → paste → Run.
alter table bk_books add column if not exists pub_year_source text;  -- 'wikidata' | 'openlibrary' | 'sheet' | 'you'
alter table bk_books add column if not exists wikidata_id text;
