// A door that cannot run must be a shut door. On arra's real app and real plugin loader: the plugin not installed, switched
// off, its plugin.json broken, its code broken, its host needs wrong, its host too old: every route answers 404, 500, 503 or
// 403, never a 200, and never an answer built from a state file. Needs arra's checkout: ARRA_CORE=<path>.
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildWorld, installCopy, type World } from './world.ts';
import { CORE, hasCore, manifest } from './helpers.ts';

const DOOR = '/api/federation';
const ROUTES: Array<[string, string, string?]> = [['GET', '/hub'], ['POST', '/join', '{"code":"X"}'], ['POST', '/share', '{"text":"a"}'], ['GET', '/vault'], ['GET', '/search?q=a'],
  ['GET', '/doc/x'], ['GET', '/snapshots'], ['GET', '/snapshots/lancedb-m-abcdef0.tar.zst'], ['PUT', '/snapshots/lancedb-m-abcdef0.tar.zst', 'x']];
const made: string[] = [];
const worlds: World[] = [];
afterAll(() => { for (const w of worlds) w.cleanup(); for (const d of made) rmSync(d, { recursive: true, force: true }); });

async function variant(overrides: Record<string, string>, install = true): Promise<World> {
  const dir = mkdtempSync(join(tmpdir(), 'arra-hub-variant-')); made.push(dir);
  if (install) installCopy(dir, 'hub', overrides);
  const w = await buildWorld('plugin', { plugins: [dir] });
  worlds.push(w);
  return w;
}
const json = { 'content-type': 'application/json' };
async function sweep(w: World, ip: string) {
  const out: Array<[string, number, string]> = [];
  for (const [method, path, body] of ROUTES) {
    const res = await w.door(method, DOOR + path, { ip, headers: body?.startsWith('{') ? json : undefined, body });
    out.push([`${method} ${path}`, res.status, await res.text()]);
  }
  return out;
}
const shut = (rows: Array<[string, number, string]>, allowed: number[]) => {
  for (const [route, status, text] of rows) {
    expect([route, allowed.includes(status)]).toEqual([route, true]);
    expect([route, /"ok":true/.test(text)]).toEqual([route, false]);          // no answer of the door
    expect([route, /arra_node_|"nodes":\d/.test(text)]).toEqual([route, false]);
  }
};
const pj = (patch: (m: any) => void) => { const m = structuredClone(manifest); patch(m); return JSON.stringify(m); };

describe.skipIf(!hasCore)('the door stays shut when the plugin cannot run', () => {
  test('not installed: every route is a 404 (core after the removal answers nothing there)', async () => {
    const w = await variant({}, false);
    shut(await sweep(w, '100.64.0.7'), [404]);
  });

  test('switched off in the plugin catalog (plugin_state): not loaded, 404', async () => {
    const { setUnifiedPluginSwitch } = await import(join(CORE, 'src/plugins/unified-loader.ts'));
    setUnifiedPluginSwitch((name: string) => name !== 'hub');
    try { shut(await sweep(await variant({}), '100.64.0.7'), [404]); } finally { setUnifiedPluginSwitch(null); }
  });

  test('plugin.json that is not JSON: the plugin is skipped, 404', async () => {
    shut(await sweep(await variant({ 'plugin.json': '{ not json' }), '100.64.0.7'), [404]);
  });

  test('a handler that does not exist in index.ts: the loader falls back to nothing; 500, never a 200', async () => {
    shut(await sweep(await variant({ 'index.ts': 'export const other = () => ({ ok: true });' }), '100.64.0.7'), [500]);
  });

  test('index.ts that does not compile: 500 on every route, and the same from a public address', async () => {
    const w = await variant({ 'index.ts': 'export const hubInfo = (' });
    shut(await sweep(w, '100.64.0.7'), [500]);
    shut(await sweep(w, '8.8.8.8'), [500]);
  });

  test('a host.needs name arra does not have: the plugin is degraded and mounts nothing: 404', async () => {
    const w = await variant({ 'plugin.json': pj((m) => { m.host.needs = ['db', 'events', 'teleport']; }) });
    expect(w.runtime.pluginStatuses().find((p: any) => p.name === 'hub')).toMatchObject({ status: 'degraded' });
    shut(await sweep(w, '100.64.0.7'), [404]);
  });

  test('an sdk range arra does not satisfy: degraded, 404', async () => {
    const w = await variant({ 'plugin.json': pj((m) => { m.sdk = '^9.0.0'; }) });
    expect(w.runtime.pluginStatuses().find((p: any) => p.name === 'hub')).toMatchObject({ status: 'degraded' });
    shut(await sweep(w, '100.64.0.7'), [404]);
  });

  test('host.needs without db and events (a host that does not pass them): a private caller gets 503, a public one 403', async () => {
    const w = await variant({ 'plugin.json': pj((m) => { m.host = { needs: [] }; }) });
    const priv = await sweep(w, '100.64.0.7');
    shut(priv, [503]);
    expect(priv[0][2]).toContain('hub door needs arra plugin SDK 0.2.0 or newer');
    shut(await sweep(w, '8.8.8.8'), [403]);
  });

  test('the loaded plugin from a public address: 403 on all nine routes, before the body, the token or the host is looked at', async () => {
    const w = await variant({});
    const rows = await sweep(w, '8.8.8.8');
    expect(rows.map(([, status]) => status)).toEqual(Array(9).fill(403));
    for (const [, , text] of rows) expect(JSON.parse(text)).toEqual({ success: false, error: 'hub door is open to tailnet and LAN addresses only', ok: false });
  });
});
