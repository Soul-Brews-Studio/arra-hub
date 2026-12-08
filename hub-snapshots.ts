// The three snapshot routes (node token). A snapshot is `lancedb-<model>-<sha>.tar.zst`, a manual tarball of the vector
// store a node pushes to its hub and others pull; core's src/routes/hub/snapshots.ts, snapshot-get.ts, snapshot-put.ts.
// The upload is the one slow route: plugin.json gives it timeoutMs 120000 (a plugin handler gets 5 s otherwise). HTTP has
// its own caps (ARRA_REQUEST_TIMEOUT_MS, 30 s; ARRA_MAX_BODY_KB, 1024 KB) which arra applies before the handler runs.
import fs from 'node:fs';
import path from 'node:path';
import { gate, safely, type Ctx } from './hub-gate.ts';
import { failed, reply } from './hub-reply.ts';
import { snapshotDir } from './hub-state.ts';

export const SNAPSHOT_FILE = /^lancedb-[a-z0-9.-]+-[0-9a-f]{7,40}\.tar\.zst$/;

/** GET /api/federation/snapshots: the snapshots this hub holds. */
export const snapshots = safely((ctx: Ctx): Response => {
  const g = gate(ctx, { token: true });
  if ('stop' in g) return g.stop;
  const dir = snapshotDir();
  return reply({ ok: true, snapshots: fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => SNAPSHOT_FILE.test(f)).sort() : [] });
});

/** GET /api/federation/snapshots/:file: download one snapshot. */
export const snapshotGet = safely((ctx: Ctx): Response => {
  const g = gate(ctx, { token: true });
  if ('stop' in g) return g.stop;
  const name = ctx.params?.file ?? '';
  const file = path.join(snapshotDir(), name);
  if (!SNAPSHOT_FILE.test(name) || !fs.existsSync(file)) return failed(`no snapshot ${name}`, 404);
  return new Response(Bun.file(file), { headers: { 'content-type': 'application/zstd' } });
});

/** ARRA_MAX_BODY_KB, else 1024: the same rule as core's maxBodyKbFromEnv (src/middleware/body-limit.ts). */
export function maxBodyBytes(env: Record<string, string | undefined> = process.env): number {
  const raw = env.ARRA_MAX_BODY_KB?.trim();
  const kb = raw && /^\d+$/.test(raw) && Number.isSafeInteger(Number(raw)) && Number(raw) > 0 ? Number(raw) : 1024;
  return kb * 1024;
}

/**
 * The raw bytes of the request, or null when arra already read the body as something else. Core's route says `parse: 'none'`;
 * a plugin route cannot (the loader parses by content type: text, JSON and form bodies are consumed before the handler runs,
 * and a binary body read as text is no longer the snapshot). No content-type, application/octet-stream and application/zstd
 * arrive untouched. `hub-client` sends no content-type.
 */
async function bytesOf(ctx: Ctx): Promise<Uint8Array | null> {
  const b = ctx.body;
  if (b instanceof Uint8Array) return b;
  if (b instanceof ArrayBuffer) return new Uint8Array(b);
  if (ctx.request.bodyUsed || typeof b === 'string' || (typeof b === 'object' && b !== null)) return null;
  return new Uint8Array(await ctx.request.arrayBuffer());
}

/** PUT /api/federation/snapshots/:file: upload one snapshot from a joined node. */
export const snapshotPut = safely(async (ctx: Ctx): Promise<Response> => {
  const g = gate(ctx, { token: true });
  if ('stop' in g) return g.stop;
  const name = ctx.params?.file ?? '';
  if (!SNAPSHOT_FILE.test(name)) return failed('snapshot name must be lancedb-<model>-<sha>.tar.zst');
  const bytes = await bytesOf(ctx);
  if (!bytes) return reply({ ok: false, error: 'send a snapshot with no content-type, application/octet-stream or application/zstd: arra reads other types as text, and the bytes are gone' }, 415);
  const limit = maxBodyBytes();
  if (bytes.length > limit) {
    return new Response(JSON.stringify({ error: 'Payload Too Large', message: `Request body exceeds ${limit / 1024}KB limit.`, statusCode: 413, limitKb: limit / 1024 }),
      { status: 413, headers: { 'content-type': 'application/json' } });
  }
  fs.mkdirSync(snapshotDir(), { recursive: true });
  fs.writeFileSync(path.join(snapshotDir(), name), bytes);
  return reply({ ok: true, file: name, bytes: bytes.length, from: g.node!.id });
});
