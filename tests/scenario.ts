// One story played against a hub, the same requests for core's door and for this plugin: public and private callers, a
// stranger, an invite, a join, a share, a sync, a search, a read, snapshots, a revoke, an expiry. scripts/record-golden.test.ts
// plays it on core and writes tests/golden/door.json; tests/wire.test.ts plays it on the plugin and compares row by row.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { World } from './world.ts';

export interface Row { name: string; method: string; path: string; status: number; headers: Record<string, string>; text: string }
const VOLATILE = new Set(['date', 'x-request-id', 'x-correlation-id', 'content-length', 'server-timing', 'x-response-time', 'x-sandbox-label']);
const J = { 'content-type': 'application/json' };
const PRIV = '100.64.0.7';

/** Random parts of an answer made constant, so a recording and a later run compare. */
export function norm(text: string): string {
  return text
    .replace(/arra_node_[A-Za-z0-9_-]+/g, '<token>')
    .replace(/\b[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}\b/g, '<code>')
    .replace(/\b(node-[a-z]|guest|laptop)-[0-9a-f]{4}\b/g, '$1-<n>')
    .replace(/\b[0-9a-f]{40}\b/g, '<sha>')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<uuid>')
    .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, '<time>')
    .replace(/(shared\/|shared%2F)\d{4}-\d\d-\d\d_/g, '$1<date>_')
    .replace(/\/[^"\s]*arra-hub-test-[A-Za-z0-9]+/g, '<tmp>');
}

const sha256 = (b: ArrayBuffer | Uint8Array) => createHash('sha256').update(new Uint8Array(b as ArrayBuffer)).digest('hex');
/** Every byte value, so a body that is decoded as text on the way in or out cannot match. */
export const BLOB = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 7 + 13) % 256);

