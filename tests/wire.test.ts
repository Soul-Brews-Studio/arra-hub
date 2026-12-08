// On the real app (src/server.ts createApp, every middleware in place): the plugin, loaded by arra's real plugin loader into
// a core whose own door is gone, plays the story of tests/scenario.ts, and every answer is the one core's own door gave
// (tests/golden/door.json, recorded from it by scripts/record-golden.test.ts). Needs arra's checkout: ARRA_CORE=<path>.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { play, type Row } from './scenario.ts';
import { buildWorld, type World } from './world.ts';
import { hasCore, root } from './helpers.ts';

const golden = JSON.parse(readFileSync(join(root, 'tests', 'golden', 'door.json'), 'utf8')) as { recordedFrom: string; rows: Row[] };
let w: World;
let rows: Row[] = [];
beforeAll(async () => { if (!hasCore) return; w = await buildWorld('plugin'); rows = await play(w); }, 60_000);
afterAll(() => w?.cleanup());

/** Answers that differ from core on purpose, with the reason. `sameAs` = the answer of an earlier row of the story. Everything else must be equal. */
const DELIBERATE: Record<string, { status: number; sameAs?: string; why: string }> = {
  'public: join bad body': { status: 403, why: 'core validates the body before it checks the address (422); the plugin checks the address first, so a public caller learns nothing about the body schema' },
  'snapshot put text/plain': { status: 415, why: 'a plugin route cannot say parse: none; arra reads a text body as text and the bytes are gone, so the plugin refuses it instead of storing damage' },
  'snapshot get after put text/plain': { status: 200, sameAs: 'snapshot get after put application/octet-stream', why: 'the refused upload wrote nothing' },
  'snapshot put application/json': { status: 400, why: 'arra parses a JSON body before the plugin runs; binary bytes are not JSON' },
  'snapshot get after put application/json': { status: 200, sameAs: 'snapshot get after put application/octet-stream', why: 'the refused upload wrote nothing' },
};
/** The loader, not the plugin, answers 405 (it also lists HEAD for a GET and adds a charset). */
const method405 = (text: string) => text.replace(/"HEAD",?/g, '').replace(/,\]/g, ']');
/** Headers arra adds to a core route and does not add to a plugin route (src/plugins/route-guard.ts: security and cache headers only). */
const HOST_GAP = ['etag', 'x-api-version'];
const envelope = (text: string) => { try { const v = JSON.parse(text); return { success: v.success, error: v.error, code: v.code }; } catch { return text; } };
const byName = (name: string) => rows.find((r) => r.name === name)!;

describe.skipIf(!hasCore)('the plugin answers the story as core\'s door did', () => {
  test('the golden file is of the story in scenario.ts, in order', () => {
    expect(rows.map((r) => [r.name, r.method, r.path])).toEqual(golden.rows.map((r) => [r.name, r.method, r.path]));
  });

  for (const [i, g] of golden.rows.entries()) {
    test(`${g.name}: ${g.method} ${g.path}`, () => {
      const r = rows[i];
      const deliberate = DELIBERATE[g.name];
      if (deliberate) {
        expect(r.status).toBe(deliberate.status);
        if (deliberate.sameAs) expect(r.text).toBe(byName(deliberate.sameAs).text);
        return;
      }
      expect(r.status).toBe(g.status);
      if (g.status === 422) { expect(envelope(r.text)).toEqual(envelope(g.text)); expect(r.headers['content-type']).toBe(g.headers['content-type']); return; }   // the long TypeBox message is not reproduced
      if (g.status === 405) { expect(method405(r.text)).toBe(method405(g.text)); return; }
      if (g.status === 500) { expect(r.text).toBe(g.text); expect(r.headers['content-type']).toBe(g.headers['content-type']); return; }   // core's error path adds no cache or referrer headers; the plugin route adds both
      expect(r.text).toBe(g.text);
      const [core, mine] = [{ ...g.headers }, { ...r.headers }];
      for (const h of HOST_GAP) { delete core[h]; delete mine[h]; }
      expect(mine).toEqual(core);
    });
  }

  test('the headers arra does not add to a plugin route are exactly etag and x-api-version', () => {
    const missing = new Set<string>();
    for (const [i, g] of golden.rows.entries()) {
      if (DELIBERATE[g.name] || [0, 405, 422, 500].includes(g.status)) continue;
      for (const h of Object.keys(g.headers)) if (!(h in rows[i].headers)) missing.add(h);
    }
    expect([...missing].sort()).toEqual(HOST_GAP);
  });
});
