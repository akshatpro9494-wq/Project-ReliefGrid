import {
  AlertCircle,
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  HelpCircle,
  RefreshCw,
  ShieldAlert,
  Truck,
} from 'lucide-react';

export type StatusTone = 'emerald' | 'amber' | 'red' | 'slate' | 'sky';

interface StatusTextProps {
  label: string;
  tone?: StatusTone;
  icon?: 'check' | 'warn' | 'error' | 'clock' | 'truck' | 'sync' | 'block' | 'shield' | 'unknown';
  className?: string;
}

const TONE_CLASSES: Record<StatusTone, string> = {
  emerald: 'text-[var(--field-success)]',
  amber: 'text-[var(--field-amber)]',
  red: 'text-[var(--field-danger)]',
  slate: 'text-[var(--field-muted)]',
  sky: 'text-[var(--field-muted)]',
};

/**
 * Non-color-only, zero-pill semantic status indicator (icon + crisp label).
 */
export function StatusText({ label, tone = 'slate', icon = 'clock', className = '' }: StatusTextProps) {
  const IconComp =
    icon === 'check'
      ? CheckCircle2
      : icon === 'warn'
        ? AlertTriangle
        : icon === 'error'
          ? AlertCircle
          : icon === 'truck'
            ? Truck
            : icon === 'sync'
              ? RefreshCw
              : icon === 'block'
                ? Ban
                : icon === 'shield'
                  ? ShieldAlert
                  : icon === 'unknown'
                    ? HelpCircle
                    : Clock;

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
    >
      <IconComp aria-hidden="true" className={`w-3.5 h-3.5 shrink-0 ${icon === 'sync' ? 'animate-spin' : ''}`} />
      <span>{label}</span>
    </span>
  );
}
