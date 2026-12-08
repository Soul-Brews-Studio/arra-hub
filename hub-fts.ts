// The FTS5 MATCH string the door's shared search builds. A copy of core's src/search/fts-text.ts (ftsQueryTerms,
// segmentThaiText) and src/search/fts-query.ts (buildFtsMatchQuery), fixed to what the door calls: no acronym expansion
// (core passes augment: false) and a 8-fragment cap (FTS_TOKEN_LIMIT in src/server/handlers.ts). Thai runs are word
// segmented the way the index was written, so a Thai query finds Thai notes. tests/fts.test.ts compares with core.
const thaiWords = new Intl.Segmenter('th', { granularity: 'word' });
const thaiRun = /\p{Script=Thai}+/gu;
const wordCharacter = /[\p{L}\p{N}\p{M}]/u;
const TOKEN_LIMIT = 8;

/** Only Thai runs change; preserve punctuation, whitespace and combining marks. */
export function segmentThaiText(text: string): string {
  return text.replace(thaiRun, (run, offset: number) => {
    const words = Array.from(thaiWords.segment(run), ({ segment }) => segment).join(' ');
    const before = offset > 0 && wordCharacter.test(text[offset - 1]) ? ' ' : '';
    const end = offset + run.length;
    const after = end < text.length && wordCharacter.test(text[end]) ? ' ' : '';
    return before + words + after;
  });
}

/** Quoted Thai runs are phrases, including fragments produced by unicode61 at marks. */
export function ftsQueryTerms(query: string): string[] {
  const clean = query.replace(/<[^>]*>/g, ' ')
    // NFKC decomposes Thai SARA AM; the index keeps its original spelling.
    .replace(/[^\p{Script=Thai}]+/gu, (run) => run.normalize('NFKC'));
  const terms = clean.match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
  return terms.flatMap((term) => term.match(/\p{Script=Thai}+|[^\p{Script=Thai}]+/gu) ?? [])
    .filter((term) => /[\p{L}\p{N}]/u.test(term))
    .map((term) => `"${segmentThaiText(term)}"`);
}

const quote = (t: string) => `"${t.replace(/"/g, '""')}"`;

export function buildFtsQuery(query: string): string {
  const source = query.replace(/<[^>]*>/g, ' ');
  const tokens: string[] = [];
  const phrases: string[] = [];
  for (const chunk of source.split(/\s+/)) {
    const frags = ftsQueryTerms(chunk);
    if (frags.length === 0) continue;
    tokens.push(...frags);
    if (frags.length >= 2) phrases.push(quote(frags.map((f) => f.slice(1, -1)).join(' ')));
  }
  const capped = tokens.slice(0, TOKEN_LIMIT);
  if (capped.length === 0) return '';
  const orClause = [...new Set(capped)].join(' OR ');
  const phraseClause = [...new Set(phrases)].join(' OR ');
  return phraseClause ? `${phraseClause} OR ${orClause}` : orClause;
}
