// The shared search builds its FTS5 query itself (hub-fts.ts), so a Thai query must come out as core's does.
import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { buildFtsQuery, ftsQueryTerms, segmentThaiText } from '../hub-fts.ts';
import { CORE, hasCore } from './helpers.ts';

const QUERIES = ['wedging', 'Wedging clay', 'ram-head wedging', 'BARB-PAIR-6ACA3E', 'pane_pid path/to/file', 'a.b,c:d (e)', '"quoted" phrase', '<b>tag</b> text',
  'ภาษาไทย', 'การทำเซรามิก ที่บ้าน', 'หม้อ clay ไทย123', 'ก็ได้ ๆ', 'น้ำ', 'ตัวอย่างเอกสาร', '   ', '!!!', '', 'one two three four five six seven eight nine ten',
  'ｆｕｌｌｗｉｄｔｈ', 'ﬁne ﬂow', 'x'.repeat(200), 'a "b" c\'d', 'NEAR(a b)', 'a AND b OR c NOT d', '*', 'col:term'];

describe('buildFtsQuery', () => {
  test('English words are quoted and ORed; a fragmented token also gets its phrase first', () => {
    expect(buildFtsQuery('Wedging clay')).toBe('"Wedging" OR "clay"');
    expect(buildFtsQuery('BARB-PAIR-6ACA3E')).toBe('"BARB PAIR 6ACA3E" OR "BARB" OR "PAIR" OR "6ACA3E"');
  });
  test('Thai is word-segmented as the index was written', () => {
    expect(segmentThaiText('ภาษาไทย')).toBe('ภาษา ไทย');
    expect(buildFtsQuery('ภาษาไทย')).toBe('"ภาษา ไทย"');
  });
  test('nothing searchable gives an empty string, and at most 8 fragments are kept', () => {
    expect([buildFtsQuery(''), buildFtsQuery(' !!! ')]).toEqual(['', '']);
    expect(buildFtsQuery('a b c d e f g h i j').split(' OR ').length).toBe(8);
  });
});

describe.skipIf(!hasCore)('the same strings as core\'s src/search', () => {
  test('buildFtsQuery equals buildFtsMatchQuery(q, { augment: false, tokenLimit: 8 }) and the server\'s buildFtsQuery', async () => {
    const [{ buildFtsMatchQuery }, text] = await Promise.all([import(join(CORE, 'src/search/fts-query.ts')), import(join(CORE, 'src/search/fts-text.ts'))]);
    for (const q of QUERIES) {
      expect([q, buildFtsQuery(q)]).toEqual([q, buildFtsMatchQuery(q, { augment: false, tokenLimit: 8 })]);
      for (const chunk of q.split(/\s+/)) {
        expect([chunk, ftsQueryTerms(chunk)]).toEqual([chunk, text.ftsQueryTerms(chunk)]);
        expect([chunk, segmentThaiText(chunk)]).toEqual([chunk, text.segmentThaiText(chunk)]);
      }
    }
  });
});
