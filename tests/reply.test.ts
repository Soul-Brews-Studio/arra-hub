// hub-reply.ts wraps a door answer the way arra's response-format hook wraps a core route's: key for key.
import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { denied, failed, reply, standardBody, unprocessable } from '../hub-reply.ts';
import { CORE, hasCore } from './helpers.ts';

const BODIES: Array<[unknown, number]> = [
  [{ ok: true, hub: 'h', nodes: 2 }, 200], [{ ok: false, error: 'nope' }, 401], [{ ok: false, error: 'nope' }, 403], [{ ok: false, error: 'no doc' }, 404],
  [{ ok: true, snapshots: [] }, 200], [{ ok: true }, 200], [{ ok: false, error: 'x' }, 500], [{ error: 5 }, 400], [{ message: 'm' }, 400], [{}, 400],
  [{ success: true, a: 1 }, 200], [{ success: false, error: 'e' }, 400], [[1, 2], 200], [[1], 400], ['text', 200], [5, 200], [null, 200],
];

describe('standardBody', () => {
  test('a success is { success, data, ...body }; a failure is { success: false, error, ...body }, in that key order', () => {
    expect(JSON.stringify(standardBody({ ok: true, hub: 'h' }, 200))).toBe('{"success":true,"data":{"ok":true,"hub":"h"},"ok":true,"hub":"h"}');
    expect(JSON.stringify(standardBody({ ok: false, error: 'nope' }, 401))).toBe('{"success":false,"error":"nope","ok":false}');
  });
  test('denied, failed and reply answer with application/json and the status', async () => {
    const d = denied(403, 'outside');
    expect([d.status, d.headers.get('content-type'), await d.json()]).toEqual([403, 'application/json', { success: false, error: 'outside', ok: false }]);
    const f = failed(new Error('boom'), 404);
    expect([f.status, await f.json()]).toEqual([404, { success: false, error: 'boom', ok: false }]);
    expect(failed('text').status).toBe(400);
    expect((await reply({ ok: true }, 200, { 'x-a': 'b' })).headers.get('x-a')).toBe('b');
  });
  test('unprocessable is the 422 envelope with the request\'s own correlation id', async () => {
    const r = unprocessable(new Request('http://local/x', { headers: { 'x-request-id': 'rid-1' } }), 'body must be {}');
    expect([r.status, await r.json()]).toEqual([422, { success: false, error: 'Unprocessable Entity', code: 422, details: { message: 'body must be {}', correlationId: 'rid-1' } }]);
  });
});

describe.skipIf(!hasCore)('the same wrapping as core\'s standardizeJsonResponse', () => {
  test('every body shape', async () => {
    const { standardizeJsonResponse } = await import(join(CORE, 'src/middleware/response-format.ts'));
    for (const [body, status] of BODIES) {
      const core = standardizeJsonResponse(body, status);
      expect([body, status, JSON.stringify(standardBody(body, status))]).toEqual([body, status, JSON.stringify(core ?? body)]);
    }
  });
});
