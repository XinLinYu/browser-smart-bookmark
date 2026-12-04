import { CheckCircle2, RotateCcw, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Presence, usePresence, useRetainedValue } from '../motion/Presence';
import type { UndoToastState } from './WorkbenchJobsContext';

interface FloatingActionDockProps {
  readonly visible: boolean;
  readonly summary: ReactNode;
  readonly hint?: string | null;
  readonly secondaryActions?: ReactNode;
  readonly primaryAction: ReactNode;
}

/**
 * Floating sticky batch-action dock pinned above the bottom edge of a Workbench view.
 * Enters and exits with Bezier spring / crisp exit choreography.
 */
export function FloatingActionDock({
  visible,
  summary,
  hint,
  secondaryActions,
  primaryAction,
}: FloatingActionDockProps) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-5 z-30 flex justify-center px-6">
      <Presence present={visible} variant="dock" className="pointer-events-auto max-w-[920px] w-full">
        <div
          style={{
            backgroundColor: 'var(--bsb-surface)',
            borderColor: 'var(--bsb-border-strong)',
            boxShadow: 'var(--bsb-shadow)',
            backdropFilter: 'blur(18px)',
          }}
          className="rounded-2xl border px-4 py-2.5 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <div className="text-[12.5px] font-medium text-[var(--bsb-fg)] tabular-nums">{summary}</div>
            {hint ? (
              <span className="text-[11.5px] text-[var(--bsb-muted)] truncate">{hint}</span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {secondaryActions}
            {primaryAction}
          </div>
        </div>
      </Presence>
    </div>
  );
}

interface GlobalUndoToastProps {
  readonly toast: UndoToastState | null;
  readonly busy: boolean;
  readonly undoLabel: string;
  readonly onUndo: () => void;
  readonly onDismiss: () => void;
}

export function GlobalUndoToast({
  toast,
  busy,
  undoLabel,
  onUndo,
  onDismiss,
}: GlobalUndoToastProps) {
  const { mounted, state } = usePresence(toast !== null, 170);
  const retained = useRetainedValue(toast, mounted);

  if (!mounted || !retained) {
    return null;
  }

  return (
    <div className="pointer-events-none fixed bottom-6 right-6 z-50">
      <div
        data-bsb-motion="dock"
        data-bsb-state={state}
        className="bsb-motion pointer-events-auto"
      >
        <div
          style={{
            backgroundColor: 'var(--bsb-surface)',
            borderColor: 'var(--bsb-border-strong)',
            boxShadow: 'var(--bsb-shadow)',
            backdropFilter: 'blur(18px)',
          }}
          className="rounded-2xl border px-4 py-2.5 flex items-center gap-3 text-[12.5px] max-w-[440px]"
        >
          <CheckCircle2 size={15} className="text-[var(--bsb-success)] shrink-0" />
          <span className="font-medium text-[var(--bsb-fg)] leading-snug">{retained.message}</span>
          {retained.snapshot ? (
            <button
              type="button"
              disabled={busy}
              onClick={onUndo}
              style={{
                backgroundColor: 'var(--bsb-accent-soft)',
                borderColor: 'var(--bsb-accent)',
                color: 'var(--bsb-accent)',
              }}
              className="bsb-btn h-7 px-3 rounded-lg border text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
            >
              <RotateCcw size={12.5} />
              <span>{undoLabel}</span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={onDismiss}
            className="bsb-btn p-1 rounded-md text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] cursor-pointer shrink-0"
          >
            <X size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
