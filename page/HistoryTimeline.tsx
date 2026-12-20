/** The right-hand rail of the History tab: every vault commit, newest on top. Click one to travel there. */

import type { EventKind, HistoryEvent } from './history-api';
import { UI } from '@arra/ui';
import { ago } from './format';

const DOT: Record<EventKind, string> = {
  init: 'var(--color-accent)', share: 'var(--color-ok-text)', retire: 'var(--color-err-text)', other: 'var(--color-text-muted)',
};
const WORD: Record<EventKind, string> = { init: 'Vault created', share: 'Note shared', retire: 'Revoked', other: 'Change' };

/** "share: Note from node a" → "Note from node a". */
const what = (e: HistoryEvent) => e.subject.replace(/^(share|retire|init):?\s*/, '') || WORD[e.kind];

export function HistoryTimeline({ events, head, selected, onPick }: { events: HistoryEvent[]; head: string | null; selected: string | null; onPick: (sha: string) => void }) {
  return (
    <ol aria-label="Vault timeline" className="hub:relative hub:ml-2 hub:border-l hub:border-border">
      {events.map((e) => {
        const on = e.sha === selected;
        return (
          <li key={e.sha} className="hub:relative hub:-ml-px hub:pl-5 hub:pb-1">
            <span aria-hidden className="hub:absolute hub:-left-[6px] hub:top-3.5 hub:h-[11px] hub:w-[11px] hub:rounded-full hub:border-2 hub:border-bg" style={{ background: DOT[e.kind] }} />
            <button
              type="button"
              onClick={() => onPick(e.sha)}
              aria-current={on ? 'true' : undefined}
              className={`focus-ring hub:w-full hub:rounded-lg hub:px-3 hub:py-2 hub:text-left hub:transition-colors ${on ? 'bg-accent-soft' : 'hover:bg-surface-muted'}`}
            >
              <span className="hub:flex hub:items-center hub:gap-2 hub:text-xs hub:text-text-muted">
                <span style={{ color: DOT[e.kind] }}>{WORD[e.kind]}</span>
                {e.sha === head && <span className="hub:rounded hub:bg-accent-soft hub:px-1.5 hub:text-accent">now</span>}
                {e.snapshots.length > 0 && <span className={UI.badge} title={e.snapshots.join('\n')}>backup</span>}
              </span>
              <span className={`hub:mt-0.5 hub:block hub:truncate hub:text-sm ${on ? 'font-semibold text-accent' : 'text-text'}`}>{what(e)}</span>
              <span className="hub:mt-0.5 hub:block hub:text-xs hub:text-text-muted">{ago(e.at)} · <span className="hub:font-mono">{e.short}</span> · {e.author}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
