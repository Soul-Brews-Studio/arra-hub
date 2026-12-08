// A throwaway arra data dir with a hub config and a git vault, for tests that need the door's state files.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const GIT_ENV = {
  GIT_AUTHOR_NAME: 'hub', GIT_AUTHOR_EMAIL: 'hub@example.test', GIT_COMMITTER_NAME: 'hub', GIT_COMMITTER_EMAIL: 'hub@example.test',
  GIT_AUTHOR_DATE: '2026-12-08T00:00:00Z', GIT_COMMITTER_DATE: '2026-12-08T00:00:00Z',
};

export function git(cwd: string, ...args: string[]) {
  const p = Bun.spawnSync(['git', ...args], { cwd, env: { ...process.env, ...GIT_ENV }, stdout: 'pipe', stderr: 'pipe' });
  if (p.exitCode !== 0) throw new Error(`git ${args.join(' ')}: ${p.stderr.toString()}`);
  return p.stdout.toString().trim();
}

export function makeDataDir(hub = true) {
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'arra-hub-test-')));   // macOS: /var is /private/var, and git wants the real path
  const data = join(tmp, 'data');
  const vault = join(tmp, 'vault');
  mkdirSync(data); mkdirSync(vault);
  git(vault, 'init', '-q', '-b', 'trunk');
  writeFileSync(join(vault, 'README.md'), '# org vault\n');
  git(vault, 'add', '.'); git(vault, 'commit', '-q', '-m', 'init');
  const config = { version: 1, name: 'hub-box', createdAt: '2026-12-08T00:00:00.000Z', vaults: [{ name: 'soul-brews', path: vault }], ...(hub ? { hub: { name: 'soul-brews' } } : {}) };
  writeFileSync(join(data, 'arra.json'), JSON.stringify(config, null, 2));
  return { tmp, data, vault, cleanup: () => rmSync(tmp, { recursive: true, force: true }) };
}
