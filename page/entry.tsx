/**
 * The bundle's entry: a default export { name, Page }, the shape the Studio mounts (docs/design/plugin-sdk.md, page type B).
 * Page props are { host, options, params }; only host.api is used, for the backend the Studio is connected to.
 */
import { PageShell } from '@arra/ui';
import { HubApp } from './HubApp';
import { useHostApi } from './host-api';

interface PageProps { host: { api(path: string): string } }

/** /hub: the arra hub pages (status, topology, nodes, history, search, graph, ontology, invite). */
function HubPage({ host }: PageProps) {
  useHostApi(host.api);
  return (
    <PageShell width="wide">
      <div className="hub-module">
        <HubApp />
      </div>
    </PageShell>
  );
}

export default { name: 'hub', Page: HubPage };
