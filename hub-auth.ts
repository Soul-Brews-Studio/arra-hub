// The door's half of core's src/arra/hub.ts: redeem an invite code, check a node token, list nodes. createInvite and
// revokeNode stay in core (the owner side, /api/arra/hub/*); they write the same hub-state.json.
// Differences from core, deliberate: none in behaviour. Core's file also imports retire.ts for revoke; not needed here.
import { randomBytes } from 'node:crypto';
import { isExpired, readConfig, readHubState, writeHubState, type HubNode } from './hub-state.ts';
import { expiryFrom, hashInviteCode, hashSecret, newNodeToken, sameHash, timeLeft } from './hub-tokens.ts';

export function hubName(): string {
  const hub = readConfig()?.hub;
  if (!hub) throw new Error('this arra is not a hub: arra init --hub --name <name> [dir]');
  return hub.name;
}

export class HubAuthError extends Error {
  constructor(readonly status: 401 | 403, message: string, readonly nodeId?: string) { super(message); }
}

export function redeemInvite(input: { code: string; label?: string; url?: string }, ip: string | null, now = new Date()) {
  const name = hubName();
  const state = readHubState();
  const hash = hashInviteCode(input.code ?? '');
  const invite = state.invites.find((i) => sameHash(i.codeHash, hash));
  if (!invite) throw new HubAuthError(401, 'unknown invite code');
  if (invite.usedAt) throw new HubAuthError(401, 'invite code already used');
  if (isExpired(invite.codeExpiresAt, now)) throw new HubAuthError(401, 'invite code expired (codes last 10 minutes)');
  const label = (input.label?.trim() || invite.label).slice(0, 64);
  const id = `${label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'node'}-${randomBytes(2).toString('hex')}`;
  const token = newNodeToken();
  const node: HubNode = {
    id, label, url: input.url?.trim() || null, tokenHash: hashSecret(token), joinedAt: now.toISOString(),
    expiresAt: expiryFrom(invite.grant, now), lastSeenAt: now.toISOString(), lastIp: ip, calls: 0, status: 'active',
  };
  invite.usedAt = now.toISOString();
  invite.usedBy = id;
  state.nodes.push(node);
  writeHubState(state);
  return { hub: name, nodeId: id, token, expiresAt: node.expiresAt, grant: invite.grant };
}

/** The node behind `token`, after counting the call; throws HubAuthError (401/403) otherwise. */
export function authenticateNode(token: string | null, ip: string | null, now = new Date()): HubNode {
  if (!token) throw new HubAuthError(401, 'node token required: arra join <hub url> --code <code>');
  const state = readHubState();
  const hash = hashSecret(token);
  const node = state.nodes.find((n) => sameHash(n.tokenHash, hash));
  if (!node) throw new HubAuthError(401, 'unknown node token');
  if (node.status === 'revoked') throw new HubAuthError(403, `node ${node.id} was revoked`, node.id);
  if (isExpired(node.expiresAt, now)) throw new HubAuthError(403, `node ${node.id} expired at ${node.expiresAt}: ask for a new invite`, node.id);
  node.lastSeenAt = now.toISOString();
  node.lastIp = ip;
  node.calls += 1;
  writeHubState(state);
  return node;
}

export function listNodes(now = new Date()) {
  return readHubState().nodes.map(({ tokenHash: _hash, ...n }) => ({
    ...n,
    state: n.status === 'revoked' ? 'revoked' : isExpired(n.expiresAt, now) ? 'expired' : 'active',
    left: n.status === 'revoked' ? '-' : timeLeft(n.expiresAt, now),
  }));
}
