export type Status = 'unread' | 'reading' | 'on_hold' | 'finished' | 'dnf';
export const STATUSES: Status[] = ['reading', 'unread', 'on_hold', 'finished', 'dnf'];
export const STATUS_LABEL: Record<Status, string> = { unread: 'Unread', reading: 'Reading', on_hold: 'On Hold', finished: 'Finished', dnf: 'DNF' };
export const STATUS_COLOR: Record<Status, string> = { reading: '#D4A24C', finished: '#6FA36B', unread: '#7D7A74', on_hold: '#6E9BD1', dnf: '#C2584A' };

export type Json = Record<string, unknown>;

export interface Book {
  id: string;
  title: string;
  subtitle: string | null;
  sort_title: string | null;
  pub_date: string | null;
  pub_year: number | null;
  pub_year_approx: boolean;
  /** Where the year came from: 'wikidata' | 'openlibrary' | 'sheet' | 'you'. */
  pub_year_source: string | null;
  wikidata_id: string | null;
  status: Status;
  status_locked: boolean;
  rating: number | null;
  progress: number;
  date_started: string | null;
  date_completed: string | null;
  last_opened_at: string | null;
  series_id: string | null;
  series_index: number | null;
  recommended_by: string | null;
  genre: string | null;
  form: string | null;
  description: string | null;
  pages: number | null;
  language: string | null;
  isbn13: string | null;
  ol_work_id: string | null;
  google_id: string | null;
  cover_url: string | null;
  cover_custom_key: string | null;
  epub_key: string | null;
  epub_size: number | null;
  epub_sha256: string | null;
  custom: Json;
  imported: Json;
  source: string;
  created_at: string;
  updated_at: string;
}

export interface Author {
  id: string;
  name: string;
  sort_name: string | null;
  born: string | null;
  died: string | null;
  birthplace: string | null;
  bio: string | null;
  photo_url: string | null;
  ol_author_id: string | null;
  wikidata_id: string | null;
  links: Json;
  custom: Json;
  imported: Json;
  created_at: string;
  updated_at: string;
}

export interface BookAuthor { id: string; book_id: string; author_id: string; role: string; position: number }
export interface Series { id: string; name: string; description: string | null; created_at: string; updated_at: string }
export interface Tag { id: string; name: string; color: string | null; position: number; created_at: string; updated_at: string }
export interface BookTag { id: string; book_id: string; tag_id: string }
export interface List { id: string; name: string; description: string | null; ranked: boolean; position: number; cover_book_id: string | null; created_at: string; updated_at: string }
export interface ListItem { id: string; list_id: string; book_id: string; position: number }
export type FieldType = 'text' | 'number' | 'date' | 'select' | 'multiselect' | 'boolean' | 'url';
export interface Field { id: string; name: string; type: FieldType; options: string[]; position: number; created_at: string; updated_at: string }
/** Where you are in a book. id = book id. Only real reading moves it; jumping through the contents doesn't. */
export interface ReadingState { id: string; book_id: string; cfi: string | null; percent: number | null; chapter_label: string | null; page_label: string | null; device: string | null; updated_at: string }
export type AnnotationKind = 'highlight' | 'quote' | 'note' | 'bookmark' | 'pin';
export interface Annotation {
  id: string; book_id: string; kind: AnnotationKind; cfi_range: string | null; text: string | null; note: string | null; color: string | null;
  chapter_label: string | null; page_label: string | null; pin_label: string | null; created_at: string; updated_at: string;
}
export interface Setting { id: string; value: unknown; updated_at: string }
/** Lookup bookkeeping: `match:<bookId>` (already looked up), `review:<bookId>` (waiting for you), `author:<authorId>` (author looked up). */
export interface CacheRow { id: string; source: string; query: string; payload: unknown; fetched_at: string }

export interface Tables {
  bk_books: Book;
  bk_authors: Author;
  bk_book_authors: BookAuthor;
  bk_series: Series;
  bk_tags: Tag;
  bk_book_tags: BookTag;
  bk_lists: List;
  bk_list_items: ListItem;
  bk_fields: Field;
  bk_settings: Setting;
  bk_cache: CacheRow;
  bk_reading_state: ReadingState;
  bk_annotations: Annotation;
}
export type TableName = keyof Tables;
export const TABLES: TableName[] = ['bk_books', 'bk_authors', 'bk_book_authors', 'bk_series', 'bk_tags', 'bk_book_tags', 'bk_lists', 'bk_list_items', 'bk_fields', 'bk_settings', 'bk_cache', 'bk_reading_state', 'bk_annotations'];
export type DataSet = { [K in TableName]: Tables[K][] };
export type Row = Tables[TableName];