export async function play(w: World): Promise<Row[]> {
  const rows: Row[] = [];
  let token = ''; let code = ''; let nodeId = ''; let docId = '';
  const go = async (name: string, method: string, path: string, init: { headers?: Record<string, string>; body?: BodyInit; ip?: string; owner?: boolean; binary?: boolean } = {}) => {
    const res = await (init.owner ? w.owner : w.door)(method, path, init);
    const headers = Object.fromEntries([...res.headers.entries()].filter(([k]) => !VOLATILE.has(k)).sort(([a], [b]) => a.localeCompare(b)));
    const raw = new Uint8Array(await res.arrayBuffer());
    const text = init.binary ? `${raw.length} bytes sha256:${sha256(raw)}` : norm(new TextDecoder().decode(raw));
    rows.push({ name, method, path, status: res.status, headers, text });
    return { res, raw, json: () => JSON.parse(new TextDecoder().decode(raw)) };
  };
  const auth = (extra: Record<string, string> = {}) => ({ ip: PRIV, headers: { authorization: `Bearer ${token}`, ...extra } });
  const door = '/api/federation';

  // 1. the address: every door from a public caller, then the edges of the private ranges
  for (const [name, method, p, body] of [['hub', 'GET', '/hub'], ['join', 'POST', '/join', '{"code":"X"}'], ['join bad body', 'POST', '/join', '{}'], ['share', 'POST', '/share', '{"text":"a"}'], ['vault', 'GET', '/vault'],
    ['search', 'GET', '/search?q=a'], ['doc', 'GET', '/doc/x'], ['snapshots', 'GET', '/snapshots'], ['snapshot get', 'GET', '/snapshots/lancedb-m-abcdef0.tar.zst'], ['snapshot put', 'PUT', '/snapshots/lancedb-m-abcdef0.tar.zst', 'x']] as const) {
    await go(`public: ${name}`, method, door + p, { ip: '8.8.8.8', headers: body && body.startsWith('{') ? J : undefined, body });
  }
  for (const ip of ['172.32.0.1', '100.128.0.1', '100.63.255.255', '2001:db8::1', '::ffff:8.8.8.8']) await go(`public edge ${ip}`, 'GET', `${door}/hub`, { ip });
  for (const ip of ['172.16.0.9', '100.64.0.1', '100.127.255.255', '192.168.1.5', '10.1.2.3', 'fd7a:115c:a1e0::1', '::1', '127.0.0.1']) await go(`private edge ${ip}`, 'GET', `${door}/hub`, { ip });
  await go('no address at all (in-process)', 'GET', `${door}/hub`);
  await go('spoofed stamp is just the stamp', 'GET', `${door}/hub`, { ip: '8.8.8.8', headers: { 'x-forwarded-for': '100.64.0.1' } });

  // 2. a stranger on a private address: no token, a wrong token, a bad code
  for (const [name, method, p] of [['vault', 'GET', '/vault'], ['search', 'GET', '/search?q=a'], ['doc', 'GET', '/doc/x'], ['snapshots', 'GET', '/snapshots'], ['snapshot get', 'GET', '/snapshots/lancedb-m-abcdef0.tar.zst']] as const) {
    await go(`no token: ${name}`, method, door + p, { ip: PRIV });
    await go(`wrong token: ${name}`, method, door + p, { ip: PRIV, headers: { authorization: 'Bearer arra_node_nope' } });
  }
  await go('no token: share', 'POST', `${door}/share`, { ip: PRIV, headers: J, body: '{"text":"a"}' });
  await go('no token: snapshot put', 'PUT', `${door}/snapshots/lancedb-m-abcdef0.tar.zst`, { ip: PRIV, body: 'abc' });
  await go('basic auth is no token', 'GET', `${door}/vault`, { ip: PRIV, headers: { authorization: 'Basic abc' } });
  await go('hub before any node', 'GET', `${door}/hub`, { ip: PRIV });
  await go('join: unknown code', 'POST', `${door}/join`, { ip: PRIV, headers: J, body: '{"code":"AAAA-BBBB-CCCC"}' });
  for (const [name, body] of [['no body', undefined], ['empty object', '{}'], ['code number', '{"code":5}'], ['label number', '{"code":"x","label":5}'], ['not json', 'nope'], ['array', '[1]']] as const) {
    await go(`join 422: ${name}`, 'POST', `${door}/join`, { ip: PRIV, headers: name === 'not json' ? { 'content-type': 'text/plain' } : J, body });
  }

  // 3. invite (owner side, stays in core) -> join -> the code is spent
  code = (await go('owner: invite', 'POST', '/api/arra/hub/invite', { owner: true, headers: J, body: '{"for":"7d","label":"node-a"}' })).json().invite.code;
  const joined = (await go('join', 'POST', `${door}/join`, { ip: PRIV, headers: J, body: JSON.stringify({ code: code.toLowerCase(), url: 'http://node-a.example.test' }) })).json();
  token = joined.token; nodeId = joined.nodeId;
  await go('join again: code already used', 'POST', `${door}/join`, { ip: PRIV, headers: J, body: JSON.stringify({ code }) });
  await go('hub with one node', 'GET', `${door}/hub`, { ip: PRIV });
  await go('owner: nodes', 'GET', '/api/arra/hub/nodes', { owner: true });

  // 4. share -> vault -> sync
  await go('vault', 'GET', `${door}/vault`, auth());
  await go('share a note', 'POST', `${door}/share`, { ...auth(J), body: JSON.stringify({ title: 'Wedging clay', text: '# Wedging clay\nRam-head wedging removes air pockets.', concepts: ['clay', 'wedging'] }) });
  await go('share the same note again', 'POST', `${door}/share`, { ...auth(J), body: JSON.stringify({ title: 'Wedging clay', text: '# Wedging clay\nRam-head wedging removes air pockets.', concepts: ['clay', 'wedging'] }) });
  await go('share Thai, no title', 'POST', `${door}/share`, { ...auth(J), body: JSON.stringify({ text: '# การนวดดิน\nนวดดินให้เนียนก่อนปั้น ภาษาไทย ทดสอบ' }) });
  for (const [name, body] of [['empty text', '{"text":""}'], ['no text', '{}'], ['text number', '{"text":5}'], ['concepts not strings', '{"text":"a","concepts":[1]}'], ['title number', '{"text":"a","title":3}'], ['no body', undefined]] as const) {
    await go(`share 422: ${name}`, 'POST', `${door}/share`, { ...auth(J), body });
  }
  await w.settle();   // core's listener indexes a shared note after its 300 ms debounce; the story does not wait on a clock
  await go('vault after share', 'GET', `${door}/vault`, auth());

  // 5. search and read: shared rows only
  w.addPrivate('private-doc-1', 'wedging secret private notes never leave this machine');
  const found = (await go('search wedging', 'GET', `${door}/search?q=wedging`, auth())).json();
  docId = found.groups?.[0]?.results?.[0]?.id ?? 'missing';
  for (const q of ['clay', 'Wedging%20clay', '%E0%B8%A0%E0%B8%B2%E0%B8%A9%E0%B8%B2%E0%B9%84%E0%B8%97%E0%B8%A2', '%E0%B8%99%E0%B8%A7%E0%B8%94%E0%B8%94%E0%B8%B4%E0%B8%99', 'self:wedging', 'shared:clay', 'secret', '!!!', 'nonexistentterm', 'a.b:c(d)']) {
    await go(`search ${q}`, 'GET', `${door}/search?q=${q}`, auth());
  }
  for (const [name, p] of [['limit=1', '?q=wedging&limit=1'], ['limit=0', '?q=wedging&limit=0'], ['limit=abc', '?q=wedging&limit=abc'], ['limit=-1', '?q=wedging&limit=-1'], ['no q', ''], ['empty q', '?q='], ['blank q', '?q=%20%20']] as const) {
    await go(`search ${name}`, 'GET', `${door}/search${p}`, auth());
  }
  await go('doc', 'GET', `${door}/doc/${encodeURIComponent(docId)}`, auth());
  await go('doc double-encoded', 'GET', `${door}/doc/${encodeURIComponent(encodeURIComponent(docId))}`, auth());
  await go('doc: a private row is not found', 'GET', `${door}/doc/private-doc-1`, auth());
  await go('doc: no such id', 'GET', `${door}/doc/hub:nope:x.md`, auth());
  await go('doc: no id', 'GET', `${door}/doc/`, auth());

  // 6. snapshots
  const name1 = 'lancedb-test-model-abcdef0123.tar.zst';
  await go('snapshots, none yet', 'GET', `${door}/snapshots`, auth());
  await go('snapshot get, none yet', 'GET', `${door}/snapshots/${name1}`, auth());
  for (const bad of ['evil.tar.zst', '..%2Fx', 'lancedb-X-abcdef0.tar.zst', 'lancedb-m-xyz.tar.zst']) {
    await go(`snapshot put bad name ${bad}`, 'PUT', `${door}/snapshots/${bad}`, { ...auth(), body: 'abc' });
    await go(`snapshot get bad name ${bad}`, 'GET', `${door}/snapshots/${bad}`, auth());
  }
  for (const [label, type] of [['no content-type', undefined], ['application/zstd', 'application/zstd'], ['application/octet-stream', 'application/octet-stream'], ['text/plain', 'text/plain'], ['application/json', 'application/json']] as const) {
    const blob = BLOB(10_000 + label.length);
    await go(`snapshot put ${label}`, 'PUT', `${door}/snapshots/${name1}`, { ...auth(type ? { 'content-type': type } : {}), body: blob });
    await go(`snapshot get after put ${label}`, 'GET', `${door}/snapshots/${name1}`, { ...auth(), binary: true });
  }
  await go('snapshot put empty body', 'PUT', `${door}/snapshots/lancedb-empty-abcdef0.tar.zst`, auth());
  await go('snapshots list', 'GET', `${door}/snapshots`, auth());
  await go('snapshot put over the body limit (64 KB)', 'PUT', `${door}/snapshots/lancedb-big-abcdef0.tar.zst`, { ...auth(), body: BLOB(70 * 1024) });
  await go('snapshot put just under the limit', 'PUT', `${door}/snapshots/lancedb-big-abcdef1.tar.zst`, { ...auth(), body: BLOB(60 * 1024) });
  await go('snapshots list at the end', 'GET', `${door}/snapshots`, auth());

  // 7. the owner revokes; another node's token expires; the old token stops
  await go('owner: revoke', 'POST', '/api/arra/hub/revoke', { owner: true, headers: J, body: JSON.stringify({ id: nodeId, why: 'machine retired' }) });
  for (const [name, method, p] of [['vault', 'GET', '/vault'], ['search', 'GET', '/search?q=clay'], ['snapshots', 'GET', '/snapshots']] as const) await go(`revoked: ${name}`, method, door + p, auth());
  const oldToken = token;
  code = (await go('owner: invite 2', 'POST', '/api/arra/hub/invite', { owner: true, headers: J, body: '{"for":"1h","label":"guest"}' })).json().invite.code;
  token = (await go('join 2', 'POST', `${door}/join`, { ip: PRIV, headers: J, body: JSON.stringify({ code, label: 'Guest' }) })).json().token;
  await go('guest vault', 'GET', `${door}/vault`, auth());
  w.patchState((s) => { s.nodes[s.nodes.length - 1].expiresAt = '2020-01-01T00:00:00.000Z'; });
  await go('expired: vault', 'GET', `${door}/vault`, auth());
  await go('the first token is still refused', 'GET', `${door}/vault`, { ip: PRIV, headers: { authorization: `Bearer ${oldToken}` } });
  await go('hub after: one active node at most', 'GET', `${door}/hub`, { ip: PRIV });

  // 8. around the edges
  await go('unknown path under the prefix', 'GET', `${door}/nonexistent`, { ip: PRIV });
  await go('wrong method: POST /hub', 'POST', `${door}/hub`, { ip: PRIV });
  await go('wrong method: GET /join', 'GET', `${door}/join`, { ip: PRIV });
  await go('wrong method: DELETE /snapshots/x', 'DELETE', `${door}/snapshots/${name1}`, auth());
  await go('versioned path /api/v1/federation/hub', 'GET', '/api/v1/federation/hub', { ip: PRIV });
  await go('the state file is on disk', 'GET', `${door}/hub`, { ip: PRIV });
  rows.push({ name: 'hub-state.json holds no secrets', method: '-', path: '-', status: 0, headers: {}, text: JSON.stringify({ hasToken: /arra_node_/.test(readFileSync(join(w.data, 'hub-state.json'), 'utf8')), hasCode: /[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}/.test(readFileSync(join(w.data, 'hub-state.json'), 'utf8')) }) });
  return rows;
}
