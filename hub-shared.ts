// What the door reads from arra's database: the shared rows only (`origin LIKE 'hub:%'`), through `host.db`, which opens
// the same SQLite connection read-only (PRAGMA query_only, so a write is refused by SQLite itself). A copy of core's
// src/arra/search.ts hubGroups() and readLocal(), the two pieces `GET /search` and `GET /doc/:id` use. The SQL is core's
// (FTS_MATCH_CONTENT, FTS_CONTENT_BY_ID of src/search/fts-lookup.ts). tests/shared.test.ts compares answers with core's.
import { buildFtsQuery } from './hub-fts.ts';

export interface Db { all<T = unknown>(sql: string, params?: unknown[]): T[]; get<T = unknown>(sql: string, params?: unknown[]): T | null }
export interface Hit { n: number; id: string; title: string; score: number; snippet: string; source_file: string }
export interface Group { source: string; ranking: string; results: Hit[] }

const SELF = 'self';
const sourceOf = (origin: string | null | undefined): string => (origin && origin.startsWith('hub:') ? origin : SELF);
const FTS_ORIGINAL_C1 = 'COALESCE((SELECT o.content FROM oracle_document_content o WHERE o.id = c0), c1)';
const FTS_CONTENT_BY_ID = `SELECT ${FTS_ORIGINAL_C1} AS content, c2 AS concepts FROM oracle_fts_content WHERE c0 = ?`;
const FTS_MATCH_CONTENT = 'COALESCE((SELECT o.content FROM oracle_document_content o WHERE o.id = f.id), f.content)';

const titleOf = (content: string, file: string) => (content.split('\n').find((l) => l.trim())?.replace(/^#+\s*/, '').trim() || file).slice(0, 90);
const snippetOf = (content: string) => content.replace(/\s+/g, ' ').trim().slice(0, 160);

/** `parseScope` of core for the one scope the door uses: the query is always `shared:<q>`; returns the trimmed query. */
export function sharedQuery(q: string): string {
  const m = `shared:${q}`.trim().match(/^(self|shared):\s*(.*)$/i)!;
  return m[2].trim();
}

/** Search the shared rows: one group per `hub:<name>`, ranked by bm25 on its own. No self group, ever. */
export function sharedGroups(db: Db, rawQuery: string, limit = 10): { query: string; groups: Group[] } {
  const query = sharedQuery(rawQuery);
  if (!query) throw new Error('empty query');
  const fts = buildFtsQuery(query);
  if (!fts) return { query, groups: [] };
  const rows = db.all<{ id: string; origin: string; source_file: string; content: string; rank: number }>(`
    SELECT d.id, d.origin, d.source_file, ${FTS_MATCH_CONTENT} AS content, bm25(oracle_fts) AS rank
      FROM oracle_fts f JOIN oracle_documents d ON d.id = f.id
     WHERE oracle_fts MATCH ? AND d.origin LIKE 'hub:%' AND d.superseded_by IS NULL
     ORDER BY rank LIMIT ?`, [fts, limit * 20]);
  const groups = new Map<string, Hit[]>();
  for (const row of rows) {
    const hits = groups.get(row.origin) ?? [];
    if (hits.length >= limit) continue;
    hits.push({ n: hits.length + 1, id: row.id, title: titleOf(row.content, row.source_file), score: Number((-row.rank).toFixed(4)), snippet: snippetOf(row.content), source_file: row.source_file });
    groups.set(row.origin, hits);
  }
  return { query, groups: [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([source, results]) => ({ source, ranking: 'fts (bm25)', results })) };
}

/** One document by id, as this arra holds it (a private row has source `self`: the route refuses those). */
export function readDocument(db: Db, id: string) {
  const doc = db.get<{ id: string; type: string; source_file: string; origin: string | null; created_by: string | null; concepts: string; superseded_by: string | null }>(
    'SELECT id, type, source_file, origin, created_by, concepts, superseded_by FROM oracle_documents WHERE id = ?', [id]);
  if (!doc) return null;
  const content = db.get<{ content: string }>(FTS_CONTENT_BY_ID, [id])?.content ?? '';
  return { id: doc.id, source: sourceOf(doc.origin), type: doc.type, title: titleOf(content, doc.source_file), source_file: doc.source_file,
    created_by: doc.created_by, superseded_by: doc.superseded_by, content };
}
