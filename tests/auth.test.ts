// Invite codes, node tokens and the knock log: the door's own state, in the files core's owner side shares.
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { HubAuthError, authenticateNode, hubName, listNodes, redeemInvite } from '../hub-auth.ts';
import { doorLog, recordKnock, resetDoorLog } from '../hub-knock.ts';
import { readHubState, writeHubState } from '../hub-state.ts';
import { hashInviteCode } from '../hub-tokens.ts';
import { CORE, hasCore, root } from './helpers.ts';
import { makeDataDir } from './data-dir.ts';

let dir: ReturnType<typeof makeDataDir>;
beforeEach(() => { dir = makeDataDir(); process.env.ORACLE_DATA_DIR = dir.data; resetDoorLog(); });
afterEach(() => { delete process.env.ORACLE_DATA_DIR; dir.cleanup(); });

/** An invite as core's createInvite writes it (state file only; the plugin never creates invites). */
function invite(code: string, extra: Record<string, unknown> = {}) {
  const state = readHubState();
  state.invites.push({ codeHash: hashInviteCode(code), label: 'node-a', grant: '1h', createdAt: '2026-12-08T00:00:00.000Z', codeExpiresAt: '2099-01-01T00:00:00.000Z', usedAt: null, usedBy: null, ...extra } as never);
  writeHubState(state);
}
const status = (fn: () => unknown) => { try { fn(); return 0; } catch (e) { return e instanceof HubAuthError ? e.status : -1; } };

describe('redeemInvite', () => {
  test('a code gives a node token once; the file keeps hashes only, mode 0600', () => {
    invite('ABCD-EFGH-JKMN');
    const r = redeemInvite({ code: ' abcd-efgh-jkmn ', url: ' http://n.test ' }, '100.64.0.2');
    expect(r).toMatchObject({ hub: 'soul-brews', grant: '1h' });
    expect(r.nodeId).toMatch(/^node-a-[0-9a-f]{4}$/);
    expect(r.token).toStartWith('arra_node_');
    const file = join(dir.data, 'hub-state.json');
    expect((statSync(file).mode & 0o777).toString(8)).toBe('600');
    expect(readFileSync(file, 'utf8')).not.toContain(r.token);
    expect(readHubState().nodes[0]).toMatchObject({ id: r.nodeId, url: 'http://n.test', lastIp: '100.64.0.2', calls: 0, status: 'active' });
    expect(status(() => redeemInvite({ code: 'ABCD-EFGH-JKMN' }, null))).toBe(401);
  });
  test('unknown, used and expired codes are 401 with the messages core says', () => {
    invite('USED-USED-USED', { usedAt: '2026-12-08T00:00:00.000Z' }); invite('OLD0-OLD0-OLD0', { codeExpiresAt: '2020-01-01T00:00:00.000Z' });
    const msg = (code: string) => { try { redeemInvite({ code }, null); } catch (e) { return (e as Error).message; } };
    expect([msg('NOPE'), msg('USED-USED-USED'), msg('OLD0-OLD0-OLD0')]).toEqual(['unknown invite code', 'invite code already used', 'invite code expired (codes last 10 minutes)']);
    expect(status(() => redeemInvite({ code: undefined as never }, null))).toBe(401);
  });
  test('a label is cut to 64 characters and a node id is made from it', () => {
    invite('LBL0-LBL0-LBL0');
    expect(redeemInvite({ code: 'LBL0-LBL0-LBL0', label: `  My Laptop!! ${'x'.repeat(80)}` }, null).nodeId).toMatch(/^my-laptop-x+-[0-9a-f]{4}$/);
  });
  test('a box that is not a hub says so', () => {
    const plain = makeDataDir(false); process.env.ORACLE_DATA_DIR = plain.data;
    try { expect(() => hubName()).toThrow('this arra is not a hub: arra init --hub --name <name> [dir]'); } finally { plain.cleanup(); }
  });
});

describe('authenticateNode', () => {
  function node(over: Record<string, unknown> = {}) {
    invite('AUTH-AUTH-AUTH');
    const { token, nodeId } = redeemInvite({ code: 'AUTH-AUTH-AUTH' }, '10.0.0.1');
    if (Object.keys(over).length) { const s = readHubState(); Object.assign(s.nodes[0], over); writeHubState(s); }
    return { token, nodeId };
  }
  test('a live token passes and counts the call, the address and the time', () => {
    const { token } = node();
    const at = new Date(Date.now() + 60_000);
    const n = authenticateNode(token, '100.64.9.9', at);
    expect([n.calls, n.lastIp, n.lastSeenAt]).toEqual([1, '100.64.9.9', at.toISOString()]);
    expect(readHubState().nodes[0].calls).toBe(1);
  });
  test('no token, an unknown token: 401. A revoked or expired node: 403 naming the node, and nothing is counted', () => {
    expect(status(() => authenticateNode(null, null))).toBe(401);
    expect(status(() => authenticateNode('arra_node_nope', null))).toBe(401);
    const a = node({ status: 'revoked' });
    expect(status(() => authenticateNode(a.token, null))).toBe(403);
    expect(() => authenticateNode(a.token, null)).toThrow(`node ${a.nodeId} was revoked`);
    expect(readHubState().nodes[0].calls).toBe(0);
  });
  test('an expired node is 403 with the date', () => {
    const { token, nodeId } = node({ expiresAt: '2020-01-01T00:00:00.000Z' });
    expect(() => authenticateNode(token, null)).toThrow(`node ${nodeId} expired at 2020-01-01T00:00:00.000Z: ask for a new invite`);
  });
  test('listNodes never shows a token hash and says active, expired or revoked', () => {
    node({ expiresAt: '2020-01-01T00:00:00.000Z' });
    const [n] = listNodes();
    expect(n).not.toHaveProperty('tokenHash');
    expect([n.state, n.left]).toEqual(['expired', 'expired']);
  });
});

