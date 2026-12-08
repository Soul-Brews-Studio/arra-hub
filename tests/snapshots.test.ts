// The three snapshot routes called directly: names, the listing, the raw bytes in and out, the body limit, other content types.
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { redeemInvite } from '../hub-auth.ts';
import { maxBodyBytes, SNAPSHOT_FILE } from '../hub-snapshots.ts';
import { readHubState, writeHubState } from '../hub-state.ts';
import { hashInviteCode } from '../hub-tokens.ts';
import { call } from './helpers.ts';
import { makeDataDir } from './data-dir.ts';
import { BLOB } from './scenario.ts';

let dir: ReturnType<typeof makeDataDir>;
let token = '';
const NAME = 'lancedb-test-model-abcdef0123.tar.zst';
const URLS = '/api/federation/snapshots';
beforeEach(() => {
  dir = makeDataDir(); process.env.ORACLE_DATA_DIR = dir.data; delete process.env.ARRA_MAX_BODY_KB;
  const s = readHubState();
  s.invites.push({ codeHash: hashInviteCode('SNAP-SNAP-SNAP'), label: 'node-p', grant: '1h', createdAt: 'x', codeExpiresAt: '2099-01-01T00:00:00.000Z', usedAt: null, usedBy: null });
  writeHubState(s);
  token = redeemInvite({ code: 'SNAP-SNAP-SNAP' }, null).token;
});
afterEach(() => { delete process.env.ORACLE_DATA_DIR; delete process.env.ARRA_MAX_BODY_KB; dir.cleanup(); });
const as = (init: RequestInit = {}) => ({ ...init, headers: { ...(init.headers as object), authorization: `Bearer ${token}` } });
const stored = () => join(dir.data, 'snapshots');

describe('names', () => {
  test('lancedb-<model>-<sha>.tar.zst: lower case, digits, dots and dashes in the model, 7 to 40 hex in the sha', () => {
    for (const ok of ['lancedb-m-abcdef0.tar.zst', 'lancedb-nomic-embed-v1.5-0123456789abcdef0123456789abcdef01234567.tar.zst']) expect([ok, SNAPSHOT_FILE.test(ok)]).toEqual([ok, true]);
    for (const bad of ['lancedb-M-abcdef0.tar.zst', 'lancedb-m-abcdef.tar.zst', 'lancedb-m-ABCDEF0.tar.zst', 'lancedb-m-abcdef0.tar', '../lancedb-m-abcdef0.tar.zst', 'lancedb-m/x-abcdef0.tar.zst',
      'lancedb--abcdef0.tar.zst', 'lancedb-m-abcdef0.tar.zst/', 'x/lancedb-m-abcdef0.tar.zst', 'lancedb-m-abcdef0.tar.zst\n', '', 'lancedb-m-g123456.tar.zst']) {
      expect([bad, SNAPSHOT_FILE.test(bad)]).toEqual([bad, false]);
    }
  });
  test('a name that breaks the rule cannot reach the disk on PUT or the disk on GET', async () => {
    for (const bad of ['evil.tar.zst', '..%2F..%2Fx', '%2e%2e%2Fx', 'lancedb-m-abcdef0.tar.zst%00x']) {
      expect([bad, (await call('PUT', `${URLS}/${bad}`, as({ body: 'x', ip: '100.64.0.1' } as never))).status]).toEqual([bad, 400]);
      expect([bad, (await call('GET', `${URLS}/${bad}`, { ...as(), ip: '100.64.0.1' })).status]).toEqual([bad, 404]);
    }
    expect(existsSync(stored())).toBe(false);
  });
});

describe('a name that got past the URL (a decoded ../ in the param)', () => {
  const host = { sdk: { version: '0.2.0' }, db: { all: () => [], get: () => null }, events: { emit: async () => 0 } };
  test('GET never serves a file outside the snapshot folder, even one that exists; PUT never writes one', async () => {
    const { snapshotGet, snapshotPut } = await import('../hub-snapshots.ts');
    const request = (method: string) => new Request('http://local/x', { method, body: method === 'PUT' ? 'x' : undefined, headers: { authorization: `Bearer ${token}` } });
    for (const file of ['../hub-state.json', '../arra.json', '..', '/etc/hosts', 'lancedb-m-abcdef0.tar.zst/../../hub-state.json']) {
      const get = await snapshotGet({ request: request('GET'), params: { file }, host });
      expect([file, get.status]).toEqual([file, 404]);
      const put = await snapshotPut({ request: request('PUT'), params: { file }, host });
      expect([file, put.status]).toEqual([file, 400]);
    }
    expect(readFileSync(join(dir.data, 'arra.json'), 'utf8')).toContain('hub-box');
  });
});

