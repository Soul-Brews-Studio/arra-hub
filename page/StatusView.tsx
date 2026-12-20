import { EmptyState } from '@arra/ui';
import type { ArraStatus, PublicHub } from './api';
import { maskUrl, shortSha } from './format';
import { Card, Stat } from './ui';

export function StatusView({ status, publicHub }: { status: ArraStatus | null; publicHub: PublicHub | null }) {
  if (!status) {
    return (
      <Card title="Hub (public card)">
        {publicHub ? (
          <div className="hub:grid hub:grid-cols-1 hub:gap-4 hub:sm:grid-cols-3">
            <Stat label="hub" value={publicHub.hub} />
            <Stat label="active nodes" value={publicHub.nodes} />
            <Stat label="vault commit" value={shortSha(publicHub.sha)} />
          </div>
        ) : <EmptyState title="This server is not a hub, or the hub card is not reachable from here." />}
        <p className="hub:mt-4 hub:text-xs hub:text-text-muted">You are viewing from another machine: nodes, search, invite and revoke are owner only.</p>
      </Card>
    );
  }
  const sources = Object.entries(status.docs.bySource).sort((a, b) => b[1] - a[1]);
  return (
    <div className="hub:space-y-4">
      <div className="hub:grid hub:grid-cols-2 hub:gap-4 hub:lg:grid-cols-4">
        <Stat label="hub" value={status.hub?.name ?? 'hub:-'} hint={status.hub ? 'serving /api/federation' : 'not a hub'} />
        <Stat label="active nodes" value={status.hub?.nodes ?? 0} />
        <Stat label="open invites" value={status.hub?.invitesOpen ?? 0} hint="codes last 10 minutes" />
        <Stat label="documents" value={status.docs.total} />
      </div>
      <div className="hub:grid hub:grid-cols-1 hub:gap-4 hub:lg:grid-cols-2">
        <Card title="Documents by source">
          <ul className="hub:space-y-2 hub:font-mono hub:text-sm">
            {sources.length === 0 && <li className="hub:text-text-muted">no documents yet</li>}
            {sources.map(([source, n]) => (
              <li key={source} className="hub:flex hub:justify-between hub:gap-4">
                <span className={source === 'self' ? 'hub:text-accent' : 'hub:text-accent2'}>{source}</span>
                <span className="hub:text-text">{n}</span>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Vaults">
          <ul className="hub:space-y-2 hub:text-sm">
            {status.vaults.length === 0 && <li className="hub:text-text-muted">no vault</li>}
            {status.vaults.map((v) => (
              <li key={v.name} className="hub:flex hub:justify-between hub:gap-4 hub:font-mono">
                <span className="hub:text-text">{v.name}</span>
                <span className="hub:text-text-muted">{shortSha(v.sha)}{v.dirty ? ' · dirty' : ''}</span>
              </li>
            ))}
          </ul>
          <div className="hub:mt-4 hub:border-t hub:border-border hub:pt-3 hub:text-xs hub:text-text-muted">
            embedder {status.embedder.provider}{status.embedder.model ? ` · ${status.embedder.model}` : ''} · snapshots {status.snapshots.length}
          </div>
        </Card>
      </div>
      {status.hubs.length > 0 && (
        <Card title="Hubs this machine joined">
          <ul className="hub:space-y-1 hub:font-mono hub:text-sm hub:text-text">
            {status.hubs.map((h) => <li key={h.name}>hub:{h.name} · {maskUrl(h.url)} · last sync {h.lastSyncAt ?? 'never'}</li>)}
          </ul>
        </Card>
      )}
    </div>
  );
}
