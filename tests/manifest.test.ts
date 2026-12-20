// What arra's loader (src/plugins/unified-loader.ts) needs from this plugin, and what the two plugins that share the
// /api/federation prefix agree on. Every handler plugin.json names is an export of index.ts, the paths and methods are the
// door's, there is no `default` to fall back to, the host asks for read-only db and events, and only the upload has a timeout.
import { describe, expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as plugin from '../index.ts';
import { manifest, root } from './helpers.ts';

const NINE = [['GET', '/api/federation/hub', 'hubInfo'], ['POST', '/api/federation/join', 'join'], ['POST', '/api/federation/share', 'share'], ['GET', '/api/federation/vault', 'vault'],
  ['GET', '/api/federation/search', 'search'], ['GET', '/api/federation/doc/:id', 'doc'], ['GET', '/api/federation/snapshots', 'snapshots'],
  ['GET', '/api/federation/snapshots/:file', 'snapshotGet'], ['PUT', '/api/federation/snapshots/:file', 'snapshotPut']];
/** The four paths of the other plugin on the prefix (arra-federation, PHASE-B.md section 1). */
const FEDERATION = ['/api/federation/status', '/api/federation/capabilities', '/api/federation/mesh/nodes', '/api/federation/mesh/nodes/register'];

describe('plugin.json against index.ts', () => {
  test('the nine routes: path, method and handler, nothing else', () => {
    expect(manifest.apiRoutes.flatMap((r: any) => r.methods.map((m: string) => [m, r.path, r.handler]))).toEqual(NINE);
    for (const r of manifest.apiRoutes) expect(r.methods.length).toBe(1);        // one method per entry: one handler, one timeout
  });
  test('every handler is an exported function, index.ts exports only those, and has no default', () => {
    const handlers = NINE.map(([, , h]) => h).sort();
    expect(Object.keys(plugin).sort()).toEqual(handlers);
    for (const h of handlers) expect(typeof (plugin as any)[h]).toBe('function');
    expect('default' in plugin).toBe(false);
  });
  test('only the upload has a timeout, 120000 ms (the others keep the loader\'s 5 s)', () => {
    expect(manifest.apiRoutes.filter((r: any) => 'timeoutMs' in r).map((r: any) => [r.methods[0], r.path, r.timeoutMs])).toEqual([['PUT', '/api/federation/snapshots/:file', 120000]]);
  });
  test('it is the door and the Hub page and nothing else: no MCP tool, CLI command, proxy or server (the page is tests/page.test.ts)', () => {
    expect(manifest).toMatchObject({ name: 'hub', tier: 'standard', entry: './index.ts', sdk: '^0.2.3' });
    for (const k of ['mcpTools', 'ui', 'cliSubcommands', 'proxy', 'server', 'lifecycle', 'depends']) expect(manifest[k]).toBeUndefined();
  });
  test('the host block asks for db and events and for no write: the door reads core\'s tables, never writes them', () => {
    expect(manifest.host).toEqual({ needs: ['db', 'events'] });
  });
});

describe('the prefix is shared with arra-federation', () => {
  const secondSegment = (p: string) => p.split('/')[3];
  test('the two path sets are disjoint, and no path has a wildcard or a :param at the second segment', () => {
    const mine = manifest.apiRoutes.map((r: any) => r.path);
    for (const p of mine) { expect(FEDERATION).not.toContain(p); expect(secondSegment(p)).toMatch(/^[a-z]+$/); expect(p).not.toContain('*'); }
    expect([...new Set(mine.map(secondSegment))].sort()).toEqual(['doc', 'hub', 'join', 'search', 'share', 'snapshots', 'vault']);
    expect(new Set(FEDERATION.map(secondSegment))).toEqual(new Set(['status', 'capabilities', 'mesh']));
  });
  const sibling = join(root, '..', 'arra-federation', 'plugin.json');
  test.skipIf(!existsSync(sibling))('the other plugin\'s plugin.json, when checked out beside this one, holds exactly the four paths and none of ours', () => {
    const theirs = JSON.parse(readFileSync(sibling, 'utf8')).apiRoutes.map((r: any) => r.path).sort();
    expect(theirs).toEqual([...FEDERATION].sort());
    for (const r of manifest.apiRoutes) expect(theirs).not.toContain(r.path);
  });
});

describe('the files', () => {
  const files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => /\.(ts|json|md|mjs)$/.test(f) && !f.startsWith('node_modules') && !f.startsWith('.git/') && !f.startsWith('tests/golden/'));
  test('at 250 lines or fewer, holding no address, tailnet name or secret', () => {
    for (const f of files) {
      const text = readFileSync(join(root, f), 'utf8');
      expect([f, text.split('\n').length <= 250]).toEqual([f, true]);
      if (f.startsWith('tests/') || f.startsWith('scripts/') || f === 'PHASE-B.md') continue;
      expect([f, /\b100\.\d+\.\d+\.\d+\b|\b192\.168\.|ts\.net|netbird|wireguard|PrivateKey/i.test(text)]).toEqual([f, false]);
    }
  });
  test('the shipped files import nothing from arra: no @/ alias, no path into a core checkout', () => {
    for (const f of files.filter((x) => /^(index|hub-.*)\.ts$/.test(x))) {
      const imports = [...readFileSync(join(root, f), 'utf8').matchAll(/from '([^']+)'/g)].map((m) => m[1]);
      for (const i of imports) expect([f, i, i.startsWith('./') || i.startsWith('node:') || i === 'crypto']).toEqual([f, i, true]);
    }
  });
  test('no handler or helper carries a token check of arra\'s own (ARRA_API_TOKEN, ARRA_API_KEY): arra runs it before a plugin route since #3152', () => {
    for (const f of files.filter((x) => /^(index|hub-.*)\.ts$/.test(x))) expect([f, /ARRA_API_(TOKEN|KEY)/.test(readFileSync(join(root, f), 'utf8'))]).toEqual([f, false]);
  });
});
