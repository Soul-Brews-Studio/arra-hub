// The vault half of `share` and `vault`: a copy of the parts of core's src/arra/vault.ts, git.ts and vault-index.ts that
// do not touch the database. Indexing the note into oracle_documents is NOT here: a plugin cannot write a core table
// (host.db refuses it), so `share` announces `hub:vault-changed` and core indexes (see hub-door.ts, PHASE-B.md).
// Nothing here forces or rewrites git history.
import fs from 'node:fs';
import path from 'node:path';
import type { VaultRef } from './hub-state.ts';

interface GitResult { ok: boolean; out: string; err: string; code: number }
export interface VaultFile { rel: string; content: string }
export interface ShareResult { vault: string; path: string; rel: string; sha: string | null; pushed: boolean; created: boolean }

function git(cwd: string, args: string[], timeoutMs = 60_000): GitResult {
  const proc = Bun.spawnSync(['git', '-C', cwd, ...args], { stdout: 'pipe', stderr: 'pipe', timeout: timeoutMs, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
  return { ok: proc.exitCode === 0, out: proc.stdout.toString().trim(), err: proc.stderr.toString().trim(), code: proc.exitCode ?? -1 };
}

function gitOrThrow(cwd: string, args: string[]): string {
  const r = git(cwd, args);
  if (!r.ok) throw new Error(`git ${args[0]} failed in ${cwd}: ${r.err || r.out || `exit ${r.code}`}`);
  return r.out;
}

export function headSha(dir: string): string | null {
  const r = git(dir, ['rev-parse', 'HEAD']);
  return r.ok ? r.out : null;
}

const hasUpstream = (dir: string): boolean => git(dir, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']).ok;

export function slug(text: string): string {
  return text.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'note';
}

export function noteMarkdown(note: { title: string; body: string; concepts: string[]; originId: string | null }, by: string, at = new Date()): string {
  const fm = [
    '---',
    `title: ${JSON.stringify(note.title)}`,
    'type: learning',
    `shared_by: ${JSON.stringify(by)}`,
    `shared_at: ${at.toISOString()}`,
    ...(note.originId ? [`origin_id: ${JSON.stringify(note.originId)}`] : []),
    ...(note.concepts.length ? [`concepts: [${note.concepts.map((c) => JSON.stringify(c)).join(', ')}]`] : []),
    '---',
  ];
  return `${fm.join('\n')}\n\n${note.body}\n`;
}

const bodyOf = (md: string) => md.replace(/^---\n[\s\S]*?\n---\n/, '').trim();

/** Write `markdown` into the vault, commit it, push when the branch tracks a remote. */
export function commitNote(vault: VaultRef, title: string, markdown: string, by: string, at = new Date()): ShareResult {
  const dir = path.join(vault.path, 'ψ', 'memory', 'shared');
  fs.mkdirSync(dir, { recursive: true });
  // local date, like the rest of ψ/ (toISOString would name a 01:28 +07 note after yesterday)
  const base = `${at.toLocaleDateString('sv-SE')}_${slug(title)}`;
  let rel = `ψ/memory/shared/${base}.md`;
  for (let n = 2; fs.existsSync(path.join(vault.path, rel)); n += 1) {
    // same day, same title, same body (frontmatter times differ) → already shared
    if (bodyOf(fs.readFileSync(path.join(vault.path, rel), 'utf-8')) === bodyOf(markdown)) return { vault: vault.name, path: path.join(vault.path, rel), rel, sha: headSha(vault.path), pushed: false, created: false };
    rel = `ψ/memory/shared/${base}-${n}.md`;
  }
  fs.writeFileSync(path.join(vault.path, rel), markdown);
  gitOrThrow(vault.path, ['add', '--', rel]);
  gitOrThrow(vault.path, ['commit', '-q', '-m', `share: ${title.slice(0, 72)}`, '-m', `shared by ${by} via arra share`]);
  const pushed = hasUpstream(vault.path) && git(vault.path, ['push', '-q']).ok;
  return { vault: vault.name, path: path.join(vault.path, rel), rel, sha: headSha(vault.path), pushed, created: true };
}

const SKIP_DIRS = new Set(['.git', '.arra', 'node_modules']);

/** Every `.md` file under `root`, relative paths, sorted. */
export function readVaultFiles(root: string): VaultFile[] {
  const out: VaultFile[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) { if (!SKIP_DIRS.has(entry.name)) walk(path.join(dir, entry.name)); continue; }
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
      const abs = path.join(dir, entry.name);
      out.push({ rel: path.relative(root, abs).split(path.sep).join('/'), content: fs.readFileSync(abs, 'utf-8') });
    }
  };
  if (fs.existsSync(root)) walk(root);
  return out.sort((a, b) => a.rel.localeCompare(b.rel));
}
