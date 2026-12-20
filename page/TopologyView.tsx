/**
 * Topology tab (#3110): the live shape of the hub, refreshed every 5 s.
 * Owner: vault, hub, every node box (click to revoke), strangers, Ossie exit.
 * Visitor: only the public hub card; the server answers 403 for the rest.
 */

import { useCallback, useEffect, useState } from 'react';
import { EmptyState, UI } from '@arra/ui';
import type { HubApi, PublicHub } from './api';
import { ago, maskIp, shortSha } from './format';
import { topologyApi as defaultTopologyApi, type Topology, type TopologyApi } from './topology-api';
import { TopologyCanvas } from './TopologyCanvas';
import { TopologyStack } from './TopologyStack';
import { TopologyLegend } from './TopologyLegend';
import { statusLine } from './topology-words';
import { Card, ErrorLine, Stat } from './ui';

export const REFRESH_MS = 5000;

interface Props {
  api: HubApi; owner: boolean | null; publicHub: PublicHub | null; showIps: boolean;
  topoApi?: TopologyApi; initial?: Topology | null; auto?: boolean; onChange?: () => void;
}

export function TopologyView({ api, owner, publicHub, showIps, topoApi = defaultTopologyApi, initial = null, auto = true, onChange }: Props) {
  const [t, setT] = useState<Topology | null>(initial);
  const [pub, setPub] = useState<PublicHub | null>(publicHub);
  const [live, setLive] = useState(auto);
  const [picked, setPicked] = useState<string | null>(null);
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      if (owner) setT(await topoApi.topology());
      else setPub(await api.publicHub());
      setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }, [api, owner, topoApi]);

  useEffect(() => { if (owner !== null && !initial) void load(); }, [load, owner, initial]);
  useEffect(() => {
    if (!live || owner === null) return;
    const id = setInterval(() => { void load(); }, REFRESH_MS);
    return () => clearInterval(id);
  }, [live, load, owner]);

  const node = t?.nodes.find((n) => n.id === picked) ?? null;
  async function revoke(id: string) {
    setBusy(true); setError(null);
    try { await api.revoke(id, why.trim() || 'revoked from the hub Topology view'); setWhy(''); await load(); onChange?.(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  const pick = (id: string) => { setPicked(id === picked ? null : id); setError(null); };

  const toolbar = (
    <div className="hub:flex hub:flex-wrap hub:items-center hub:gap-3 hub:text-sm hub:text-text-muted">
      <span data-testid="updated">{owner ? (t ? `updated ${ago(t.at)}` : 'loading…') : 'public card'}</span>
      <label className="hub:flex hub:items-center hub:gap-2 hub:py-2"><input type="checkbox" className={UI.checkbox} checked={live} onChange={(e) => setLive(e.target.checked)} /> refresh every 5s</label>
      <button className={UI.btn} onClick={() => void load()}>Refresh</button>
    </div>
  );

  if (owner === false) {
    return (
      <Card title="Topology (public card)" right={toolbar}>
        {pub ? (
          <div className="hub:grid hub:grid-cols-1 hub:gap-4 hub:sm:grid-cols-3">
            <Stat label="hub" value={`hub:${pub.hub}`} />
            <Stat label="vault commit" value={shortSha(pub.sha)} />
            <Stat label="active nodes" value={pub.nodes} />
          </div>
        ) : <EmptyState title="The hub card is not reachable from here." />}
        <p data-testid="visitor-note" className="hub:mt-4 hub:text-xs hub:text-text-muted">
          You are on another machine, so you see the public card only. Machine details, refusals, the Ossie status and revoke are shown on the hub machine itself.
        </p>
        <ErrorLine error={error} />
      </Card>
    );
  }

  return (
    <div className="hub:min-w-0 hub:space-y-4">
      <Card title="Topology" right={toolbar}>
        {t ? <>
          <div className="hub:sm:hidden"><TopologyStack t={t} selected={picked} onPick={pick} /></div>
          <div className="hub:hidden hub:overflow-x-auto hub:sm:block"><div className="hub:min-w-[880px]"><TopologyCanvas t={t} selected={picked} onPick={pick} /></div></div>
        </> : <EmptyState title="loading…" />}
        <TopologyLegend />
        <ErrorLine error={error} />
      </Card>
      {node && (
        <Card title={`Node ${node.label}`}>
          <div data-testid="node-panel" className="hub:space-y-3 hub:text-sm">
            <dl className="hub:grid hub:grid-cols-2 hub:gap-x-6 hub:gap-y-1 hub:text-text hub:md:grid-cols-4">
              {[
                ['status', statusLine(node)],
                ['last seen', ago(node.lastSeenAt)],
                ['calls', String(node.calls)],
                ['turned away', node.refused.count ? `${node.refused.count} (HTTP 403)` : 'never'],
                ['joined', ago(node.joinedAt)],
                ['address', showIps ? node.lastIp ?? '-' : maskIp(node.lastIp)],
                ['node id', node.id],
              ].map(([k, v]) => <div key={k}><dt className="hub:text-xs hub:text-text-muted">{k}</dt><dd className="hub:break-all hub:font-mono">{v}</dd></div>)}
            </dl>
            {node.state === 'revoked'
              ? <p className="hub:text-err-text">Revoked {ago(node.revokedAt)}: {node.revokeReason}</p>
              : (
                <div className="hub:flex hub:flex-wrap hub:items-center hub:gap-3">
                  <input className={`${UI.input} hub:w-72!`} placeholder="why (goes into RETIRED.md)" value={why} onChange={(e) => setWhy(e.target.value)} />
                  <button className={UI.btnDanger} disabled={busy} onClick={() => revoke(node.id)}>Revoke {node.label}</button>
                </div>
              )}
          </div>
        </Card>
      )}
    </div>
  );
}
