import { useEffect, useMemo, useState } from 'react';
import { UI } from '@arra/ui';
import { apiUrl } from './host-api';
import { graphApi as defaultApi, OSSIE_URL, type GraphApi, type OssieDoc, type SchemaGraph } from './graph-api';
import { GraphCanvas, KIND_NAME, Legend } from './GraphCanvas';
import { Card, ErrorLine } from './ui';

export function OntologyView({ api = defaultApi, initial = null }: { api?: GraphApi; initial?: { schema: SchemaGraph; doc: OssieDoc } | null }) {
  const [schema, setSchema] = useState<SchemaGraph | null>(initial?.schema ?? null);
  const [doc, setDoc] = useState<OssieDoc | null>(initial?.doc ?? null);
  const [selected, setSelected] = useState<string | null>(null);
  const [showValues, setShowValues] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initial) return;
    Promise.all([api.schema(), api.ossie()]).then(([s, d]) => { setSchema(s); setDoc(d); }, (e) => setError(e instanceof Error ? e.message : String(e)));
  }, [api, initial]);

  const visible = useMemo(() => {
    if (!schema) return { nodes: [], edges: [] };
    // Built-in types (String, DateTime) only add a dashed "extends" line from every field: never drawn.
    const keep = new Set(schema.nodes.filter((n) => n.kind === 'EntityType' || (showValues && n.kind === 'ValueType')).map((n) => n.id));
    return {
      nodes: schema.nodes.filter((n) => keep.has(n.id)).map((n) => ({ id: n.id, kind: n.kind, label: n.label })),
      edges: schema.edges.filter((e) => keep.has(e.from) && keep.has(e.to)).map((e) => ({ ...e, label: e.kind === 'extends' ? 'extends' : e.label.split('.')[1] })),
    };
  }, [schema, showValues]);
  const concept = doc?.ontology.find((c) => c.concept === selected) ?? null;

  return (
    <Card title="What arra stores" right={
      <div className="hub:flex hub:items-center hub:gap-2">
        <label className="hub:flex hub:items-center hub:gap-2 hub:py-2 hub:text-sm hub:text-text-muted"><input type="checkbox" className={UI.checkbox} checked={showValues} onChange={(e) => setShowValues(e.target.checked)} /> show fields</label>
        <a className={UI.btn} href={apiUrl(OSSIE_URL)} download="arra.ontology.json">Ossie JSON</a>
      </div>
    }>
      <div className="hub:mb-3 hub:space-y-2">
        <Legend kinds={showValues ? ['EntityType', 'ValueType'] : ['EntityType']} />
        <p className="hub:text-sm hub:text-text-muted">Each dot is a kind of thing arra keeps; a line is how two of them relate. Tap a dot to read its relationships.</p>
      </div>
      <div className="hub:grid hub:grid-cols-[minmax(0,1fr)] hub:gap-4 hub:xl:grid-cols-[minmax(0,1fr)_340px]">
        {schema ? <GraphCanvas nodes={visible.nodes} edges={visible.edges} selected={selected} onSelect={setSelected} edgeLabels size={900} spread={showValues ? 2.2 : 3} />
          : <div className="hub:flex hub:h-[360px] hub:sm:h-[620px] hub:items-center hub:justify-center hub:rounded-xl hub:bg-field hub:text-sm hub:text-text-muted">Loading…</div>}
        <aside data-testid="ontology-detail" className="hub:space-y-3 hub:rounded-lg hub:border hub:border-border hub:bg-field hub:p-4 hub:text-sm">
          {!concept && <p className="hub:text-text-muted">{doc?.description ?? ''}</p>}
          {concept && (
            <>
              <div><div className="hub:text-xs hub:uppercase hub:tracking-wider hub:text-text-muted" title={concept.type}>{KIND_NAME[concept.type] ?? concept.type}</div><div className="hub:mt-1 hub:text-lg hub:text-text">{concept.concept}</div></div>
              {concept.description && <p className="hub:text-text-muted">{concept.description}</p>}
              {concept.identify_by && <div className="hub:font-mono hub:text-xs hub:text-text-muted">identified by {concept.identify_by.join(' + ')}</div>}
              {concept.requires?.map((r) => <div key={r} className="hub:break-words hub:font-mono hub:text-xs hub:text-warn-text">requires {r}</div>)}
              <ul className="hub:space-y-1">
                {(concept.relationships ?? []).map((r) => (
                  <li key={r.name} className="hub:text-text">{r.verbalizes[0].replace(/[{}]/g, '')}{r.multiplicity && <span className="hub:ml-1 hub:font-mono hub:text-xs hub:text-text-muted">{r.multiplicity}</span>}</li>
                ))}
              </ul>
            </>
          )}
        </aside>
      </div>
      <ErrorLine error={error} />
      <p className="hub:mt-3 hub:text-xs hub:text-text-muted">{doc ? `${doc.name} (Apache Ossie ${doc.version})` : 'Apache Ossie'}: GET /api/arra/ontology?format=ossie · arra ontology --ossie · checked with the Ossie validator.</p>
    </Card>
  );
}
