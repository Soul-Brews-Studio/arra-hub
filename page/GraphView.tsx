import { useEffect, useMemo, useState } from 'react';
import { graphApi as defaultApi, type GraphApi, type MemoryGraph, type ReadDoc } from './graph-api';
import { GraphCanvas, KIND_NAME, Legend } from './GraphCanvas';
import { UI } from '@arra/ui';
import { Card, ErrorLine } from './ui';

const KINDS = ['Document', 'Concept', 'Source', 'Vault', 'Node', 'RetiredEntry'];

export function GraphView({ api = defaultApi, initial = null }: { api?: GraphApi; initial?: MemoryGraph | null }) {
  const [source, setSource] = useState('');
  const [limit, setLimit] = useState(150);
  const [graph, setGraph] = useState<MemoryGraph | null>(initial);
  const [selected, setSelected] = useState<string | null>(null);
  const [doc, setDoc] = useState<ReadDoc | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initial) return;
    setError(null);
    api.graph(source, limit).then((g) => { setGraph(g); setSelected(null); setDoc(null); }, (e) => setError(e instanceof Error ? e.message : String(e)));
  }, [api, source, limit, initial]);

  const node = graph?.nodes.find((n) => n.id === selected) ?? null;
  useEffect(() => {
    setDoc(null);
    if (node?.kind === 'Document' && node.detail) api.read(node.detail).then(setDoc, (e) => setError(e instanceof Error ? e.message : String(e)));
  }, [api, node]);

  const canvasNodes = useMemo(() => (graph?.nodes ?? []).map((n) => ({ id: n.id, kind: n.kind, label: n.label, dim: n.superseded })), [graph]);
  const docCount = graph?.nodes.filter((n) => n.kind === 'Document').length ?? 0;
  const counts = useMemo(() => Object.fromEntries(KINDS.map((k) => [k, graph?.nodes.filter((n) => n.kind === k).length ?? 0])), [graph]);

  return (
    <div className="hub:space-y-5">
      <Card title="Memory graph" right={
        <div className="hub:flex hub:flex-wrap hub:items-center hub:gap-2 hub:text-sm">
          <label className="hub:text-text-muted">source <select aria-label="source" className={UI.select} value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">all</option>
            {(graph?.sources ?? []).map((s) => <option key={s} value={s}>{s}</option>)}
          </select></label>
          <label className="hub:text-text-muted">documents <select aria-label="limit" className={UI.select} value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
            {[50, 150, 400].map((n) => <option key={n} value={n}>{n}</option>)}
          </select></label>
        </div>
      }>
        <div className="hub:mb-3 hub:space-y-2">
          <Legend kinds={KINDS} counts={counts} />
          <p className="hub:text-sm hub:text-text-muted">Lines show what links to what. Dashed: recorded in. Red: retired or replaced. Tap a dot to light up its links.</p>
        </div>
        <div className="hub:grid hub:grid-cols-[minmax(0,1fr)] hub:gap-4 hub:xl:grid-cols-[minmax(0,1fr)_340px]">
          {graph && graph.nodes.length > 0
            ? <GraphCanvas nodes={canvasNodes} edges={graph.edges} selected={selected} onSelect={setSelected}
                showLabels={(n) => n.kind !== 'Document' || docCount <= 15} />
            : <div className="hub:flex hub:h-[360px] hub:sm:h-[620px] hub:items-center hub:justify-center hub:rounded-xl hub:bg-field hub:text-sm hub:text-text-muted">{graph ? 'Nothing indexed for this source yet.' : 'Loading…'}</div>}
          <aside data-testid="graph-detail" className="hub:space-y-3 hub:rounded-lg hub:border hub:border-border hub:bg-field hub:p-4 hub:text-sm">
            {!node && <p className="hub:text-text-muted">Tap a dot. A note opens here; topics, sources and vaults light up what they link to.</p>}
            {node && <div><div className="hub:text-xs hub:uppercase hub:tracking-wider hub:text-text-muted">{KIND_NAME[node.kind] ?? node.kind}</div><div className="hub:mt-1 hub:text-text">{node.label}</div>
              {node.detail && <div className="hub:mt-1 hub:break-all hub:font-mono hub:text-xs hub:text-text-muted">{node.detail}</div>}</div>}
            {node?.kind === 'Source' && <button className={UI.btn} onClick={() => setSource(node.label)}>Show only {node.label}</button>}
            {doc && (
              <div className="hub:space-y-2 hub:border-t hub:border-border hub:pt-3">
                <div className="hub:font-mono hub:text-xs hub:text-text-muted">{doc.source} · {doc.type}{doc.created_by ? ` · by ${doc.created_by}` : ''}</div>
                {doc.superseded_by && <div className="hub:text-xs hub:text-err-text">superseded by {doc.superseded_by}</div>}
                <pre className="hub:max-h-[440px] hub:overflow-auto hub:whitespace-pre-wrap hub:font-sans hub:text-sm hub:text-text">{doc.content}</pre>
              </div>
            )}
          </aside>
        </div>
        <ErrorLine error={error} />
        {graph && (graph.omitted.documents > 0 || graph.omitted.concepts > 0) && (
          <p className="hub:mt-3 hub:text-xs hub:text-text-muted">Not drawn: {graph.omitted.documents} older documents, {graph.omitted.concepts} rarely used concepts (shared by fewer than two of the drawn documents, or past the 60 most used).</p>
        )}
      </Card>
    </div>
  );
}
