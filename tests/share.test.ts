// `share` and `vault`: the note written into the hub vault, the commit, the push, and what is announced for core to index.
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { redeemInvite } from '../hub-auth.ts';
import { readHubState, writeHubState } from '../hub-state.ts';
import { hashInviteCode } from '../hub-tokens.ts';
import { commitNote, noteMarkdown, readVaultFiles, slug } from '../hub-vault.ts';
import { CORE, call, hasCore, makeHost, post } from './helpers.ts';
import { git, makeDataDir } from './data-dir.ts';

let dir: ReturnType<typeof makeDataDir>;
let token = '';
beforeEach(() => {
  dir = makeDataDir(); process.env.ORACLE_DATA_DIR = dir.data;
  const s = readHubState();
  s.invites.push({ codeHash: hashInviteCode('SHAR-SHAR-SHAR'), label: 'node-s', grant: '1h', createdAt: 'x', codeExpiresAt: '2099-01-01T00:00:00.000Z', usedAt: null, usedBy: null });
  writeHubState(s);
  token = redeemInvite({ code: 'SHAR-SHAR-SHAR' }, null).token;
});
afterEach(() => { delete process.env.ORACLE_DATA_DIR; dir.cleanup(); });
const share = (body: unknown, host?: unknown) => call('POST', '/api/federation/share', { ...post(body, { authorization: `Bearer ${token}` }), ip: '100.64.0.1', ...(host ? { host } : {}) });

describe('share', () => {
  test('writes the note under ψ/memory/shared, commits it as the node, and announces hub:vault-changed with the commit', async () => {
    const { host, emitted } = makeHost();
    const body = await (await share({ title: 'Wedging clay', text: '# Wedging clay\nRam-head.', concepts: ['clay'] }, host)).json();
    expect(body.shared).toMatchObject({ vault: 'soul-brews', created: true, pushed: false });
    expect(body.shared.rel).toMatch(/^ψ\/memory\/shared\/\d{4}-\d\d-\d\d_wedging-clay\.md$/);
    const md = readFileSync(join(dir.vault, body.shared.rel), 'utf8');
    expect(md).toContain('title: "Wedging clay"');
    expect(md).toContain('shared_by: "node-s"');
    expect(md).toContain('concepts: ["clay"]');
    expect(git(dir.vault, 'log', '-1', '--format=%s%n%b')).toContain('share: Wedging clay');
    expect(git(dir.vault, 'rev-parse', 'HEAD')).toBe(body.shared.sha);
    expect(emitted.map((e) => e.topic)).toEqual(['hub:vault-changed']);
    expect(emitted[0].payload).toMatchObject({ vault: 'soul-brews', path: dir.vault, sha: body.shared.sha, rel: body.shared.rel });
  });
  test('the title falls back to the first line of the text, 80 characters at most, without the # marks', async () => {
    const body = await (await share({ text: `## ${'x'.repeat(100)}\nrest` })).json();
    expect(readFileSync(join(dir.vault, body.shared.rel), 'utf8')).toContain(`title: "${'x'.repeat(80)}"`);
  });
  test('the same note twice is not shared twice; the same title with another body is a second file', async () => {
    const first = await (await share({ title: 'T', text: 'one' })).json();
    const again = await (await share({ title: 'T', text: 'one' })).json();
    const other = await (await share({ title: 'T', text: 'two' })).json();
    expect([first.shared.created, again.shared.created, other.shared.created]).toEqual([true, false, true]);
    expect([again.shared.rel === first.shared.rel, other.shared.rel.endsWith('_t-2.md')]).toEqual([true, true]);
  });
  test('a branch that tracks a remote is pushed, and the remote has the commit', async () => {
    const remote = join(dir.tmp, 'remote.git'); mkdirSync(remote);
    git(remote, 'init', '-q', '--bare');
    git(dir.vault, 'remote', 'add', 'origin', remote); git(dir.vault, 'push', '-q', '-u', 'origin', 'trunk');
    const body = await (await share({ title: 'Pushed', text: 'to the remote' })).json();
    expect(body.shared.pushed).toBe(true);
    expect(git(remote, 'rev-parse', 'trunk')).toBe(body.shared.sha);
  });
  test('a hub without a vault says so (400), and nothing is announced', async () => {
    const { host, emitted } = makeHost();
    Bun.write(join(dir.data, 'arra.json'), JSON.stringify({ version: 1, name: 'x', createdAt: 'x', vaults: [], hub: { name: 'x' } }));
    await Bun.sleep(20);
    const res = await share({ text: 'a' }, host);
    expect([res.status, (await res.json()).error]).toEqual([400, 'hub has no vault: arra init --hub --name <n> --vault <path>']);
    expect(emitted).toEqual([]);
  });
});

describe('vault', () => {
  test('lists every markdown file of the vault, sorted, never .git, .arra or node_modules', () => {
    for (const f of ['.git/x.md', '.arra/y.md', 'node_modules/z.md', 'b.md', 'a/c.md', 'a/d.txt']) { mkdirSync(join(dir.vault, f, '..'), { recursive: true }); Bun.write(join(dir.vault, f), f); }
    return Bun.sleep(30).then(() => expect(readVaultFiles(dir.vault).map((f) => f.rel)).toEqual(['README.md', 'a/c.md', 'b.md'].sort((a, b) => a.localeCompare(b))));
  });
});

describe.skipIf(!hasCore)('the same files as core\'s src/arra/vault.ts', () => {
  test('slug, noteMarkdown and commitNote make what core makes, on a vault of their own', async () => {
    const core = await import(join(CORE, 'src/arra/vault.ts'));
    for (const t of ['Wedging clay', 'การนวดดิน', '  --  ', 'A'.repeat(90), 'ﬁne ｆｕｌｌ', '']) expect([t, slug(t)]).toEqual([t, core.slug(t)]);
    const at = new Date('2026-12-08T03:04:05.000Z');
    const note = { title: 'T', body: 'b', concepts: ['x', 'y z'], originId: 'id-1' };
    expect(noteMarkdown(note, 'node', at)).toBe(core.noteMarkdown(note, 'node', at));
    const other = makeDataDir();
    try {
      const mine = commitNote({ name: 'v', path: dir.vault }, 'T', noteMarkdown(note, 'node', at), 'node', at);
      const theirs = core.commitNote({ name: 'v', path: other.vault }, 'T', noteMarkdown(note, 'node', at), 'node', at);
      expect({ ...mine, path: '' }).toEqual({ ...theirs, path: '' });
      expect(existsSync(join(other.vault, theirs.rel))).toBe(true);
    } finally { other.cleanup(); }
  });
});
