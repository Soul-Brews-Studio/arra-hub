// The door's gate, one place: what every handler passes before it does anything. Order, as in core:
//   1. the peer address is tailnet / LAN / loopback, else 403 and a knock (core: routes/hub/index.ts onBeforeHandle)
//   2. the host can run the door (SDK 0.2.3 or newer: rawBody, and host.db and host.events), else 503: never an answer from nothing
//   3. for the routes that need it, a live node token (core: routes/hub/model.ts nodeOr401)
// The address check comes first on purpose: a caller outside the private ranges learns nothing, not even the SDK we run on.
import { bearerToken, isPrivateRequest, peerIp } from './hub-net.ts';
import { HubAuthError, authenticateNode } from './hub-auth.ts';
import { recordKnock, type Announcer } from './hub-knock.ts';
import { denied, reply, serverError } from './hub-reply.ts';
import type { Db } from './hub-shared.ts';
import type { HubNode } from './hub-state.ts';

export const MIN_SDK = '0.2.3';
export const OUTSIDE = 'hub door is open to tailnet and LAN addresses only';

export interface Host extends Announcer { sdk?: { version?: string }; db?: Db }
export interface Ctx { request: Request; params?: Record<string, string>; query?: Record<string, string>; body?: unknown; rawBody?: Uint8Array; host?: Host }

/** True when `ctx.host` is an SDK of at least MIN_SDK that carries what the door reads and announces with. */
export function hostIsReady(host: Host | undefined): host is Host & { db: Db } {
  const version = host?.sdk?.version;
  try {
    return typeof version === 'string' && Bun.semver.satisfies(version, `>=${MIN_SDK}`)
      && typeof host?.db?.all === 'function' && typeof host?.db?.get === 'function' && typeof host?.events?.emit === 'function';
  } catch { return false; }
}

export type Passed = { stop: Response } | { host: Host & { db: Db }; node?: HubNode };

export function gate(ctx: Ctx, opts: { token: boolean }): Passed {
  if (!isPrivateRequest(ctx.request)) {
    recordKnock('outside', undefined, ctx.host);
    return { stop: denied(403, OUTSIDE) };
  }
  if (!hostIsReady(ctx.host)) return { stop: reply({ ok: false, error: `hub door needs arra plugin SDK ${MIN_SDK} or newer` }, 503) };
  const host = ctx.host;
  if (!opts.token) return { host };
  try {
    return { host, node: authenticateNode(bearerToken(ctx.request), peerIp(ctx.request)) };
  } catch (error) {
    if (error instanceof HubAuthError) {
      recordKnock(error.status === 401 ? 'stranger' : 'refused', error.nodeId, host);
      return { stop: denied(error.status, error.message) };
    }
    throw error;
  }
}


/**
 * Run a handler; a throw becomes core's 500 envelope, never an answer that was half built. The loader would turn it into
 * { ok: false, error } 500; this keeps the body core's. Nothing is answered from a handler that failed: the door stays shut.
 */
export function safely<C extends Ctx>(fn: (ctx: C) => Response | Promise<Response>): (ctx: C) => Promise<Response> {
  return async (ctx) => {
    try { return await fn(ctx); } catch (error) { return serverError(ctx.request, error); }
  };
}
