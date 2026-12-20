import { useId, type ComponentPropsWithoutRef, type ReactNode } from 'react';
/** Glass, StatCard and Badge from arra-oracle-v3 Studio (frontend/src/components), so the hub module carries its own kit. */

// --- Glass ---

type GlassProps = ComponentPropsWithoutRef<'hub:div'>;

export function Glass({ className = '', children, ...props }: GlassProps) {
  const classes = `glass hub:rounded-xl ${className}`.trim();
  return <div className={classes} {...props}>{children}</div>;
}

// --- StatCard ---

export type StatTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

const toneClasses: Record<StatTone, string> = {
  neutral: 'hub:border-border',
  accent: 'hub:border-accent-border',
  success: 'hub:border-ok-border',
  warning: 'hub:border-warn-border',
  danger: 'hub:border-err-border',
};

const valueClasses: Record<StatTone, string> = {
  neutral: 'hub:text-text',
  accent: 'hub:text-accent',
  success: 'hub:text-ok-text',
  warning: 'hub:text-warn-text',
  danger: 'hub:text-err-text',
};

export function StatCard({
  label,
  value,
  detail,
  tone = 'neutral',
  trend,
}: {
  label: string;
  value: ReactNode;
  detail: string;
  tone?: StatTone;
  trend?: string;
}) {
  const labelId = useId();
  return (
    <article
      aria-labelledby={labelId}
      className={`glass glass-hover hub:min-w-0 hub:rounded-xl hub:border hub:p-4 hub:transition-[background-color,border-color,box-shadow] hub:duration-200 hub:ease-out ${toneClasses[tone]}`}
    >
      <p id={labelId} className="hub:text-xs hub:font-medium hub:uppercase hub:tracking-[0.2em] hub:text-text-muted">{label}</p>
      <div className="hub:mt-2 hub:flex hub:flex-wrap hub:items-baseline hub:gap-2">
        <p className={`hub:break-words hub:text-2xl hub:font-semibold hub:sm:text-3xl ${valueClasses[tone]}`} aria-live="polite">{value}</p>
        {trend ? <span className="hub:rounded-full hub:border hub:border-border hub:bg-surface hub:px-2 hub:py-0.5 hub:text-xs hub:font-medium hub:text-text-muted">{trend}</span> : null}
      </div>
      <p className="hub:mt-1 hub:break-words hub:text-sm hub:text-text-muted">{detail}</p>
    </article>
  );
}

// --- Badge ---

export type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

const badgeToneClasses: Record<BadgeTone, string> = {
  neutral: 'hub:border-border hub:bg-surface-muted hub:text-text-muted',
  accent: 'hub:border-accent-border hub:bg-accent-soft hub:text-accent',
  success: 'hub:border-ok-border hub:bg-ok-bg hub:text-ok-text',
  warning: 'hub:border-warn-border hub:bg-warn-bg hub:text-warn-text',
  danger: 'hub:border-err-border hub:bg-err-bg hub:text-err-text',
};

export function badgeToneForStatus(status?: string): BadgeTone {
  const value = status?.toLowerCase() ?? '';
  if (['ok', 'hub:up', 'healthy', 'connected', 'enabled', 'green', 'success'].includes(value)) return 'success';
  if (['degraded', 'draining', 'inactive', 'disabled', 'warn', 'warning', 'yellow'].includes(value)) return 'warning';
  if (['error', 'err', 'down', 'unhealthy', 'failed', 'red', 'disconnected'].includes(value)) return 'danger';
  return value ? 'accent' : 'neutral';
}

export function Badge({
  children,
  tone = 'neutral',
  dot = false,
  className = '',
  ariaLabel,
}: {
  children: ReactNode;
  tone?: BadgeTone;
  dot?: boolean;
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <span
      aria-label={ariaLabel}
      className={`hub:inline-flex hub:items-center hub:gap-1.5 hub:rounded-full hub:border hub:px-2.5 hub:py-1 hub:text-xs hub:font-medium ${badgeToneClasses[tone]} ${className}`.trim()}
      data-contrast-badge
      data-contrast-target={`badge-${tone}`}
    >
      {dot ? <span className="hub:h-1.5 hub:w-1.5 hub:rounded-full hub:bg-current" aria-hidden="true" /> : null}
      {children}
    </span>
  );
}
