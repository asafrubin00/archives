-- Archives schema. Lives in the SavStanfield Supabase project; every table is prefixed bk_.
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
