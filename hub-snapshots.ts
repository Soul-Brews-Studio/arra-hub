// The three snapshot routes (node token). A snapshot is `lancedb-<model>-<sha>.tar.zst`, a manual tarball of the vector
// store a node pushes to its hub and others pull; core's src/routes/hub/snapshots.ts, snapshot-get.ts, snapshot-put.ts.
// The upload is the one slow route: plugin.json gives it timeoutMs 120000 (a plugin handler gets 5 s otherwise) and rawBody
// true (any content type arrives untouched). HTTP has its own caps (ARRA_REQUEST_TIMEOUT_MS, 30 s; ARRA_MAX_BODY_KB, 1024 KB)
// which arra applies around the handler; a real snapshot is far over both, so a hub raises them (README, Notes).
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

/** PUT /api/federation/snapshots/:file: upload one snapshot from a joined node. */
export const snapshotPut = safely(async (ctx: Ctx): Promise<Response> => {
  const g = gate(ctx, { token: true });
  if ('stop' in g) return g.stop;
  const name = ctx.params?.file ?? '';
  if (!SNAPSHOT_FILE.test(name)) return failed('snapshot name must be lancedb-<model>-<sha>.tar.zst');
  // plugin.json says rawBody: true, so arra hands over the exact bytes of any content type (as core's `parse: 'none'` did), counted
  // against ARRA_MAX_BODY_KB before this runs (413). A host that does not know rawBody never gets here: the gate wants SDK 0.2.3.
  const bytes = ctx.rawBody;
  if (!bytes) return reply({ ok: false, error: 'hub door needs a host with rawBody (arra plugin SDK 0.2.3)' }, 503);
  fs.mkdirSync(snapshotDir(), { recursive: true });
  fs.writeFileSync(path.join(snapshotDir(), name), bytes);
  return reply({ ok: true, file: name, bytes: bytes.length, from: g.node!.id });
});
