import { useState } from 'react';
import type { HubApi, NewInvite } from './api';
import { GRANTS, type Grant } from './format';
import { UI } from '@arra/ui';
import { Card, ErrorLine, ghost, primary } from './ui';

export function InviteView({ api, onChange }: { api: HubApi; onChange: () => void }) {
  const [grant, setGrant] = useState<Grant>('1h');
  const [label, setLabel] = useState('');
  const [invite, setInvite] = useState<NewInvite | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function make() {
    setBusy(true); setError(null);
    try { setInvite((await api.invite(grant, label.trim() || 'node')).invite); onChange(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  const hubUrl = typeof location === 'undefined' ? 'http://<hub>:<port>' : `http://<this hub's tailnet name>:${location.port || 80}`;
  return (
    <div className="hub:space-y-5">
      <Card title="Invite a node">
        <div className="hub:flex hub:flex-wrap hub:items-end hub:gap-4">
          <label className="hub:text-sm hub:text-text-muted">label
            <input className={`${UI.input} hub:mt-1 hub:block hub:w-56!`} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="node" />
          </label>
          <fieldset className="hub:text-sm hub:text-text-muted">
            <legend>the node lasts (--for)</legend>
            <div className="hub:mt-1 hub:flex hub:gap-1">
              {GRANTS.map((g) => (
                <button key={g} type="button" aria-pressed={grant === g} onClick={() => setGrant(g)}
                  className={grant === g ? primary : ghost}>{g}</button>
              ))}
            </div>
          </fieldset>
          <button className={UI.btnPrimary} disabled={busy} onClick={make}>{busy ? 'Making…' : 'Make invite code'}</button>
        </div>
        <ErrorLine error={error} />
        <p className="hub:mt-3 hub:text-xs hub:text-text-muted">The code works once, for 10 minutes. The hub keeps only its sha256 hash.</p>
      </Card>
      {invite && (
        <Card title="Give this to the node">
          <div data-testid="invite-code" className="hub:font-mono hub:text-3xl hub:tracking-widest hub:text-ok-text">{invite.code}</div>
          <div className="hub:mt-2 hub:text-sm hub:text-text-muted">label {invite.label} · node lasts {invite.grant} · code expires {new Date(invite.codeExpiresAt).toLocaleTimeString()}</div>
          <pre className="hub:mt-4 hub:overflow-x-auto hub:rounded-xl hub:bg-field hub:p-3 hub:font-mono hub:text-sm hub:text-text">arra join {hubUrl} --code {invite.code}</pre>
          <button className={`${UI.btn} hub:mt-3`} onClick={() => navigator.clipboard?.writeText(invite.code)}>Copy code</button>
        </Card>
      )}
    </div>
  );
}
