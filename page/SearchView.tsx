import { useState, type FormEvent } from 'react';
import type { HubApi, SearchResult } from './api';
import { UI } from '@arra/ui';
import { Card, ErrorLine } from './ui';

export function SearchView({ api, initial = '' }: { api: HubApi; initial?: string }) {
  const [q, setQ] = useState(initial);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(event?: FormEvent) {
    event?.preventDefault();
    if (!q.trim()) return;
    setBusy(true); setError(null);
    try { setResult(await api.search(q.trim())); } catch (e) { setError(e instanceof Error ? e.message : String(e)); setResult(null); }
    finally { setBusy(false); }
  }

  return (
    <div className="hub:space-y-5">
      <Card title="Search, grouped by source">
        <form onSubmit={run} className="hub:flex hub:flex-wrap hub:gap-2">
          <input className={`${UI.input} hub:min-w-0 hub:flex-1`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="query  ·  self: only mine  ·  shared: only hubs" aria-label="query" />
          <button className={UI.btnPrimary} disabled={busy || !q.trim()}>{busy ? 'Searching…' : 'Search'}</button>
        </form>
        <ErrorLine error={error} />
        <p className="hub:mt-3 hub:text-xs hub:text-text-muted">Scores compare only inside one group: self and each hub are ranked separately.</p>
      </Card>
      {result && result.groups.map((g) => (
        <Card key={g.source} title={`${g.source} · ${g.results.length}`} right={<span className="hub:font-mono hub:text-xs hub:text-text-muted">{g.ranking}</span>}>
          <ol className="hub:space-y-3">
            {g.results.length === 0 && <li className="hub:text-sm hub:text-text-muted">no hits</li>}
            {g.results.map((h) => (
              <li key={h.id} className="hub:rounded-lg hub:border hub:border-border hub:bg-field hub:p-3">
                <div className="hub:flex hub:items-baseline hub:justify-between hub:gap-3">
                  <span className="hub:text-text">{h.n}. {h.title}</span>
                  <span className="hub:font-mono hub:text-xs hub:text-text-muted">{h.score.toFixed(3)}</span>
                </div>
                <div className="hub:mt-1 hub:font-mono hub:text-xs hub:text-text-muted">{h.id}</div>
                {h.snippet && <p className="hub:mt-2 hub:line-clamp-2 hub:text-sm hub:text-text-muted">{h.snippet}</p>}
              </li>
            ))}
          </ol>
        </Card>
      ))}
      {result?.notes && result.notes.length > 0 && (
        <ul className="hub:space-y-1 hub:text-xs hub:text-text-muted">{result.notes.map((n) => <li key={n}>· {n}</li>)}</ul>
      )}
    </div>
  );
}
