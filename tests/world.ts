// Builds arra's real Elysia app in-process (src/server.ts createApp: the whole middleware chain, no port) around a throwaway
// hub: a data dir, a git vault, the database. `plugin` is core WITHOUT its own door (removed at #3140) with this plugin installed
// and loaded by arra's real plugin loader. `core` needs a core that still has the door (src/routes/hub, before #3140): only
// scripts/record-golden.test.ts uses it, and tests/golden/door.json is its frozen answer. Needs ARRA_CORE=<checkout with node_modules>.
import { cpSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mock } from 'bun:test';
import { CORE, root } from './helpers.ts';
import { makeDataDir } from './data-dir.ts';

export type Send = (method: string, path: string, init?: { headers?: Record<string, string>; body?: BodyInit; ip?: string }) => Promise<Response>;
export interface World {
  app: any; door: Send; owner: Send; data: string; vault: string; runtime: any; tmp: string; plugins: string;
  /** Run what core's listeners are holding (the 300 ms debounce of `hub:vault-changed`): a shared note is indexed after this. */
  settle: () => Promise<void>;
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

export async function buildWorld(kind: 'core' | 'plugin', opts: { plugins?: string[] } = {}): Promise<World> {
  const dir = makeDataDir();
  for (const k of GONE) delete process.env[k];
  Object.assign(process.env, ENV, { ORACLE_DATA_DIR: dir.data, ORACLE_DB_PATH: join(dir.data, 'oracle.db') });
  const plugins = join(dir.tmp, 'plugins');
  mkdirSync(plugins);
  if (kind === 'plugin') {
    installCopy(plugins);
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
  // Core's own reaction to the door's events (src/arra/door-listeners.ts), started as src/server.ts starts it: the real thing, not a stand-in.
  const listeners = kind === 'plugin'
    ? (await import(join(CORE, 'src/plugins/core-listeners.ts'))).startCoreListeners((await import(join(CORE, 'src/arra/door-listeners.ts'))).doorListeners)
    : undefined;
  return {
    app, door: send(true), owner: send(false), data: dir.data, vault: dir.vault, runtime, tmp: dir.tmp, plugins,
    settle: async () => { await listeners?.flush(); },
    patchState: (fn) => { const f = join(dir.data, 'hub-state.json'); const s = JSON.parse(require('node:fs').readFileSync(f, 'utf8')); fn(s); writeFileSync(f, JSON.stringify(s, null, 2) + '\n'); },
    addPrivate: (id, text) => {
      const now = Date.now();
      sqlite.query(`INSERT INTO oracle_documents (id, tenant_id, type, source_file, concepts, created_at, updated_at, indexed_at, origin) VALUES (?, 'default', 'learning', ?, '[]', ?, ?, ?, NULL)`).run(id, `private/${id}.md`, now, now, now);
      sqlite.query('INSERT INTO oracle_fts (id, content, concepts) VALUES (?, ?, ?)').run(id, text, '');
    },
    cleanup: () => { void listeners?.stop(); mock.restore(); dir.cleanup(); },
  };
}
