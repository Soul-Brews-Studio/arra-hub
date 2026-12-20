# arra-hub

The hub door of arra as a plugin: the nine routes under `/api/federation/` that other nodes call to join a hub, share notes, sync its vault, search it and move vector snapshots. It was `src/routes/hub` in core. The owner side (`/api/arra/*`: invite, nodes, revoke, status, the `arra` CLI, the `oracle_hub` and `oracle_vault` tools) stays in core. The plugin also carries the Studio Hub page (`/hub`: Status, Topology, Nodes, History, Search, Graph, Ontology, Invite) as a prebuilt React bundle, `hub.page.mjs` and `hub.page.css`, built from `page/`; it still calls core's `/api/arra/*` and `/api/federation/*`.

## Install

```
maw plugin install Soul-Brews-Studio/arra-hub
arra plugin install Soul-Brews-Studio/arra-hub
```

Update: `maw plugin update hub`

No restart: the plugin lands in `~/.arra/plugins/hub` and the routes answer at once. Not installed, or switched off, means every route is a 404: the door is shut. Needs Bun and an arra with plugin SDK 0.2.3 or newer (`rawBody`, and core listening to this plugin's events).

**A hub needs this plugin.** Core no longer has the door (#3140): without it the nine paths answer 404 (`moved to plugin`) and every joined node's `arra sync` fails.

## Quick start

A box becomes a hub with `arra init --hub --name <name> --vault <path>` (core). The owner makes an invite (core), another node joins and shares through the door:

```
arra hub invite --for 1h --label laptop      # on the hub: prints a one-use code (good for 10 minutes)
arra join <hub url> --code <code>            # on the other node
arra share --text "a note" --vault hub:<name> # commit a note into the hub vault
arra sync                                    # pull the hub vault, index it as hub:<name>
```

| route | who | answers |
|---|---|---|
| `GET /api/federation/hub` | private address | `{ ok, hub, sha, nodes }` for `arra discover` |
| `POST /api/federation/join` | private address, one-use code | `{ ok, hub, nodeId, token, expiresAt, grant }` |
| `POST /api/federation/share` | + node token | commits a note into the hub vault: `{ ok, shared }` |
| `GET /api/federation/vault` | + node token | the vault's markdown and commit, for `arra sync` |
| `GET /api/federation/search?q=&limit=` | + node token | shared rows only: ids, titles, scores |
| `GET /api/federation/doc/:id` | + node token | one shared document, never a private row |
| `GET /api/federation/snapshots` | + node token | the snapshots the hub holds |
| `GET` / `PUT /api/federation/snapshots/:file` | + node token | download / upload `lancedb-<model>-<sha>.tar.zst` |

## Configuration

No settings of its own. It reads the data dir core uses (`ORACLE_DATA_DIR`, else `~/.arra-oracle-v2`): `arra.json` (the hub and its vault), `hub-state.json` (invite code hashes and joined nodes, mode 0600), `snapshots/`.

| env | default | what |
|---|---|---|
| `ORACLE_DATA_DIR` | `~/.arra-oracle-v2` | where the three files above live |
| `ARRA_MAX_BODY_KB` | `1024` | arra's body limit; a snapshot upload over it is a 413. **A real snapshot is far over 1 MB: raise it on a hub** |
| `ARRA_REQUEST_TIMEOUT_MS` | `30000` | arra's whole-request cap; a slow upload needs it raised too (the `PUT` route's own handler limit is 120 s) |

## Safety

- **Private addresses only.** Every route checks the peer address arra stamps from the socket (never a header a client sends) and answers 403 `hub door is open to tailnet and LAN addresses only` to anything outside loopback, RFC 1918, the tailscale ranges. The check comes first: before the body, the token or the host. A request that never came through the socket has no address and counts as local, as in core.
- **Node tokens.** Everything but `hub` and `join` needs a live node token (`Authorization: Bearer arra_node_...`): 401 for none or an unknown one, 403 for a revoked or expired node. The hub keeps only hashes.
- **Closed when it cannot run.** Not installed, switched off in the Studio plugin switch (`hub`), a broken `plugin.json` or `index.ts`, a `host.needs` arra does not have, or a host older than SDK 0.2.3: 404, 500 or 503, never an answer from the door. `tests/failclosed.test.ts` runs each on arra's real app.
- **Read-only database.** The plugin reads `oracle_documents` through `host.db` (read-only: SQLite refuses a write) and shows only rows whose origin is `hub:<name>`. It writes no core table.

## Notes

- **Same answers as core.** `tests/golden/door.json` is core's own door answering one story (127 rows); `tests/wire.test.ts` plays it on arra's real app with this plugin in place of the door and compares body, status and content type. The deliberate differences are listed in that file, with reasons: a public caller with a bad body gets 403 here and 422 in core (the address is checked first); two 404 rows now carry core's moved-to-plugin hint; the 422 text is one line instead of TypeBox's long one; the 405 body is the loader's.
- **What a plugin route does not get from arra:** `etag` and `x-api-version` headers (pinned in `tests/wire.test.ts`).
- **Snapshots take any content type.** The `PUT` says `rawBody: true`, so arra hands over the exact bytes (core's `parse: 'none'`): none, `application/octet-stream`, `application/zstd`, `text/plain`, JSON, a form, all stored byte for byte (`tests/snapshots.test.ts`, `tests/wire.test.ts`).
- **A shared note is searchable about 300 ms after `share` answers**, not before: core's listener batches a burst of shares into one sync (core's own route indexed before it answered). `tests/indexing.test.ts`.
- **Indexing a shared note.** `share` commits the note into the hub vault and announces `hub:vault-changed` `{ vault, path, sha, rel, by }`; core listens and indexes it as `hub:<name>` rows (a plugin cannot write a core table). Core's listener is `src/arra/door-listeners.ts`; it trusts only events emitted by a plugin named `hub`, and syncs only a vault the hub is configured with, at core's own path for it. Every refusal is announced as `hub:knock` `{ kind, nodeId, at }` for the Topology counters.
- **Same prefix as arra-federation.** That plugin owns `status`, `capabilities`, `mesh/nodes` and `mesh/nodes/register`; this one owns `hub join share vault search doc snapshots`. `tests/manifest.test.ts` keeps the two sets disjoint.
- **Copies of core code** (`hub-net.ts`, `hub-tokens.ts`, `hub-auth.ts`, `hub-vault.ts`, `hub-fts.ts`, `hub-shared.ts`, `hub-state.ts`, `hub-knock.ts`) are held equal to core's by tests while core still has them (`ARRA_CORE=<checkout>`); `hub-tokens.ts` is byte for byte.

## Development

```
git clone https://github.com/Soul-Brews-Studio/arra-hub && cd arra-hub
just test       # bun test --isolate tests/  (ARRA_CORE=<arra checkout with node_modules> for the comparison with core)
just check      # parse every server file, validate plugin.json
just install    # copy this checkout to ~/.arra/plugins/hub
```

Files stay at 250 lines or fewer. `PHASE-B.md` lists what changed in core when this plugin took the door over. `tests/golden/door.json` is core's own door (recorded from core `fe50c17d`, the last core with it); do NOT re-record it from a core without the door.

Versioning: CalVer `yy.m.d-alpha.HMM`, `just calver` to bump.

## The Hub page

`page/` is the Studio page (copied from arra-oracle-v3 `a3dcb19a`, `frontend/src/hub/` and `frontend/src/pages/Hub.tsx`). It runs on the Studio's own React, router and shared UI (`@arra/ui`); the one thing `@arra/ui` does not lend, `apiUrl`, is `host.api` (`page/host-api.ts`). Every Tailwind utility carries the `hub:` prefix so the sheet cannot restyle the Studio. After a change to `page/` run `just build-page` (needs `ARRA_DIR`, an arra checkout with `node_modules`) and commit both built files: an install runs no build.
