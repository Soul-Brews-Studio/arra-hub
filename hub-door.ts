// The door's routes, one function each (plugin.json names them; index.ts exports them). The behaviour is core's
// src/routes/hub/*.ts: same order of checks, same status codes and messages, same bodies (hub-reply.ts wraps them as arra's
// response-format hook does for a core route). What core's routes get from Elysia schemas (422 on a bad body) is `need*` here.
import { HubAuthError, hubName, listNodes, redeemInvite } from './hub-auth.ts';
import { gate, safely, type Ctx } from './hub-gate.ts';
import { peerIp } from './hub-net.ts';
import { recordKnock } from './hub-knock.ts';
import { denied, failed, reply, unprocessable } from './hub-reply.ts';
import { readDocument, sharedGroups } from './hub-shared.ts';
import { readConfig } from './hub-state.ts';
import { commitNote, headSha, noteMarkdown, readVaultFiles } from './hub-vault.ts';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const optString = (o: Record<string, unknown>, k: string) => o[k] === undefined || typeof o[k] === 'string';

function hubVault() {
  const config = readConfig();
  const vault = config?.vaults[0];
  if (!config?.hub || !vault) throw new Error('hub has no vault: arra init --hub --name <n> --vault <path>');
  return { name: config.hub.name, vault };
}

/** GET /api/federation/hub: hub name and active node count, for `arra discover` (private address, no token). */
export const hubInfo = safely((ctx: Ctx): Response => {
  const g = gate(ctx, { token: false });
  if ('stop' in g) return g.stop;
  try {
    const nodes = listNodes();
    const { name, vault } = hubVault();
    return reply({ ok: true, hub: name, sha: headSha(vault.path), nodes: nodes.filter((n) => n.state === 'active').length });
  } catch (error) { return failed(error, 404); }
});

/** POST /api/federation/join: a one-use code for a node token (private address, no token). */
export const join = safely((ctx: Ctx): Response => {
  const g = gate(ctx, { token: false });
  if ('stop' in g) return g.stop;
  const body = ctx.body;
  if (!isObject(body) || typeof body.code !== 'string' || !optString(body, 'label') || !optString(body, 'url')) {
    return unprocessable(ctx.request, 'body must be { code: string, label?: string, url?: string }');
  }
  try { return reply({ ok: true, ...redeemInvite(body as { code: string; label?: string; url?: string }, peerIp(ctx.request)) }); }
  catch (error) {
    if (!(error instanceof HubAuthError)) return failed(error);
    recordKnock('stranger', undefined, g.host);
    return denied(error.status, error.message);
  }
});

/** POST /api/federation/share: commit a note from a joined node into the hub vault (node token). */
export const share = safely(async (ctx: Ctx): Promise<Response> => {
  const g = gate(ctx, { token: true });
  if ('stop' in g) return g.stop;
  const b = ctx.body;
  if (!isObject(b) || typeof b.text !== 'string' || b.text.length < 1 || !optString(b, 'title')
    || !(b.concepts === undefined || (Array.isArray(b.concepts) && b.concepts.every((c) => typeof c === 'string')))) {
    return unprocessable(ctx.request, 'body must be { text: string (not empty), title?: string, concepts?: string[] }');
  }
  try {
    const { vault } = hubVault();
    const text = b.text as string;
    const note = { title: (b.title as string | undefined)?.trim() || text.split('\n')[0].replace(/^#+\s*/, '').slice(0, 80), body: text.trim(), concepts: (b.concepts as string[] | undefined) ?? [], originId: null };
    const shared = commitNote(vault, note.title, noteMarkdown(note, g.node!.label), g.node!.label);
    // Core indexes the note as `hub:<name>` rows (syncVault). A plugin cannot write those tables, so it asks: PHASE-B.md.
    await g.host.events?.emit?.('hub:vault-changed', { vault: vault.name, path: vault.path, sha: shared.sha, rel: shared.rel, by: g.node!.id });
    return reply({ ok: true, shared });
  } catch (error) { return failed(error); }
});

/** GET /api/federation/vault: the hub vault's markdown + commit, for arra sync (node token). */
export const vault = safely((ctx: Ctx): Response => {
  const g = gate(ctx, { token: true });
  if ('stop' in g) return g.stop;
  const { name, vault: v } = hubVault();
  return reply({ ok: true, name, sha: headSha(v.path), files: readVaultFiles(v.path) });
});

/** GET /api/federation/search?q=: shared rows only, ids, titles, scores (node token). */
export const search = safely((ctx: Ctx): Response => {
  const g = gate(ctx, { token: true });
  if ('stop' in g) return g.stop;
  const q = ctx.query?.q;
  if (typeof q !== 'string' || q.length < 1 || !(ctx.query?.limit === undefined || typeof ctx.query.limit === 'string')) {
    return unprocessable(ctx.request, 'query must be ?q=<text, not empty>[&limit=<n>]');
  }
  const r = sharedGroups(g.host.db, q, ctx.query?.limit ? Number(ctx.query.limit) : 10);
  return reply({ ok: true, hub: hubName(), query: r.query, groups: r.groups.map((x) => ({ source: x.source, ranking: x.ranking, results: x.results.map(({ snippet: _s, ...hit }) => hit) })) });
});

/** GET /api/federation/doc/:id: one shared document, never a private row (node token). */
export const doc = safely((ctx: Ctx): Response => {
  const g = gate(ctx, { token: true });
  if ('stop' in g) return g.stop;
  const id = ctx.params?.id ?? '';
  const found = readDocument(g.host.db, decodeURIComponent(id));
  if (!found || found.source === 'self') return failed(`no shared document ${id}`, 404);
  return reply({ ok: true, ...found });
});
