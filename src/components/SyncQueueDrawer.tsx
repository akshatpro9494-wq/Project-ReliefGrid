import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  RefreshCw,
  RotateCcw,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import { SYNC_STATE_LABELS, formatDateTime, t } from '../i18n/translations';
import { useReliefGrid } from '../state/ReliefGridContext';
import { StatusText, type StatusTone } from './StatusText';
import type { SyncState } from '../domain/types';

function syncMeta(state: SyncState): {
  tone: StatusTone;
  icon: 'check' | 'warn' | 'error' | 'clock' | 'sync';
} {
  switch (state) {
    case 'server_accepted':
      return { tone: 'emerald', icon: 'check' };
    case 'synchronizing':
      return { tone: 'sky', icon: 'sync' };
    case 'conflict_detected':
    case 'requires_manual_intervention':
      return { tone: 'amber', icon: 'warn' };
    case 'rejected':
      return { tone: 'red', icon: 'error' };
    default:
      return { tone: 'slate', icon: 'clock' };
  }
}

export function SyncQueueDrawer() {
  const {
    lang,
    mode,
    syncDrawerOpen,
    setSyncDrawerOpen,
    isOnline,
    simulateOffline,
    setSimulateOffline,
    outbox,
    syncAllPending,
    retryOutboxItem,
    resolveOutboxConflict,
    discardOutboxItem,
  } = useReliefGrid();

  if (!syncDrawerOpen) return null;

  const counts = outbox.reduce<Record<SyncState, number>>(
    (acc, item) => {
      acc[item.syncState] = (acc[item.syncState] ?? 0) + 1;
      return acc;
    },
    {
      locally_saved: 0,
      pending_sync: 0,
      synchronizing: 0,
      server_accepted: 0,
      conflict_detected: 0,
      rejected: 0,
      requires_manual_intervention: 0,
    }
  );

  const pendingTotal =
    counts.locally_saved + counts.pending_sync + counts.conflict_detected + counts.requires_manual_intervention;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t(lang, 'syncQueue')}
      className="fixed inset-0 z-50 bg-black/60 flex justify-end"
    >
      <div className="w-full max-w-md bg-[var(--field-bg)] border-l border-[var(--field-border)] h-full flex flex-col">
        <div className="px-5 py-4 border-b border-[var(--field-border)] flex items-center justify-between">
          <div>
            <h2 className="font-display font-semibold text-base text-[var(--field-ink)]">
              {t(lang, 'syncQueue')}
            </h2>
            <p className="text-xs text-[var(--field-muted)] mt-0.5 tabular-nums">
              {outbox.length} queued records · {pendingTotal} pending action
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSyncDrawerOpen(false)}
            aria-label="Close sync queue"
            className="p-1.5 rounded-md text-[var(--field-muted)] hover:bg-[var(--field-active)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Network & Field Test Switch */}
        <div className="px-5 py-3 bg-[var(--field-surface)] border-b border-[var(--field-border)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs">
            {isOnline ? (
              <Wifi className="w-4 h-4 text-[var(--field-success)]" />
            ) : (
              <CloudOff className="w-4 h-4 text-[var(--field-amber)]" />
            )}
            <span className="font-medium text-[var(--field-ink)]">
              {isOnline ? t(lang, 'online') : t(lang, 'offline')}
            </span>
          </div>
          {import.meta.env.DEV && mode === 'simulation' && <label className="inline-flex items-center gap-2 text-xs text-[var(--field-muted)] cursor-pointer">
            <input
              type="checkbox"
              checked={simulateOffline}
              onChange={(e) => setSimulateOffline(e.target.checked)}
              className="rounded border-[var(--field-border)] accent-[#F4B942]"
            />
            <span>Simulate offline</span>
          </label>}
        </div>

        {/* 7-State Compact Summary */}
        <div className="px-5 py-2.5 border-b border-[var(--field-border)] grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] text-[var(--field-muted)] tabular-nums">
          {(Object.keys(SYNC_STATE_LABELS) as SyncState[]).map((st) => (
            <div key={st} className="flex items-center justify-between">
              <span className="truncate">{SYNC_STATE_LABELS[st][lang]}</span>
              <span className="font-mono text-[var(--field-ink)]">{counts[st]}</span>
            </div>
          ))}
        </div>

        {/* Action Bar */}
        <div className="px-5 py-3 border-b border-[var(--field-border)] flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={!isOnline || outbox.every((o) => o.syncState === 'server_accepted')}
            onClick={() => void syncAllPending()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#F4B942] text-[#101C28] text-xs font-semibold hover:brightness-105 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Sync Pending Now</span>
          </button>
          <span className="text-[11px] text-[var(--field-muted)]">IndexedDB · Idempotent keys</span>
        </div>

        {/* Outbox Items */}
        <div className="flex-1 overflow-y-auto field-scroll p-5 space-y-3">
          {outbox.length === 0 ? (
            <div className="py-12 text-center text-sm text-[var(--field-muted)]">
              <CheckCircle2 className="w-7 h-7 text-[var(--field-success)] mx-auto mb-2 opacity-80" />
              No offline records in queue.
            </div>
          ) : (
            outbox.map((item) => {
              const meta = syncMeta(item.syncState);
              return (
                <div
                  key={item.opId}
                  className="bg-[var(--field-surface)] border border-[var(--field-border)] rounded-md p-3.5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[var(--field-ink)] truncate">{item.label}</p>
                      <p className="text-[11px] font-mono text-[var(--field-muted)] mt-0.5 truncate">
                        {item.type} · key {item.idempotencyKey.slice(0, 14)}…
                      </p>
                    </div>
                    <StatusText
                      label={SYNC_STATE_LABELS[item.syncState][lang]}
                      tone={meta.tone}
                      icon={meta.icon}
                    />
                  </div>

                  {item.attachmentName && (
                    <p className="text-[11px] text-[var(--field-success)]">
                      EXIF-stripped attachment: {item.attachmentName}
                    </p>
                  )}

                  {item.lastError && (
                    <p className="text-xs text-[var(--field-danger)] leading-snug">{item.lastError}</p>
                  )}

                  {item.conflictDetail && (
                    <div className="bg-[var(--field-bg)] border border-[var(--field-amber)] rounded p-2.5 text-xs space-y-2">
                      <div className="flex items-center gap-1.5 text-[var(--field-amber)] font-medium">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>Server version conflict</span>
                      </div>
                      <p className="text-[var(--field-muted)] leading-snug">{item.conflictDetail}</p>
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => void resolveOutboxConflict(item.opId, 'accept_server')}
                          className="px-2.5 py-1 rounded border border-[var(--field-border)] text-[11px] text-[var(--field-ink)] hover:bg-[var(--field-active)] cursor-pointer"
                        >
                          Accept Server & Discard
                        </button>
                        <button
                          type="button"
                          onClick={() => void resolveOutboxConflict(item.opId, 'retry_new_key')}
                          className="px-2.5 py-1 rounded bg-[#F4B942] text-[#101C28] text-[11px] font-semibold cursor-pointer"
                        >
                          Retry with New Key
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-1 text-[11px] text-[var(--field-muted)] tabular-nums">
                    <span>
                      Retries: {item.retryCount} · {formatDateTime(item.updatedAt, lang)}
                    </span>
                    <div className="flex items-center gap-2">
                      {item.syncState !== 'server_accepted' && item.syncState !== 'conflict_detected' && (
                        <button
                          type="button"
                          disabled={!isOnline}
                          onClick={() => void retryOutboxItem(item.opId)}
                          className="inline-flex items-center gap-1 text-[var(--field-amber)] hover:underline disabled:opacity-40 cursor-pointer"
                          aria-label={`Retry ${item.label}`}
                        >
                          <RotateCcw className="w-3 h-3" />
                          Retry
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void discardOutboxItem(item.opId)}
                        className="inline-flex items-center gap-1 text-[var(--field-muted)] hover:text-[var(--field-danger)] cursor-pointer"
                        aria-label={`Discard ${item.label}`}
                      >
                        <Trash2 className="w-3 h-3" />
                        Discard
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="px-5 py-3 border-t border-[var(--field-border)] text-[11px] text-[var(--field-muted)]">
          Private drafts, outbox records, and media blobs are automatically purged from this device upon sign-out.
        </div>
      </div>
    </div>
  );
}