describe('the knock log', () => {
  test('counts strangers, outsiders and refused nodes, and announces each as hub:knock', async () => {
    const seen: unknown[] = [];
    const host = { events: { emit: async (t: string, p: unknown) => { seen.push([t, p]); return 0; } } };
    recordKnock('stranger', undefined, host); recordKnock('outside', undefined, host); recordKnock('outside', undefined, host); recordKnock('refused', 'n-1', host); recordKnock('refused', undefined, host);
    const log = doorLog();
    expect([log.strangers.count, log.outside.count, Object.keys(log.refused), log.refused['n-1'].count]).toEqual([1, 2, ['n-1'], 1]);
    expect(seen.length).toBe(5);
    expect((seen[3] as [string, { kind: string; nodeId: string }])[1]).toMatchObject({ kind: 'refused', nodeId: 'n-1' });
  });
  test('a bus that throws or rejects never changes the count or the answer', () => {
    recordKnock('stranger', undefined, { events: { emit: () => { throw new Error('bus down'); } } });
    recordKnock('stranger', undefined, { events: { emit: () => Promise.reject(new Error('bus down')) } });
    expect(doorLog().strangers.count).toBe(2);
  });
});

describe.skipIf(!hasCore)('the same state as core\'s src/arra/hub.ts (the owner side: createInvite, listNodes, revokeNode; the door side left core at #3140)', () => {
  test('hub-tokens.ts is core\'s tokens.ts, byte for byte', () => {
    expect(readFileSync(join(root, 'hub-tokens.ts'), 'utf8')).toBe(readFileSync(join(CORE, 'src/arra/tokens.ts'), 'utf8'));
  });
  test('core makes the invite, the plugin redeems it and accepts the token, core lists and revokes the node, the plugin refuses it', async () => {
    const core = await import(join(CORE, 'src/arra/hub.ts'));
    const made = core.createInvite({ grant: '7d', label: 'node-a' });
    const joined = redeemInvite({ code: made.code.toLowerCase() }, '100.64.0.5');
    expect(joined.hub).toBe(core.hubName());
    expect(authenticateNode(joined.token, '100.64.0.5').id).toBe(joined.nodeId);
    expect(authenticateNode(joined.token, '100.64.0.5').calls).toBe(2);
    expect(readHubState().nodes.find((n) => n.id === joined.nodeId)).toMatchObject({ status: 'active', calls: 2, lastIp: '100.64.0.5' });   // what core's listNodes reads
    expect(JSON.stringify(listNodes(new Date('2026-12-08T00:00:00Z')))).toBe(JSON.stringify(core.listNodes(new Date('2026-12-08T00:00:00Z'))));
    core.revokeNode(joined.nodeId, { why: 'test' });
    expect(status(() => authenticateNode(joined.token, null))).toBe(403);
    expect(() => authenticateNode(joined.token, null)).toThrow(`node ${joined.nodeId} was revoked`);
    expect(readHubState().nodes.find((n) => n.id === joined.nodeId)).toMatchObject({ status: 'revoked', revokeReason: 'test' });
  });
  test('a code the plugin redeemed is "used" in core\'s listInvites, and redeeming it again is "already used"', async () => {
    const core = await import(join(CORE, 'src/arra/hub.ts'));
    const made = core.createInvite({ label: 'x' });
    const joined = redeemInvite({ code: made.code }, null);
    expect(core.listInvites().find((i: any) => i.label === 'x')).toMatchObject({ state: 'used', usedBy: joined.nodeId });
    expect(() => redeemInvite({ code: made.code }, null)).toThrow('invite code already used');
    writeFileSync(join(dir.data, 'noise.txt'), 'x');
  });
  test('the knock log counts what core\'s door-log counts', async () => {
    const coreLog = await import(join(CORE, 'src/arra/door-log.ts'));
    const t = new Date('2026-12-08T00:00:00Z'); coreLog.resetDoorLog(t); resetDoorLog(t);
    for (const [k, n] of [['stranger'], ['outside'], ['refused', 'a'], ['refused', 'a'], ['refused'], ['refused', 'b']] as Array<[any, string?]>) { coreLog.recordKnock(k, n, t); recordKnock(k, n, undefined, t); }
    expect(doorLog()).toEqual(coreLog.doorLog());
  });
});
