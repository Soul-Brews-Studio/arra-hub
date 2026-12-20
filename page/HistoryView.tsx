/**
 * History tab (#3110): time travel through the hub vault. The vault is git, so every shared note and every
 * revoke is a point in time. The rail on the right lists them; click one and the left shows the vault as it
 * was then: its notes (open any, even one retired since) and what has changed between then and now.
 * Read-only: going back never rewrites history.
 */

import { useCallback, useEffect, useState } from 'react';
import { EmptyState, UI } from '@arra/ui';
import { OwnerOnlyError } from './api';
import { historyApi, type FileChange, type History, type HistoryApi, type VaultAt } from './history-api';
import { HistoryTimeline } from './HistoryTimeline';
import { Badge, Card, ErrorLine, OwnerOnly } from './ui';

const TONE: Record<FileChange['status'], 'success' | 'warning' | 'danger' | 'neutral'> = { added: 'success', modified: 'warning', deleted: 'danger', renamed: 'neutral' };
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function HistoryView({ api = historyApi }: { api?: HistoryApi }) {
  const [history, setHistory] = useState<History | null>(null);
  const [sha, setSha] = useState<string | null>(null);
  const [at, setAt] = useState<VaultAt | null>(null);
  const [open, setOpen] = useState<{ path: string; markdown: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ownerOnly, setOwnerOnly] = useState(false);

  const fail = (e: unknown) => (e instanceof OwnerOnlyError ? setOwnerOnly(true) : setError(e instanceof Error ? e.message : String(e)));
  useEffect(() => { api.history().then((h) => { setHistory(h); setSha(h.head); }).catch(fail); }, [api]);
  useEffect(() => { if (sha) { setOpen(null); api.at(sha).then(setAt).catch(fail); } }, [api, sha]);
  const read = useCallback((path: string) => { if (sha) api.note(sha, path).then((markdown) => setOpen({ path, markdown })).catch(fail); }, [api, sha]);

  if (ownerOnly) return <OwnerOnly what="Vault history" />;
  if (error && !history) return <ErrorLine error={error} />;
  if (!history) return <EmptyState title="Loading the vault timeline…" />;
  if (!history.events.length) return <EmptyState title="No history yet">The vault has no commits.</EmptyState>;

  const past = sha !== history.head;
  const gone = new Set((at?.sinceThen ?? []).filter((c) => c.status === 'deleted').map((c) => c.path));
  return (
    <div className="hub:grid hub:min-w-0 hub:gap-4 hub:lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="hub:order-2 hub:grid hub:min-w-0 hub:content-start hub:gap-4 hub:lg:order-1">
        {at && (
          <div className={`hub:flex hub:flex-wrap hub:items-center hub:justify-between hub:gap-3 hub:rounded-xl hub:border hub:px-4 hub:py-3 hub:text-sm ${past ? 'border-warn-border bg-warn-bg text-warn-text' : 'border-border bg-surface text-text-muted'}`}>
            <span>{past ? 'You are looking at the vault as it was on ' : 'Now: '}<b>{when(at.at)}</b> · {at.subject}</span>
            {past && <button type="button" className={UI.btn} onClick={() => setSha(history.head)}>Back to now</button>}
          </div>
        )}
        <Card title={`Notes then${at ? ` (${at.notes.length})` : ''}`}>
          <ul className="hub:grid hub:gap-1">
            {at?.notes.map((n) => (
              <li key={n.path}>
                <button type="button" onClick={() => read(n.path)} className={`focus-ring hub:flex hub:w-full hub:items-center hub:justify-between hub:gap-3 hub:rounded-lg hub:px-3 hub:py-2 hub:text-left hub:text-sm hub:hover:bg-surface-muted ${open?.path === n.path ? 'bg-accent-soft text-accent' : 'text-text'}`}>
                  <span className="hub:min-w-0 hub:truncate">{n.title}</span>
                  {gone.has(n.path) && <Badge tone="danger">gone now</Badge>}
                </button>
              </li>
            ))}
          </ul>
          {open && (
            <pre className="hub:mt-4 hub:max-h-[420px] hub:overflow-auto hub:whitespace-pre-wrap hub:break-words hub:rounded-xl hub:border hub:border-border hub:bg-field hub:p-4 hub:font-mono hub:text-[13px] hub:leading-relaxed hub:text-text">{open.markdown}</pre>
          )}
        </Card>
        {past && at && (
          <Card title={`Changed since then (${at.sinceThen.length})`}>
            {at.sinceThen.length === 0 ? <p className="hub:text-sm hub:text-text-muted">Nothing: the vault is the same now.</p> : (
              <ul className="hub:grid hub:gap-2 hub:text-sm">
                {at.sinceThen.map((c) => (
                  <li key={c.path} className="hub:flex hub:items-center hub:gap-3"><Badge tone={TONE[c.status]}>{c.status}</Badge><span className="hub:min-w-0 hub:truncate hub:font-mono hub:text-[13px] hub:text-text-muted">{c.path}</span></li>
                ))}
              </ul>
            )}
          </Card>
        )}
        <ErrorLine error={error} />
      </div>
      <aside className="hub:order-1 hub:min-w-0 hub:lg:order-2">
        <Card title="Timeline">
          <p className="hub:-mt-2 hub:mb-3 hub:text-sm hub:text-text-muted">Every note shared and every node revoked, newest on top. Click one to go back.</p>
          <div className="hub:max-h-[340px] hub:overflow-y-auto hub:lg:max-h-[70vh]">
            <HistoryTimeline events={history.events} head={history.head} selected={sha} onPick={setSha} />
          </div>
        </Card>
      </aside>
    </div>
  );
}
