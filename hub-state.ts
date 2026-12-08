// The small JSON files a hub keeps in arra's data dir, next to oracle.db. A copy of the parts of core's
// src/arra/state.ts the door reads and writes: the SAME files, in the same format, so the owner side that stays in core
// (invite, revoke, nodes) and this door see one state. Core and plugin run in one process and write synchronously.
//
//   arra.json       this node: name, connected vaults, hub mode (written by `arra init --hub`)
//   hub-state.json  invite code hashes and joined nodes (token hashes only), mode 0600
import fs from 'node:fs';
import path from 'node:path';

export interface VaultRef { name: string; path: string }
export interface ArraConfig { version: 1; name: string; createdAt: string; vaults: VaultRef[]; hub?: { name: string; vault?: string } }
export interface HubInvite {
  codeHash: string; label: string; grant: string; createdAt: string;
  codeExpiresAt: string; usedAt: string | null; usedBy: string | null;
}
export interface HubNode {
  id: string; label: string; url: string | null; tokenHash: string; joinedAt: string; expiresAt: string | null;
  lastSeenAt: string | null; lastIp: string | null; calls: number; status: 'active' | 'revoked'; revokedAt?: string; revokeReason?: string;
}
export interface HubState { invites: HubInvite[]; nodes: HubNode[] }

/** ORACLE_DATA_DIR, else ~/.arra-oracle-v2: the same rule as core's dataDir(). */
export function dataDir(): string {
  const env = process.env.ORACLE_DATA_DIR?.trim();
  if (env) return path.resolve(env);
  const home = process.env.HOME?.trim() || process.env.USERPROFILE?.trim() || '.';
  return path.join(home, '.arra-oracle-v2');
}

export function readJson<T>(file: string, fallback: T, dir = dataDir()): T {
  try { return JSON.parse(fs.readFileSync(path.join(dir, file), 'utf-8')) as T; } catch { return fallback; }
}

/** Write via a temp file and rename, so a crash never leaves half a JSON file. */
export function writeJson(file: string, value: unknown, dir = dataDir(), mode = 0o644): void {
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, file);
  const tmp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { mode });
  fs.renameSync(tmp, target);
  fs.chmodSync(target, mode);
}

export const readConfig = (dir = dataDir()): ArraConfig | null => readJson<ArraConfig | null>('arra.json', null, dir);
export const readHubState = (dir = dataDir()): HubState => readJson<HubState>('hub-state.json', { invites: [], nodes: [] }, dir);
export const writeHubState = (state: HubState, dir = dataDir()): void => writeJson('hub-state.json', state, dir, 0o600);

export function isExpired(expiresAt: string | null | undefined, now = new Date()): boolean {
  return !!expiresAt && Date.parse(expiresAt) <= now.getTime();
}

/** Where the door's snapshots live (core: src/arra/snapshot.ts snapshotDir). */
export const snapshotDir = (dir = dataDir()): string => path.join(dir, 'snapshots');
