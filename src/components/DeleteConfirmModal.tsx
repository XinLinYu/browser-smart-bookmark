import { Folder as FolderIcon, Link2, Loader2, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { LocaleMode } from '../domain/types';
import { getDict } from '../i18n';
import { usePresence, useRetainedValue } from './motion/Presence';

export interface DeleteConfirmTarget {
  readonly kind: 'bookmark' | 'folder';
  readonly title: string;
  readonly subtitle?: string;
  readonly bookmarkCount?: number;
  readonly subfolderCount?: number;
}

export interface DeleteConfirmModalProps {
  readonly target: DeleteConfirmTarget | null;
  readonly locale: LocaleMode;
  readonly onConfirm: () => Promise<void>;
  readonly onCancel: () => void;
  readonly onMouseEnter?: () => void;
}

export function DeleteConfirmModal({
  target,
  locale,
  onConfirm,
  onCancel,
  onMouseEnter,
}: DeleteConfirmModalProps) {
  const dict = getDict(locale);
  const open = target !== null;
  const presence = usePresence(open, 150);
  const retained = useRetainedValue(target, presence.mounted);

  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const onCancelRef = useRef(onCancel);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);

  useEffect(() => {
    onCancelRef.current = onCancel;
  }, [onCancel]);

  useEffect(() => {
    if (!open) {
      return;
    }
    setBusy(false);
    busyRef.current = false;
    const frame = window.requestAnimationFrame(() => {
      cancelBtnRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      if (!busyRef.current) {
        onCancelRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open]);

  if (!presence.mounted || !retained) {
    return null;
  }

  const isFolder = retained.kind === 'folder';
  const title = isFolder ? dict.deleteFolderConfirmTitle : dict.deleteBookmarkConfirmTitle;
  const description = !isFolder
    ? dict.deleteBookmarkConfirmDesc
    : retained.bookmarkCount !== undefined && retained.subfolderCount !== undefined
      ? dict.deleteFolderConfirmDescCounts(retained.bookmarkCount, retained.subfolderCount)
      : dict.deleteFolderConfirmDesc;

  const handleConfirm = async () => {
    if (busyRef.current) {
      return;
    }
    setBusy(true);
    busyRef.current = true;
    try {
      await onConfirm();
    } finally {
      setBusy(false);
      busyRef.current = false;
    }
  };

  return (
    <div
      data-bsb-motion="backdrop"
      data-bsb-state={presence.state}
      onMouseEnter={onMouseEnter}
      onClick={() => {
        if (!busy) {
          onCancel();
        }
      }}
      style={{ zIndex: 2147483647 }}
      className="bsb-motion pointer-events-auto fixed inset-0 flex items-center justify-center bg-black/40 backdrop-blur-xs"
    >
      <div
        role="alertdialog"
        aria-modal="true"
        data-bsb-motion="modal"
        data-bsb-state={presence.state}
        onClick={(e) => e.stopPropagation()}
        style={{
          backgroundColor: 'var(--bsb-surface-solid)',
          borderColor: 'var(--bsb-border-strong)',
          boxShadow: 'var(--bsb-shadow)',
        }}
        className="bsb-motion w-[400px] max-w-[calc(100vw-24px)] rounded-2xl border p-5 space-y-4 text-[12.5px] text-[var(--bsb-fg)]"
      >
        <div className="flex items-start gap-2.5">
          <span
            style={{ backgroundColor: 'var(--bsb-danger-soft)', color: 'var(--bsb-danger)' }}
            className="w-8 h-8 rounded-xl inline-flex items-center justify-center shrink-0 mt-0.5"
          >
            <Trash2 size={16} />
          </span>
          <div className="space-y-1 min-w-0">
            <div className="font-semibold text-[14.5px] leading-snug">{title}</div>
            <div className="text-[12px] text-[var(--bsb-muted)] leading-relaxed">{description}</div>
          </div>
        </div>

        <div
          style={{
            backgroundColor: 'var(--bsb-surface-subtle)',
            borderColor: 'var(--bsb-border)',
          }}
          className="rounded-xl border px-3 py-2.5 flex items-start gap-2.5 min-w-0"
        >
          {isFolder ? (
            <FolderIcon size={15} className="shrink-0 mt-0.5 text-[var(--bsb-accent)]" />
          ) : (
            <Link2 size={15} className="shrink-0 mt-0.5 text-[var(--bsb-muted)]" />
          )}
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="font-medium text-[13px] truncate">{retained.title}</div>
            {retained.subtitle ? (
              <div className="text-[11px] font-mono text-[var(--bsb-muted)] truncate">
                {retained.subtitle}
              </div>
            ) : null}
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-0.5">
          <button
            ref={cancelBtnRef}
            type="button"
            disabled={busy}
            onClick={onCancel}
            style={{ borderColor: 'var(--bsb-border-strong)' }}
            className="bsb-btn h-9 px-3.5 rounded-xl border text-[12.5px] text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] cursor-pointer disabled:opacity-50"
          >
            {dict.cancel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              handleConfirm().catch(() => undefined);
            }}
            style={{ backgroundColor: 'var(--bsb-danger)', color: '#fff' }}
            className="bsb-btn h-9 px-4 rounded-xl text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            {busy ? <Loader2 size={14} className="animate-spin" /> : null}
            <span>{dict.deleteConfirmBtn}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
