// The private-address check, the part of the door that is a security boundary. A fixed table (always run) and the same
// table through core's own functions (when ARRA_CORE is found): the plugin and core must agree on every address.
import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { bearerToken, isLoopback, isPrivateIp, isPrivateRequest, peerIp, PEER_IP_HEADER } from '../hub-net.ts';
import { CORE, hasCore } from './helpers.ts';

const PRIVATE = ['127.0.0.1', '127.255.255.255', '::1', '::ffff:127.0.0.1', '10.0.0.1', '10.255.255.255', '172.16.0.1', '172.31.255.255', '192.168.0.1', '192.168.255.255',
  '100.64.0.0', '100.64.0.1', '100.100.100.100', '100.127.255.255', 'fd7a:115c:a1e0::1', 'FD7A:115C:A1E0:ab12::2', '::ffff:10.1.2.3', '::ffff:192.168.1.5'];
const PUBLIC = ['8.8.8.8', '1.1.1.1', '172.15.255.255', '172.32.0.0', '100.63.255.255', '100.128.0.0', '192.167.255.255', '192.169.0.1', '11.0.0.1', '9.255.255.255',
  '169.254.1.1', '0.0.0.0', '255.255.255.255', '2001:db8::1', 'fe80::1', 'fd7a:115c:a1e1::1', 'fd00::1', '::', '::ffff:8.8.8.8',
  '10.0.0', '10.0.0.0.1', '10.0.0.256', '010.0.0.1x', '10.0.0.-1', ' 10.0.0.1', 'localhost', '', 'not an ip', '100.64.0.1/10', '127.0.0.1:80'];

describe('isPrivateIp', () => {
  test.each(PRIVATE)('%s is private', (ip) => expect(isPrivateIp(ip)).toBe(true));
  test.each(PUBLIC)('%s is refused', (ip) => expect(isPrivateIp(ip)).toBe(false));
  test('null and undefined are refused (a request with no address is handled by isPrivateRequest, not here)', () => {
    expect([isPrivateIp(null), isPrivateIp(undefined)]).toEqual([false, false]);
  });
  test('isLoopback is 127/8 and ::1 only', () => {
    expect(['127.0.0.1', '127.9.9.9', '::1', '::ffff:127.0.0.1'].map(isLoopback)).toEqual([true, true, true, true]);
    expect(['10.0.0.1', '100.64.0.1', '8.8.8.8', '', null].map((v) => isLoopback(v as string))).toEqual([false, false, false, false, false]);
  });
});

describe('isPrivateRequest and peerIp', () => {
  const req = (ip?: string, headers: Record<string, string> = {}) => new Request('http://local/x', { headers: { ...(ip === undefined ? {} : { [PEER_IP_HEADER]: ip }), ...headers } });
  test('a stamped private address passes, a stamped public one does not', () => {
    expect([isPrivateRequest(req('100.64.1.2')), isPrivateRequest(req('8.8.8.8')), isPrivateRequest(req('2001:db8::1'))]).toEqual([true, false, false]);
  });
  test('no stamp means the request never came through the socket: local, as in core', () => {
    expect([peerIp(req()), isPrivateRequest(req())]).toEqual([null, true]);
  });
  test('an empty stamp (the socket gave no address) reads as no stamp, as in core', () => {
    expect([peerIp(req('')), peerIp(req('  ')), isPrivateRequest(req(''))]).toEqual([null, null, true]);
  });
  test('the stamp is trimmed', () => expect(peerIp(req(' 8.8.8.8 '))).toBe('8.8.8.8'));
  test('bearerToken: Bearer, any case, trimmed; anything else is null', () => {
    const t = (v?: string) => bearerToken(new Request('http://local/x', v === undefined ? {} : { headers: { authorization: v } }));
    expect([t('Bearer abc'), t('bearer abc'), t('BEARER   abc  ')]).toEqual(['abc', 'abc', 'abc']);
    expect([t('Basic abc'), t('Bearer'), t('abc'), t('')]).toEqual([null, null, null, null]);
    expect(t()).toBeNull();
  });
});

describe.skipIf(!hasCore)('the same answers as core\'s src/arra/net.ts and guard.ts', () => {
  test('every address in the tables', async () => {
    const [net, guard] = await Promise.all([import(join(CORE, 'src/arra/net.ts')), import(join(CORE, 'src/routes/arra/guard.ts'))]);
    for (const ip of [...PRIVATE, ...PUBLIC, null]) {
      expect([ip, isPrivateIp(ip)]).toEqual([ip, net.isPrivateIp(ip)]);
      expect([ip, isLoopback(ip)]).toEqual([ip, net.isLoopback(ip)]);
      const r = new Request('http://local/x'); if (ip !== null) r.headers.set(net.PEER_IP_HEADER, ip);
      expect([ip, isPrivateRequest(r)]).toEqual([ip, guard.isPrivateRequest(r)]);
      expect([ip, peerIp(r)]).toEqual([ip, net.peerIp(r)]);
    }
    expect(PEER_IP_HEADER).toBe(net.PEER_IP_HEADER);
    for (const v of ['Bearer abc', 'bearer  x y', 'Bearer', 'Basic z', '', 'Bearer  ']) {
      const r = new Request('http://local/x', { headers: { authorization: v } });
      expect([v, bearerToken(r)]).toEqual([v, guard.bearerToken(r)]);
    }
  });
});
