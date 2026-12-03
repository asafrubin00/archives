import { useCallback } from 'react';
import { applyBookPatch, newBook } from './books';
import { newAuthor, type ImportPlan } from './importSheet';
import { useStore, type Change } from './store';
import type { Candidate } from './match';
import type { Author, Book, BookAuthor, Field, FieldType, List, Status, Tag } from './types';
import { nameKey, now, uid } from './util';

/** Every change to the library goes through here, so each one can be undone. */
export function useOps() {
  const st = useStore();
  const { data, ix, commit } = st;

  const editBooks = useCallback(async (ids: string[], patch: Partial<Book> | ((b: Book) => Partial<Book>), label: string) => {
    const changes: Change[] = [];
    for (const id of ids) {
      const b = ix.books.get(id);
      if (!b) continue;
      const p = { ...(typeof patch === 'function' ? patch(b) : patch) };
      // A year you type (or set from a review) is yours: the lookups never change it again
      if (('pub_year' in p || 'pub_date' in p) && !('pub_year_source' in p)) p.pub_year_source = 'you';
      changes.push({ table: 'bk_books', before: b, after: { ...applyBookPatch(b, p), updated_at: now() } });
    }
    await commit(label, changes);
  }, [ix, commit]);

  const setCustom = useCallback((id: string, fieldId: string, value: unknown, label: string) =>
    editBooks([id], (b) => ({ custom: { ...b.custom, [fieldId]: value } }), label), [editBooks]);

  /** Puts a field back to the value it was imported with. */
  const revertField = useCallback((b: Book, field: string) => {
    const v = b.imported[field];
    const patch: Partial<Book> = field === 'status' ? { status: v as Status, status_locked: false } : { [field]: v } as Partial<Book>;
    if (field === 'pub_year' || field === 'pub_date') patch.pub_year_source = (b.imported.pub_year_source as string | undefined) ?? null;
    return editBooks([b.id], patch, `Reverted ${field.replace(/_/g, ' ')}`);
  }, [editBooks]);

  /** New author list for a book ("A, B"): reuses authors with the same name, creates the rest, drops orphaned ones. */
  const setAuthors = useCallback(async (bookId: string, names: string[]) => {
    const changes: Change[] = [];
    const old = data.bk_book_authors.filter((ba) => ba.book_id === bookId);
    for (const ba of old) changes.push({ table: 'bk_book_authors', before: ba, after: null });
    const made = new Map<string, string>();
    names.map((n) => n.trim()).filter(Boolean).forEach((n, i) => {
      const k = nameKey(n);
      let aid = ix.authorByKey.get(k)?.id ?? made.get(k);
      if (!aid) { const a = newAuthor(n); aid = a.id; made.set(k, aid); changes.push({ table: 'bk_authors', before: null, after: a }); }
      const link: BookAuthor = { id: uid(), book_id: bookId, author_id: aid, role: 'author', position: i };
      changes.push({ table: 'bk_book_authors', before: null, after: link });
    });
    await commit('Authors changed', changes);
  }, [data, ix, commit]);

  const addBook = useCallback(async (p: { title: string; authors: string[]; year: number | null; status: Status }) => {
    const b = newBook({ title: p.title.trim(), pub_year: p.year, status: p.status, status_locked: p.status !== 'unread', progress: p.status === 'finished' ? 100 : 0 });
    const changes: Change[] = [{ table: 'bk_books', before: null, after: b }];
    const made = new Map<string, string>();
    p.authors.map((n) => n.trim()).filter(Boolean).forEach((n, i) => {
      const k = nameKey(n);
      let aid = ix.authorByKey.get(k)?.id ?? made.get(k);
      if (!aid) { const a = newAuthor(n); aid = a.id; made.set(k, aid); changes.push({ table: 'bk_authors', before: null, after: a }); }
      changes.push({ table: 'bk_book_authors', before: null, after: { id: uid(), book_id: b.id, author_id: aid, role: 'author', position: i } });
    });
    await commit(`Added “${b.title}”`, changes);
    return b;
  }, [ix, commit]);

  const deleteBooks = useCallback(async (ids: string[]) => {
    const drop = new Set(ids);
    const changes: Change[] = [];
    for (const id of ids) { const b = ix.books.get(id); if (b) changes.push({ table: 'bk_books', before: b, after: null }); }
    for (const r of data.bk_book_authors) if (drop.has(r.book_id)) changes.push({ table: 'bk_book_authors', before: r, after: null });
    for (const r of data.bk_book_tags) if (drop.has(r.book_id)) changes.push({ table: 'bk_book_tags', before: r, after: null });
    for (const r of data.bk_list_items) if (drop.has(r.book_id)) changes.push({ table: 'bk_list_items', before: r, after: null });
    for (const r of data.bk_reading_state) if (drop.has(r.book_id)) changes.push({ table: 'bk_reading_state', before: r, after: null });
    for (const r of data.bk_annotations) if (drop.has(r.book_id)) changes.push({ table: 'bk_annotations', before: r, after: null });
    await commit(`Deleted ${ids.length === 1 ? 'a book' : `${ids.length} books`}`, changes);
  }, [data, ix, commit]);

  /** Puts a book in a series by name (reusing one with that name, or making it), with its number in the series. Empty name takes it out. */
  const setSeries = useCallback(async (bookId: string, name: string, index: number | null) => {
    const b = ix.books.get(bookId);
    if (!b) return;
    const changes: Change[] = [];
    let sid: string | null = null;
    if (name.trim()) {
      const have = data.bk_series.find((x) => x.name.trim().toLowerCase() === name.trim().toLowerCase());
      if (have) sid = have.id;
      else { const t = now(); const row = { id: uid(), name: name.trim(), description: null, created_at: t, updated_at: t }; sid = row.id; changes.push({ table: 'bk_series', before: null, after: row }); }
    }
    changes.push({ table: 'bk_books', before: b, after: { ...b, series_id: sid, series_index: sid ? index : null, updated_at: now() } });
    await commit('Series changed', changes);
  }, [data, ix, commit]);

  const updateAuthor = useCallback((a: Author, patch: Partial<Author>, label: string) =>
    commit(label, [{ table: 'bk_authors', before: a, after: { ...a, ...patch, updated_at: now() } }]), [commit]);

  /** Adds works from an author's bibliography as unread books, linked to that author (and any co-authors). */
  const importWorks = useCallback(async (author: Author, works: Candidate[]) => {
    const changes: Change[] = [];
    const made = new Map<string, string>();
    const ids: string[] = [];
    for (const c of works) {
      const fields: Partial<Book> = { title: c.title, pub_year: c.year, pub_year_source: c.year !== null ? 'openlibrary' : null, ol_work_id: c.key, cover_url: c.cover, pages: c.pages, language: c.language, source: 'openlibrary' };
      const b = newBook({ ...fields, title: c.title, imported: { ...fields } });
      ids.push(b.id);
      changes.push({ table: 'bk_books', before: null, after: b });
      changes.push({ table: 'bk_book_authors', before: null, after: { id: uid(), book_id: b.id, author_id: author.id, role: 'author', position: 0 } });
      c.authors.filter((n) => nameKey(n) !== nameKey(author.name) && n.split(' ').pop()?.toLowerCase() !== author.name.split(' ').pop()?.toLowerCase()).slice(0, 3).forEach((n, i) => {
        const k = nameKey(n);
        let aid = ix.authorByKey.get(k)?.id ?? made.get(k);
        if (!aid) { const a = newAuthor(n); aid = a.id; made.set(k, aid); changes.push({ table: 'bk_authors', before: null, after: a }); }
        changes.push({ table: 'bk_book_authors', before: null, after: { id: uid(), book_id: b.id, author_id: aid, role: 'author', position: i + 1 } });
      });
      // Already looked up: no need for the Open Library pass, only the Wikidata year check
      changes.push({ table: 'bk_cache', before: null, after: { id: `match:${b.id}`, source: 'match', query: `match:${b.id}`, payload: { status: 'applied', key: c.key }, fetched_at: now() } });
    }
    await commit(`Added ${works.length === 1 ? `“${works[0].title}”` : `${works.length} books`} from ${author.name}`, changes);
    return ids;
  }, [ix, commit]);

  // ——— Tags ———
  const createTag = useCallback(async (name: string, color: string | null = null) => {
    const t = now();
    const tag: Tag = { id: uid(), name: name.trim(), color, position: data.bk_tags.length, created_at: t, updated_at: t };
    await commit(`Tag “${tag.name}” created`, [{ table: 'bk_tags', before: null, after: tag }]);
    return tag;
  }, [data, commit]);
  const updateTag = useCallback((tag: Tag, patch: Partial<Tag>, label: string) =>
    commit(label, [{ table: 'bk_tags', before: tag, after: { ...tag, ...patch, updated_at: now() } }]), [commit]);
  const deleteTag = useCallback((tag: Tag) => commit(`Tag “${tag.name}” deleted`, [
    { table: 'bk_tags', before: tag, after: null },
    ...data.bk_book_tags.filter((bt) => bt.tag_id === tag.id).map((bt): Change => ({ table: 'bk_book_tags', before: bt, after: null })),
  ]), [data, commit]);
  const tagBooks = useCallback((tagId: string, ids: string[], on: boolean) => {
    const name = data.bk_tags.find((t) => t.id === tagId)?.name ?? 'tag';
    const have = new Map(data.bk_book_tags.filter((bt) => bt.tag_id === tagId).map((bt) => [bt.book_id, bt]));
    const changes: Change[] = on
      ? ids.filter((id) => !have.has(id)).map((id) => ({ table: 'bk_book_tags', before: null, after: { id: uid(), book_id: id, tag_id: tagId } }))
      : ids.filter((id) => have.has(id)).map((id) => ({ table: 'bk_book_tags', before: have.get(id)!, after: null }));
    return commit(`${on ? 'Tagged' : 'Untagged'} ${ids.length === 1 ? '1 book' : `${ids.length} books`} “${name}”`, changes);
  }, [data, commit]);

  // ——— Lists ———
  const createList = useCallback(async (name: string, quiet = false) => {
    const t = now();
    const list: List = { id: uid(), name: name.trim(), description: null, ranked: false, position: data.bk_lists.length, cover_book_id: null, created_at: t, updated_at: t };
    await commit(`List “${list.name}” created`, [{ table: 'bk_lists', before: null, after: list }], { quiet });
    return list;
  }, [data, commit]);
  const updateList = useCallback((list: List, patch: Partial<List>, label: string) =>
    commit(label, [{ table: 'bk_lists', before: list, after: { ...list, ...patch, updated_at: now() } }]), [commit]);
  const deleteList = useCallback((list: List) => commit(`List “${list.name}” deleted`, [
    { table: 'bk_lists', before: list, after: null },
    ...data.bk_list_items.filter((li) => li.list_id === list.id).map((li): Change => ({ table: 'bk_list_items', before: li, after: null })),
  ]), [data, commit]);
  const listBooks = useCallback((listId: string, ids: string[], on: boolean) => {
    const name = data.bk_lists.find((l) => l.id === listId)?.name ?? 'list';
    const items = data.bk_list_items.filter((li) => li.list_id === listId);
    const have = new Map(items.map((li) => [li.book_id, li]));
    let pos = items.reduce((m, li) => Math.max(m, li.position), -1);
    const changes: Change[] = on
      ? ids.filter((id) => !have.has(id)).map((id) => ({ table: 'bk_list_items', before: null, after: { id: uid(), list_id: listId, book_id: id, position: ++pos } }))
      : ids.filter((id) => have.has(id)).map((id) => ({ table: 'bk_list_items', before: have.get(id)!, after: null }));
    return commit(`${on ? 'Added' : 'Removed'} ${ids.length === 1 ? '1 book' : `${ids.length} books`} ${on ? 'to' : 'from'} “${name}”`, changes);
  }, [data, commit]);
  const reorderList = useCallback((listId: string, bookIds: string[]) => {
    const items = new Map(data.bk_list_items.filter((li) => li.list_id === listId).map((li) => [li.book_id, li]));
    const changes: Change[] = bookIds.flatMap((id, i) => { const li = items.get(id); return li && li.position !== i ? [{ table: 'bk_list_items' as const, before: li, after: { ...li, position: i } }] : []; });
    return commit('List reordered', changes, { quiet: true });
  }, [data, commit]);
  const reorderLists = useCallback((ids: string[]) => {
    const changes: Change[] = ids.flatMap((id, i) => { const l = data.bk_lists.find((x) => x.id === id); return l && l.position !== i ? [{ table: 'bk_lists' as const, before: l, after: { ...l, position: i } }] : []; });
    return commit('Lists reordered', changes, { quiet: true });
  }, [data, commit]);

  // ——— Custom fields ———
  const createField = useCallback(async (name: string, type: FieldType, options: string[]) => {
    const t = now();
    const f: Field = { id: uid(), name: name.trim(), type, options, position: data.bk_fields.length, created_at: t, updated_at: t };
    await commit(`Field “${f.name}” created`, [{ table: 'bk_fields', before: null, after: f }]);
    return f;
  }, [data, commit]);
  const deleteField = useCallback((f: Field) => commit(`Field “${f.name}” deleted`, [{ table: 'bk_fields', before: f, after: null }]), [commit]);

  // ——— Import ———
  const applyImport = useCallback((plan: ImportPlan) => commit(
    `Imported ${plan.newBooks.length} new, updated ${plan.updates.length}`,
    [
      ...plan.newAuthors.map((r): Change => ({ table: 'bk_authors', before: null, after: r })),
      ...plan.newTags.map((r): Change => ({ table: 'bk_tags', before: null, after: r })),
      ...plan.newBooks.map((r): Change => ({ table: 'bk_books', before: null, after: r })),
      ...plan.updates.map((u): Change => ({ table: 'bk_books', before: u.before, after: u.after })),
      ...plan.newBookAuthors.map((r): Change => ({ table: 'bk_book_authors', before: null, after: r })),
      ...plan.newBookTags.map((r): Change => ({ table: 'bk_book_tags', before: null, after: r })),
    ],
  ), [commit]);

  return { editBooks, updateAuthor, importWorks, setSeries, setCustom, revertField, setAuthors, addBook, deleteBooks, createTag, updateTag, deleteTag, tagBooks, createList, updateList, deleteList, listBooks, reorderList, reorderLists, createField, deleteField, applyImport };
}
