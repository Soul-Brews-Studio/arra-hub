// Over a real socket (Bun.serve on a free port, loopback only), through the same two steps src/server.ts puts in front of the
// app: the peer address stamp (stampPeerIp) and the fetch chain. Proves what in-process tests cannot: the plugin sees the
// address arra stamped from the socket, a client's own header is overwritten, and a slow upload gets the plugin's timeoutMs.
// Needs arra's checkout: ARRA_CORE=<path>.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildWorld, type World } from './world.ts';
import { BLOB } from './scenario.ts';
import { CORE, hasCore, manifest } from './helpers.ts';

let w: World;
let server: ReturnType<typeof Bun.serve>;
let base = '';
let token = '';
const NAME = 'lancedb-slow-abcdef0.tar.zst';

async function serve(world: World) {
  const [{ stampPeerIp }, { wrapFetchChain }] = await Promise.all([import(join(CORE, 'src/arra/net.ts')), import(join(CORE, 'src/middleware/chain.ts'))]);
  const chain = wrapFetchChain((request: Request) => world.app.fetch(request));
  return Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: (raw, srv) => chain(stampPeerIp(raw, srv.requestIP(raw)?.address)) });
}

beforeAll(async () => {
  if (!hasCore) return;
  w = await buildWorld('plugin');
  server = await serve(w);
  base = `http://127.0.0.1:${server.port}/api/v1/federation`;
  const code = ((await (await w.owner('POST', '/api/arra/hub/invite', { headers: { 'content-type': 'application/json' }, body: '{"for":"1h","label":"node-s"}' })).json()) as any).invite.code;
  token = ((await (await fetch(`${base}/join`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) })).json()) as any).token;
}, 60_000);
afterAll(() => { server?.stop(true); w?.cleanup(); });
const state = () => JSON.parse(readFileSync(join(w.data, 'hub-state.json'), 'utf8'));

describe.skipIf(!hasCore)('over a real socket', () => {
  test('the plugin sees the socket address: a node that calls from loopback is recorded as 127.0.0.1', async () => {
    const res = await fetch(`${base}/vault`, { headers: { authorization: `Bearer ${token}` } });
    expect(res.status).toBe(200);
    expect(state().nodes[0].lastIp).toBe('127.0.0.1');
  });

  test('a client that sends its own x-arra-peer-ip is overwritten by the socket address (a spoofed public address is not believed, and a spoofed private one is not either)', async () => {
    for (const spoof of ['8.8.8.8', '100.64.9.9']) {
      const res = await fetch(`${base}/vault`, { headers: { authorization: `Bearer ${token}`, 'x-arra-peer-ip': spoof } });
      expect([spoof, res.status]).toEqual([spoof, 200]);
      expect(state().nodes[0].lastIp).toBe('127.0.0.1');
    }
  });

  test('the same plugin, called through arra\'s route hooks: the security headers core puts on its own answers are there', async () => {
    const res = await fetch(`${base}/hub`);
    expect([res.status, res.headers.get('x-content-type-options'), res.headers.get('x-frame-options')]).toEqual([200, 'nosniff', 'DENY']);
  });

  test('an upload over the body limit with no content-length is stopped by arra (413) and writes nothing', async () => {
    const stream = new ReadableStream({ start(c) { c.enqueue(BLOB(40 * 1024)); c.enqueue(BLOB(40 * 1024)); c.close(); } });
    const res = await fetch(`${base}/snapshots/lancedb-big-abcdef0.tar.zst`, { method: 'PUT', headers: { authorization: `Bearer ${token}` }, body: stream, duplex: 'half' } as RequestInit);
    expect(res.status).toBe(413);
    const list = (await (await fetch(`${base}/snapshots`, { headers: { authorization: `Bearer ${token}` } })).json()) as any;
    expect(list.snapshots).not.toContain('lancedb-big-abcdef0.tar.zst');
  });

  // Measured: arra's body-limit hook reads the whole body before the plugin handler starts, so network time is not part of the
  // handler's timeout; timeoutMs (120 s) is for the handler's own work (reading and writing a large snapshot). HTTP's own cap,
  // ARRA_REQUEST_TIMEOUT_MS (30 s), still covers the whole request: a snapshot that needs longer needs that raised too.
  test('a slow upload (6 s between two chunks, more than the loader\'s 5 s default) completes, and only the PUT route carries timeoutMs', async () => {
    expect(manifest.apiRoutes.find((r: any) => r.methods.includes('PUT')).timeoutMs).toBe(120000);
    expect(manifest.apiRoutes.filter((r: any) => r.timeoutMs).length).toBe(1);   // only the upload: the other routes keep the short default
    const stream = new ReadableStream({ async start(c) { c.enqueue(BLOB(1000)); await Bun.sleep(6000); c.enqueue(BLOB(1000)); c.close(); } });
    const res = await fetch(`${base}/snapshots/${NAME}`, { method: 'PUT', headers: { authorization: `Bearer ${token}` }, body: stream, duplex: 'half' } as RequestInit);
    expect([res.status, ((await res.json()) as any).bytes]).toEqual([200, 2000]);
  }, 30_000);
});
