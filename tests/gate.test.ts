// The gate, handler by handler (the real app is tests/wire.test.ts): the address before anything, then the host, then the token.
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { redeemInvite } from '../hub-auth.ts';
import { doorLog, resetDoorLog } from '../hub-knock.ts';
import { readHubState, writeHubState } from '../hub-state.ts';
import { hashInviteCode } from '../hub-tokens.ts';
import { call, makeHost, post } from './helpers.ts';
import { makeDataDir } from './data-dir.ts';

const ROUTES: Array<[string, string, RequestInit?]> = [['GET', '/api/federation/hub'], ['POST', '/api/federation/join', post({ code: 'X' })], ['POST', '/api/federation/share', post({ text: 'a' })],
  ['GET', '/api/federation/vault'], ['GET', '/api/federation/search?q=a'], ['GET', '/api/federation/doc/x'], ['GET', '/api/federation/snapshots'],
  ['GET', '/api/federation/snapshots/lancedb-m-abcdef0.tar.zst'], ['PUT', '/api/federation/snapshots/lancedb-m-abcdef0.tar.zst', { body: 'x' }]];
let dir: ReturnType<typeof makeDataDir>;
let token = '';
beforeEach(() => {
  dir = makeDataDir(); process.env.ORACLE_DATA_DIR = dir.data; resetDoorLog();
  const s = readHubState();
  s.invites.push({ codeHash: hashInviteCode('GATE-GATE-GATE'), label: 'node-g', grant: '1h', createdAt: 'x', codeExpiresAt: '2099-01-01T00:00:00.000Z', usedAt: null, usedBy: null });
  writeHubState(s);
  token = redeemInvite({ code: 'GATE-GATE-GATE' }, '10.0.0.1').token;
});
afterEach(() => { delete process.env.ORACLE_DATA_DIR; dir.cleanup(); });
const stateBytes = () => readFileSync(join(dir.data, 'hub-state.json'), 'utf8');
const auth = (init: RequestInit = {}) => ({ ...init, headers: { ...(init.headers as object), authorization: `Bearer ${token}` } });

describe('a public address', () => {
  test.each(['8.8.8.8', '172.32.0.1', '100.128.0.1', '2001:db8::1', '::ffff:8.8.8.8', 'garbage'])('%s: 403 on all nine, even with a valid token and a good body', async (ip) => {
    const before = stateBytes();
    for (const [method, path, init] of ROUTES) {
      const res = await call(method, path, { ...auth(init), ip });
      expect([method, path, res.status]).toEqual([method, path, 403]);
      expect(await res.json()).toEqual({ success: false, error: 'hub door is open to tailnet and LAN addresses only', ok: false });
    }
    expect(stateBytes()).toBe(before);                      // the token was never looked at: no call counted, no file written
    expect(doorLog().outside.count).toBe(9);
  });

  test('the address is checked before the host: no SDK, no db, no events still gets 403, and tells nothing about the SDK', async () => {
    for (const host of [undefined, {}, { sdk: { version: '0.1.0' } }]) {
      const res = await call('GET', '/api/federation/vault', { ip: '8.8.8.8', host });
      expect([res.status, (await res.json()).error]).toEqual([403, 'hub door is open to tailnet and LAN addresses only']);
    }
  });

  test('every refusal is announced as hub:knock, so core\'s topology keeps counting', async () => {
    const { host, emitted } = makeHost();
    await call('GET', '/api/federation/hub', { ip: '8.8.8.8', host });
    expect(emitted.map((e) => e.topic)).toEqual(['hub:knock']);
    expect(emitted[0].payload).toMatchObject({ kind: 'outside', nodeId: null });
  });
});

describe('a private address', () => {
  test('a valid token passes; with no address stamped at all the request is local, as in core', async () => {
    expect((await call('GET', '/api/federation/vault', { ...auth(), ip: '100.64.0.7' })).status).toBe(200);
    expect((await call('GET', '/api/federation/vault', auth())).status).toBe(200);
  });

  test('the host is checked before the token: a host that cannot run the door is 503, and no call is counted', async () => {
    const before = stateBytes();
    for (const host of [{}, { sdk: { version: '0.1.9' } }, { sdk: { version: '0.2.2' } }, { sdk: { version: '0.2.3' } }, { sdk: { version: '0.2.3' }, db: { all() {}, get() {} } }, { sdk: { version: 'x' }, db: { all() {}, get() {} }, events: { emit() {} } }]) {
      const res = await call('GET', '/api/federation/vault', { ...auth(), ip: '100.64.0.7', host });
      expect([JSON.stringify(host), res.status]).toEqual([JSON.stringify(host), 503]);
    }
    expect(stateBytes()).toBe(before);
  });

  test('a revoked node is 403 and counted as refused, a stranger is 401 and counted', async () => {
    const { host, emitted } = makeHost();
    await call('GET', '/api/federation/vault', { ip: '100.64.0.7', host });
    const s = readHubState(); s.nodes[0].status = 'revoked'; writeHubState(s);
    const res = await call('GET', '/api/federation/vault', { ...auth(), ip: '100.64.0.7', host });
    expect(res.status).toBe(403);
    expect(doorLog().strangers.count).toBe(1);
    expect(Object.keys(doorLog().refused)).toEqual([s.nodes[0].id]);
    expect(emitted.map((e) => (e.payload as { kind: string }).kind)).toEqual(['stranger', 'refused']);
  });

  test('a throw inside a handler is core\'s 500 envelope, not a half answer', async () => {
    writeFileSync(join(dir.data, 'arra.json'), '{ broken');                 // no hub config: hubVault() throws inside the vault route
    const res = await call('GET', '/api/federation/vault', { ...auth(), ip: '100.64.0.7' });
    const body = await res.json();
    expect([res.status, body.success, body.error, body.code]).toEqual([500, false, 'Internal Server Error', 500]);
    expect(body.details.message).toContain('hub has no vault');
  });

  test('the door state stays 0600', () => expect((statSync(join(dir.data, 'hub-state.json')).mode & 0o777).toString(8)).toBe('600'));
});
