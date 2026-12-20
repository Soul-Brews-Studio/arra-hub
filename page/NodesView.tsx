import { EmptyState, UI } from '@arra/ui';
import { useState } from 'react';
import type { HubApi, HubNodeRow, InviteRow } from './api';
import { ago, maskIp, stateTone } from './format';
import { Badge, Card, ErrorLine } from './ui';

interface Props { api: HubApi; nodes: HubNodeRow[]; invites: InviteRow[]; onChange: () => void; showIps: boolean }

export function NodesView({ api, nodes, invites, onChange, showIps }: Props) {
  const [revoking, setRevoking] = useState<string | null>(null);
  const [why, setWhy] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ip = (v: string | null) => (showIps ? v ?? '-' : maskIp(v));

  async function revoke(id: string) {
    setBusy(true); setError(null);
    try { await api.revoke(id, why.trim() || 'revoked from the hub UI'); setRevoking(null); setWhy(''); onChange(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  const expiry = (n: HubNodeRow) => (n.state === 'revoked' ? `revoked ${ago(n.revokedAt)}` : n.expiresAt ? n.left : 'forever');
  const revokeControls = (n: HubNodeRow) => (
    <>
      {n.state !== 'revoked' && revoking !== n.id && <button className={UI.btnDanger} onClick={() => { setRevoking(n.id); setError(null); }}>Revoke</button>}
      {revoking === n.id && (
        <div className="hub:flex hub:flex-wrap hub:gap-2 hub:sm:justify-end">
          <input className={`${UI.input} hub:sm:w-48`} placeholder="why (RETIRED.md row)" value={why} onChange={(e) => setWhy(e.target.value)} />
          <button className={UI.btnDanger} disabled={busy} onClick={() => revoke(n.id)}>Confirm revoke</button>
          <button className={UI.btn} onClick={() => setRevoking(null)}>Cancel</button>
        </div>
      )}
    </>
  );

  return (
    <div className="hub:space-y-4">
      <Card title={`Nodes (${nodes.length})`} right={<button className={UI.btn} onClick={onChange}>Refresh</button>}>
        {nodes.length === 0 && <EmptyState title="No node has joined yet." >Make an invite.</EmptyState>}
        {nodes.length > 0 && <ul className="hub:grid hub:gap-4 hub:sm:hidden" aria-label="nodes">
          {nodes.map((n) => (
            <li key={n.id} data-node-card={n.id} className="hub:rounded-xl hub:border hub:border-border hub:bg-bg-card hub:p-4 hub:text-sm">
              <div className="hub:flex hub:items-start hub:justify-between hub:gap-3">
                <div className="hub:min-w-0"><div className="hub:break-words hub:text-text">{n.label}</div><div className="hub:break-all hub:font-mono hub:text-xs hub:text-text-muted">{n.id}</div></div>
                <Badge tone={stateTone(n.state)}>{n.state}</Badge>
              </div>
              <dl className="hub:mt-3 hub:grid hub:grid-cols-2 hub:gap-x-4 hub:gap-y-2">
                <div><dt className="hub:text-xs hub:text-text-muted">expires</dt><dd className="hub:font-mono hub:text-xs hub:text-text">{expiry(n)}</dd></div>
                <div><dt className="hub:text-xs hub:text-text-muted">last seen</dt><dd className="hub:text-text">{ago(n.lastSeenAt)}</dd></div>
                <div><dt className="hub:text-xs hub:text-text-muted">from</dt><dd className="hub:break-all hub:font-mono hub:text-xs hub:text-text-muted">{ip(n.lastIp)}</dd></div>
                <div><dt className="hub:text-xs hub:text-text-muted">calls</dt><dd className="hub:font-mono hub:text-text">{n.calls}</dd></div>
              </dl>
              <div className="hub:mt-3">{revokeControls(n)}</div>
            </li>
          ))}
        </ul>}
        <div className="hub:hidden hub:overflow-x-auto hub:sm:block">
          <table className="hub:w-full hub:text-left hub:text-sm">
            <thead className="hub:text-xs hub:uppercase hub:tracking-wider hub:text-text-muted">
              <tr><th className="hub:py-2 hub:pr-4">node</th><th className="hub:pr-4">state</th><th className="hub:pr-4">expires</th><th className="hub:pr-4">last seen</th><th className="hub:pr-4">from</th><th className="hub:pr-4">calls</th><th /></tr>
            </thead>
            <tbody className="hub:divide-y hub:divide-border">
              {nodes.map((n) => (
                <tr key={n.id} data-node={n.id} className="hub:align-top">
                  <td className="hub:py-2 hub:pr-4"><div className="hub:text-text">{n.label}</div><div className="hub:font-mono hub:text-xs hub:text-text-muted">{n.id}</div></td>
                  <td className="hub:pr-4 hub:pt-2"><Badge tone={stateTone(n.state)}>{n.state}</Badge></td>
                  <td className="hub:pr-4 hub:pt-2 hub:font-mono hub:text-xs hub:text-text">{expiry(n)}</td>
                  <td className="hub:pr-4 hub:pt-2 hub:text-text">{ago(n.lastSeenAt)}</td>
                  <td className="hub:pr-4 hub:pt-2 hub:font-mono hub:text-xs hub:text-text-muted">{ip(n.lastIp)}</td>
                  <td className="hub:pr-4 hub:pt-2 hub:font-mono hub:text-text">{n.calls}</td>
                  <td className="hub:pt-1 hub:text-right">
                    {revokeControls(n)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ErrorLine error={error} />
        <p className="hub:mt-3 hub:text-xs hub:text-text-muted">Revoke stops the token at once and writes a RETIRED.md row in the hub vault. Nothing is deleted.</p>
      </Card>
      <Card title={`Invites (${invites.length})`}>
        <ul className="hub:space-y-1 hub:text-sm">
          {invites.length === 0 && <li className="hub:text-text-muted">none</li>}
          {invites.slice().reverse().map((i) => (
            <li key={i.createdAt} className="hub:flex hub:flex-wrap hub:gap-3 hub:font-mono hub:text-xs hub:text-text">
              <Badge tone={stateTone(i.state)}>{i.state}</Badge>
              <span>{i.label}</span><span className="hub:text-text-muted">--for {i.grant}</span>
              <span className="hub:text-text-muted">{i.usedBy ? `→ ${i.usedBy}` : `made ${ago(i.createdAt)}`}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
