// arra-hub: the hub door, nine routes under /api/federation/ that other nodes call (hub, join, share, vault, search,
// doc/:id, snapshots, snapshots/:file x2). Nothing is exported besides the handlers plugin.json names, and there is NO
// default export: the loader falls back to `default` for a handler it cannot find, and for a door that must be an error.
export { hubInfo, join, share, vault, search, doc } from './hub-door.ts';
export { snapshots, snapshotGet, snapshotPut } from './hub-snapshots.ts';
