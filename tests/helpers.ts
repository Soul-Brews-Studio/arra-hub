// Shared by the tests: where this plugin and arra's core are, and the handlers called the way arra's loader calls them.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as plugin from '../index.ts';
import type { Ctx } from '../hub-gate.ts';

export const root = join(import.meta.dir, '..');
export const manifest = JSON.parse(readFileSync(join(root, 'plugin.json'), 'utf8'));

/** arra's checkout, for the tests that compare with core: ARRA_CORE, else the sibling folder of this repo (with node_modules). */
export const CORE = process.env.ARRA_CORE ?? join(root, '..', 'arra-oracle-v3');
/** A core that can host the door's tests: the app, the owner side in src/arra and its dependencies. It need not have the door itself (src/routes/hub): after the removal it does not, and the tests still run. */
export const hasCore = ['src/server.ts', 'src/arra/net.ts', 'src/arra/hub.ts', 'src/arra/vault.ts', 'node_modules'].every((f) => existsSync(join(CORE, f)));

/** What `ctx.host` is on arra's SDK 0.2.3 as far as the door looks: a version, a read-only db and an event bus. */
export function makeHost(db: unknown = { all: () => [], get: () => null }) {
  const emitted: Array<{ topic: string; payload: unknown }> = [];
  const host = { sdk: { version: '0.2.3' }, db, events: { emit: async (topic: string, payload?: unknown) => { emitted.push({ topic, payload }); return 1; } } };
  return { host, emitted };
}

export const PEER = 'x-arra-peer-ip';

/** Call the handler plugin.json names for this method and path, with the context the loader builds. */
export async function call(method: string, path: string, init: RequestInit & { ip?: string; host?: unknown; query?: Record<string, string> } = {}) {
  const { ip, host, query, ...rest } = init;
  const url = new URL(path, 'http://local');
  const route = manifest.apiRoutes.find((r: any) => r.methods.includes(method) && matches(r.path, url.pathname));
  if (!route) return new Response('NOT_FOUND', { status: 404 });
  const request = new Request(url, { ...rest, method });
  if (ip) request.headers.set(PEER, ip);
  const params = paramsOf(route.path, url.pathname);
  // What Elysia does before the handler: JSON, text and form bodies are read (and so consumed); anything else is left on the request.
  const ct = request.headers.get('content-type') ?? '';
  let body: unknown;
  let rawBody: Uint8Array | undefined;
  if (route.rawBody) rawBody = new Uint8Array(await request.arrayBuffer());     // rawBody: true: arra reads nothing first and hands over the bytes
  else if (method !== 'GET' && /json|text\/plain|x-www-form-urlencoded/.test(ct)) {
    const text = await request.text();
    body = !text ? undefined : ct.includes('json') ? JSON.parse(text) : ct.includes('x-www') ? Object.fromEntries(new URLSearchParams(text)) : text;
  }
  const ctx: Ctx = { request, params, query: query ?? Object.fromEntries(url.searchParams), body, ...(rawBody && { rawBody }), host: ('host' in init ? host : makeHost().host) as never };
  return (plugin as any)[route.handler]({ source: 'api', plugin: manifest.name, ...ctx }) as Promise<Response> | Response;
}

const parts = (p: string) => p.replace(/^\/+|\/+$/g, '').split('/');
function matches(pattern: string, pathname: string): boolean {
  const [a, b] = [parts(pattern), parts(pathname)];
  return a.length === b.length && a.every((s, i) => s.startsWith(':') || s === b[i]);
}
function paramsOf(pattern: string, pathname: string): Record<string, string> {
  const b = parts(pathname);
  return Object.fromEntries(parts(pattern).flatMap((s, i) => (s.startsWith(':') ? [[s.slice(1), b[i]]] : [])));
}

export const post = (body: unknown, headers: Record<string, string> = {}) =>
  ({ headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
