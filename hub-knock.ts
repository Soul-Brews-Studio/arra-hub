// Who knocked on the door and was turned away, since this server started: a copy of core's src/arra/door-log.ts (in memory
// on purpose: a live gauge, not an audit log, and a stranger hammering the door must not turn into disk writes). Core's
// Topology view reads ITS copy, so every knock is also announced as the event `hub:knock` { kind, nodeId, at }; core
// listens and counts (PHASE-B.md). An announcement that fails never changes the answer.
export interface Knock { count: number; lastAt: string | null }
export type KnockKind = 'stranger' | 'outside' | 'refused';
export interface Announcer { events?: { emit?: (topic: string, payload?: unknown) => Promise<number> } }

const empty = (): Knock => ({ count: 0, lastAt: null });
let log = { since: new Date().toISOString(), strangers: empty(), outside: empty(), refused: {} as Record<string, Knock> };

function bump(k: Knock, now: Date) { k.count += 1; k.lastAt = now.toISOString(); }

export function recordKnock(kind: KnockKind, nodeId?: string, host?: Announcer, now = new Date()): void {
  if (kind === 'stranger') bump(log.strangers, now);
  else if (kind === 'outside') bump(log.outside, now);
  else if (nodeId) bump(log.refused[nodeId] ??= empty(), now);
  try { void host?.events?.emit?.('hub:knock', { kind, nodeId: nodeId ?? null, at: now.toISOString() })?.catch(() => 0); } catch { /* the answer does not depend on it */ }
}

export function doorLog() {
  return { since: log.since, strangers: { ...log.strangers }, outside: { ...log.outside }, refused: structuredClone(log.refused) };
}

/** Tests only. */
export function resetDoorLog(now = new Date()) {
  log = { since: now.toISOString(), strangers: empty(), outside: empty(), refused: {} };
}
