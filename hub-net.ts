// Who is calling: the peer address arra stamps on every request, and whether it is private. A copy of core's
// src/arra/net.ts (isLoopback, isPrivateIp, peerIp) and the two helpers of src/routes/arra/guard.ts the door uses
// (isPrivateRequest, bearerToken). tests/net.test.ts compares every one with core's own on a table of addresses.
// The address comes from the socket: arra overwrites this header on every request (src/server.ts stampPeerIp), so a
// client cannot set it. A request that never came through the socket has no header and counts as local, as in core.

export const PEER_IP_HEADER = 'x-arra-peer-ip';

function ipv4Parts(ip: string): number[] | null {
  const v4 = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  const parts = v4.split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN));
  return nums.every((n) => n >= 0 && n <= 255) ? nums : null;
}

/** 127.0.0.0/8 and ::1. */
export function isLoopback(ip: string | null | undefined): boolean {
  if (!ip) return false;
  if (ip === '::1') return true;
  const v4 = ipv4Parts(ip);
  return !!v4 && v4[0] === 127;
}

/** Loopback, RFC 1918 LAN, the tailscale CGNAT range (a /10 starting at 100.64) and the tailscale IPv6 ULA range. Everything else is refused. */
export function isPrivateIp(ip: string | null | undefined): boolean {
  if (!ip) return false;
  if (isLoopback(ip)) return true;
  const v4 = ipv4Parts(ip);
  if (v4) {
    const [a, b] = v4;
    if (a === 10) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  return ip.toLowerCase().startsWith('fd7a:115c:a1e0:');
}

/** The socket address arra stamped; null when the request did not come through the server's socket. */
export function peerIp(request: Request): string | null {
  return request.headers.get(PEER_IP_HEADER)?.trim() || null;
}

export function isPrivateRequest(request: Request): boolean {
  const ip = peerIp(request);
  return ip === null || isPrivateIp(ip);
}

export function bearerToken(request: Request): string | null {
  const auth = request.headers.get('authorization') ?? '';
  return auth.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() || null;
}