describe('listing, download, upload', () => {
  test('the listing shows snapshot files only, sorted', async () => {
    mkdirSync(stored(), { recursive: true });
    for (const f of ['lancedb-b-abcdef0.tar.zst', 'lancedb-a-abcdef0.tar.zst', 'notes.txt', '.stage-1', 'lancedb-a-abcdef0.tar.zst.tmp']) writeFileSync(join(stored(), f), 'x');
    expect((await (await call('GET', URLS, as())).json()).snapshots).toEqual(['lancedb-a-abcdef0.tar.zst', 'lancedb-b-abcdef0.tar.zst']);
  });
  test('an upload keeps the bytes as they came, and a download returns them with application/zstd', async () => {
    const blob = BLOB(20_000);
    const put = await call('PUT', `${URLS}/${NAME}`, as({ body: blob }));
    expect(await put.json()).toMatchObject({ success: true, ok: true, file: NAME, bytes: 20_000, from: readHubState().nodes[0].id });
    expect(new Uint8Array(readFileSync(join(stored(), NAME)))).toEqual(blob);
    const get = await call('GET', `${URLS}/${NAME}`, as());
    expect([get.status, get.headers.get('content-type')]).toEqual([200, 'application/zstd']);
    expect(new Uint8Array(await get.arrayBuffer())).toEqual(blob);
  });
  test('an upload replaces a snapshot of the same name and leaves no temp file', async () => {
    await call('PUT', `${URLS}/${NAME}`, as({ body: 'first' }));
    await call('PUT', `${URLS}/${NAME}`, as({ body: 'second' }));
    expect(readFileSync(join(stored(), NAME), 'utf8')).toBe('second');
    expect(readdirSync(stored())).toEqual([NAME]);
  });
});

describe('the body limit', () => {
  test('ARRA_MAX_BODY_KB is read as core reads it: a positive integer, else 1024', () => {
    const k = (v?: string) => maxBodyBytes({ ARRA_MAX_BODY_KB: v }) / 1024;
    expect([k(), k(''), k('64'), k(' 64 '), k('0'), k('-5'), k('1.5'), k('abc'), k('99999999999999999999')]).toEqual([1024, 1024, 64, 64, 1024, 1024, 1024, 1024, 1024]);
  });
  test('the plugin refuses a body over the limit by itself (arra does it first; this holds when it did not), and writes nothing', async () => {
    process.env.ARRA_MAX_BODY_KB = '4';
    const res = await call('PUT', `${URLS}/${NAME}`, as({ body: BLOB(5 * 1024) }));
    expect([res.status, await res.json()]).toEqual([413, { error: 'Payload Too Large', message: 'Request body exceeds 4KB limit.', statusCode: 413, limitKb: 4 }]);
    expect(existsSync(join(stored(), NAME))).toBe(false);
    expect((await call('PUT', `${URLS}/${NAME}`, as({ body: BLOB(4 * 1024) }))).status).toBe(200);     // exactly the limit passes, as in core
  });
});

describe('content types arra reads before the plugin runs', () => {
  test('text, JSON and form bodies are gone by then: refused with 415, nothing written', async () => {
    for (const [type, body] of [['text/plain', 'abc'], ['application/json', '{"a":1}'], ['application/x-www-form-urlencoded', 'a=b']]) {
      const res = await call('PUT', `${URLS}/${NAME}`, as({ headers: { 'content-type': type }, body, ip: '100.64.0.1' } as never));
      expect([type, res.status]).toEqual([type, 415]);
    }
    expect(existsSync(join(stored(), NAME))).toBe(false);
    const consumed = new Request(`http://local${URLS}/${NAME}`, { method: 'PUT', body: 'abc', headers: { authorization: `Bearer ${token}`, 'content-type': 'text/plain' } });
    await consumed.text();
    const { snapshotPut } = await import('../hub-snapshots.ts');
    const res = await snapshotPut({ request: consumed, params: { file: NAME }, body: 'abc', host: { sdk: { version: '0.2.0' }, db: { all: () => [], get: () => null }, events: { emit: async () => 0 } } });
    expect(res.status).toBe(415);
    expect(existsSync(join(stored(), NAME))).toBe(false);
  });
});
