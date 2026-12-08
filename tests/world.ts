// Builds arra's real Elysia app in-process (src/server.ts createApp: the whole middleware chain, no port) around a throwaway
// hub: a data dir, a git vault, the database. `core` is core as it is today (its own door at src/routes/hub); `plugin` is core
// as it will be after the removal (the door's mount replaced by an empty one) with this plugin installed and loaded by arra's
// real plugin loader. Both answer the same requests (tests/scenario.ts). Needs core: ARRA_CORE=<checkout with node_modules>.
import { cpSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mock } from 'bun:test';
import { CORE, root } from './helpers.ts';
import { makeDataDir } from './data-dir.ts';

export type Send = (method: string, path: string, init?: { headers?: Record<string, string>; body?: BodyInit; ip?: string }) => Promise<Response>;
export interface World {
  app: any; door: Send; owner: Send; data: string; vault: string; runtime: any; tmp: string; plugins: string;
  /** Edit hub-state.json (expire a node, ...). */
  patchState: (fn: (state: any) => void) => void;
  /** Insert a private document, as `self` rows are made, to show the door never serves it. */
  addPrivate: (id: string, text: string) => void;
  cleanup: () => void;
}

const SKIP = new Set(['.git', 'node_modules', 'tests', 'scripts']);
export const ENV = { ARRA_MAX_BODY_KB: '64', ORACLE_EMBEDDER: 'none', ORACLE_FILE_WATCHER: '0', ORACLE_INDEXER_ENQUEUE: '0', ORACLE_VECTOR_DB: '', ORACLE_PORT: '47999' };
const GONE = ['ARRA_API_TOKEN', 'ARRA_API_KEY', 'ARRA_API_TOKEN_PATHS'];

/** A copy of this plugin (its shipped files only) in `dir/<name>`: what `maw plugin install` leaves behind. `overrides` damages it. */
export function installCopy(dir: string, name = 'hub', overrides: Record<string, string> = {}): void {
  const to = join(dir, name);
  mkdirSync(to, { recursive: true });
  for (const f of readdirSync(root)) if (!SKIP.has(f)) cpSync(join(root, f), join(to, f), { recursive: true });
  for (const [file, text] of Object.entries(overrides)) writeFileSync(join(to, file), text);
}

/** What core will do after the removal: a plugin that listens, indexes (core's syncVault) and keeps a list of what it heard. */
function installProbe(dir: string): void {
  const to = join(dir, 'door-probe');
  mkdirSync(to, { recursive: true });
  writeFileSync(join(to, 'plugin.json'), JSON.stringify({ name: 'door-probe', version: '0.0.1', sdk: '^0.2.0', host: { needs: ['events'] }, entry: './index.ts', lifecycle: { init: 'init' } }));
  writeFileSync(join(to, 'index.ts'), `
    export async function init(ctx) {
      const heard = (globalThis.__doorHeard ??= []);
      ctx.host.events.on('hub:knock', (p) => { heard.push(['knock', p]); });
      ctx.host.events.on('hub:vault-changed', async (p) => {
        heard.push(['vault-changed', p]);
        const [{ syncVault }, { sqlite }] = await Promise.all([import(${JSON.stringify(join(CORE, 'src/arra/vault.ts'))}), import(${JSON.stringify(join(CORE, 'src/db/index.ts'))})]);
        syncVault(sqlite, { name: p.vault, path: p.path });
      });
      return { ok: true };
    }`);
}

export async function buildWorld(kind: 'core' | 'plugin', opts: { plugins?: string[]; skipProbe?: boolean } = {}): Promise<World> {
  const dir = makeDataDir();
  for (const k of GONE) delete process.env[k];
  Object.assign(process.env, ENV, { ORACLE_DATA_DIR: dir.data, ORACLE_DB_PATH: join(dir.data, 'oracle.db') });
  (globalThis as any).__doorHeard = [];
  const plugins = join(dir.tmp, 'plugins');
  mkdirSync(plugins);
  if (kind === 'plugin') {
    const mount = join(CORE, 'src/arra/server-mount.ts');
    const real = await import(mount);
    const Elysia = real.arraRoutes.constructor;                           // core's own Elysia class (a second copy would not pass instanceof)
    mock.module(mount, () => ({ ...real, hubRoutes: new Elysia() }));     // core without its own door
    installCopy(plugins);
    if (!opts.skipProbe) installProbe(plugins);
  }
  await import(join(CORE, 'src/db/sqlite-runtime.ts'));
  const [{ createApp }, { loadUnifiedPlugins }] = await Promise.all([import(join(CORE, 'src/server.ts')), import(join(CORE, 'src/plugins/unified-loader.ts'))]);
  const runtime = await loadUnifiedPlugins({ dirs: opts.plugins ?? [plugins], warn() {} });
  await runtime.init();
  const app = createApp({ unifiedPlugins: runtime, dataDir: dir.data, vectorUrl: '' });
  const send = (extra: boolean): Send => (method, path, init = {}) => {
    const headers = new Headers(init.headers);
    if (extra && init.ip) headers.set('x-arra-peer-ip', init.ip);
    return app.handle(new Request(new URL(path, 'http://local'), { method, headers, body: init.body }));
  };
  const { sqlite } = await import(join(CORE, 'src/db/index.ts'));
  return {
    app, door: send(true), owner: send(false), data: dir.data, vault: dir.vault, runtime, tmp: dir.tmp, plugins,
    patchState: (fn) => { const f = join(dir.data, 'hub-state.json'); const s = JSON.parse(require('node:fs').readFileSync(f, 'utf8')); fn(s); writeFileSync(f, JSON.stringify(s, null, 2) + '\n'); },
    addPrivate: (id, text) => {
      const now = Date.now();
      sqlite.query(`INSERT INTO oracle_documents (id, tenant_id, type, source_file, concepts, created_at, updated_at, indexed_at, origin) VALUES (?, 'default', 'learning', ?, '[]', ?, ?, ?, NULL)`).run(id, `private/${id}.md`, now, now, now);
      sqlite.query('INSERT INTO oracle_fts (id, content, concepts) VALUES (?, ?, ?)').run(id, text, '');
    },
    cleanup: () => { mock.restore(); dir.cleanup(); },
  };
}
