// A shared note becomes searchable on the hub with no `arra sync`: `share` commits the note and announces `hub:vault-changed`,
// and CORE's own listener (src/arra/door-listeners.ts, started as src/server.ts starts it: the real one, not a stand-in)
// indexes it as `hub:<name>` rows. The listener waits 300 ms to batch a burst of shares, so the test waits on the clock, not on a flush.
// Also: only the plugin named `hub` is trusted, and a refused call feeds Topology's counters (`hub:knock`). Needs ARRA_CORE.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { buildWorld, type World } from './world.ts';
import { CORE, hasCore } from './helpers.ts';

let w: World;
const J = { 'content-type': 'application/json' };
const PRIV = '100.64.0.7';
let token = '';
beforeAll(async () => {
  if (!hasCore) return;
  w = await buildWorld('plugin');
  const code = ((await (await w.owner('POST', '/api/arra/hub/invite', { headers: J, body: '{"for":"1h","label":"node-i"}' })).json()) as any).invite.code;
  token = ((await (await w.door('POST', '/api/federation/join', { ip: PRIV, headers: J, body: JSON.stringify({ code }) })).json()) as any).token;
}, 60_000);
afterAll(() => w?.cleanup());

const find = async (q: string) => (await (await w.door('GET', `/api/federation/search?q=${q}`, { ip: PRIV, headers: { authorization: `Bearer ${token}` } })).json()) as any;
const hits = (r: any) => r.groups.flatMap((g: any) => g.results.map((x: any) => x.title));

describe.skipIf(!hasCore)('core indexes what the door shares', () => {
  test('share, then search: not there at once, there after the listener\'s debounce, with no sync in between', async () => {
    const shared = await w.door('POST', '/api/federation/share', { ip: PRIV, headers: { ...J, authorization: `Bearer ${token}` }, body: JSON.stringify({ title: 'Glaze firing', text: '# Glaze firing\nCone six glaze firing schedule for porcelain.' }) });
    expect(shared.status).toBe(200);
    expect(hits(await find('porcelain'))).toEqual([]);
    await Bun.sleep(700);
    expect(hits(await find('porcelain'))).toEqual(['Glaze firing']);
    const { sqlite } = await import(join(CORE, 'src/db/index.ts'));
    expect(sqlite.query("SELECT origin FROM oracle_documents WHERE source_file LIKE '%glaze-firing%'").all()).toEqual([{ origin: 'hub:soul-brews' }]);
  });

  test('a refused call is counted by core: Topology\'s door log hears hub:knock', async () => {
    const { doorLog } = await import(join(CORE, 'src/arra/door-log.ts'));
    const before = doorLog();
    await w.door('GET', '/api/federation/hub', { ip: '8.8.8.8' });
    await w.door('GET', '/api/federation/vault', { ip: PRIV });
    const after = doorLog();
    expect(after.outside.count - before.outside.count).toBe(1);
    expect(after.strangers.count - before.strangers.count).toBe(1);
  });

  test('another plugin cannot speak for the door: hub:vault-changed from a plugin named evil indexes nothing', async () => {
    const { createHostEvents } = await import(join(CORE, 'src/plugins/sdk/events.ts'));
    const { sqlite } = await import(join(CORE, 'src/db/index.ts'));
    const count = () => (sqlite.query('SELECT COUNT(*) AS n FROM oracle_documents').get() as any).n;
    const before = count();
    await createHostEvents('evil').emit('hub:vault-changed', { vault: 'hub-box' });
    await createHostEvents('evil').emit('hub:knock', { kind: 'outside' });
    await Bun.sleep(500);
    expect(count()).toBe(before);
  });
});
