import {
  Activity,
  ArrowRight,
  ArrowRightLeft,
  ExternalLink,
  EyeOff,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { browser } from 'wxt/browser';
import { flattenRootTrees } from '../../domain/dedup';
import type {
  Bookmark,
  CanonicalUrl,
  LinkHealthRecord,
  LinkHealthStatus,
  LocaleMode,
  PrivacyMaskEntry,
  RootTreeMap,
} from '../../domain/types';
import { getDict } from '../../i18n';
import {
  deleteBookmarksWithSnapshot,
  replaceRedirectedBookmarksWithSnapshot,
  type RedirectReplaceTarget,
} from '../../infra/bookmarks-bridge';
import { db } from '../../infra/db';
import { probeLinkHealth } from '../../infra/link-checker';
import { DeleteConfirmModal } from '../DeleteConfirmModal';
import {
  Collapse,
  getStaggerStyle,
  useAnimatedKey,
  usePresence,
  useRetainedValue,
} from '../motion/Presence';
import { FloatingActionDock } from './FloatingActionDock';
import { useWorkbenchJobs } from './WorkbenchJobsContext';

interface LinkHealthViewProps {
  readonly roots: RootTreeMap;
  readonly privacyMasks: Record<CanonicalUrl, PrivacyMaskEntry>;
  readonly locale: LocaleMode;
  readonly onRefresh: () => Promise<void>;
}

type ConfirmModalState =
  | { readonly kind: 'clean-dead'; readonly bookmarkIds: readonly string[] }
  | { readonly kind: 'delete-selected'; readonly bookmarkIds: readonly string[] }
  | { readonly kind: 'replace-redirected'; readonly targets: readonly RedirectReplaceTarget[] };

export function LinkHealthView({ roots, privacyMasks, locale, onRefresh }: LinkHealthViewProps) {
  const dict = getDict(locale);
  const jobs = useWorkbenchJobs();
  const entries = useMemo(
    () => flattenRootTrees(roots).filter((entry) => !privacyMasks[entry.bookmark.canonicalUrl]),
    [privacyMasks, roots],
  );
  const records = jobs.healthRecords;

  const [filter, setFilter] = useState<'all' | LinkHealthStatus>('all');
  const { renderedKey: displayedFilter, state: filterMotionState } = useAnimatedKey(filter, 110);
  const [busyAction, setBusyAction] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [exitingIds, setExitingIds] = useState<Set<string>>(new Set());
  const [recheckingUrls, setRecheckingUrls] = useState<Set<CanonicalUrl>>(new Set());
  const [confirmModal, setConfirmModal] = useState<ConfirmModalState | null>(null);
  const [deleteConfirmBookmark, setDeleteConfirmBookmark] = useState<Bookmark | null>(null);

  const modalPresence = usePresence(confirmModal !== null, 150);
  const retainedModal = useRetainedValue(confirmModal, modalPresence.mounted);

  useEffect(() => {
    if (!confirmModal) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') {
        return;
      }
      e.preventDefault();
      setConfirmModal(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmModal]);

  const counts = useMemo(() => {
    const out: Record<'all' | LinkHealthStatus, number> = {
      all: 0,
      alive: 0,
      redirected: 0,
      uncertain: 0,
      dead: 0,
      skipped: 0,
    };
    for (const entry of entries) {
      const rec = records[entry.bookmark.canonicalUrl];
      if (!rec) {
        continue;
      }
      out.all += 1;
      out[rec.status] += 1;
    }
    return out;
  }, [entries, records]);

  const deadEntries = useMemo(
    () =>
      entries.filter((entry) => {
        const rec = records[entry.bookmark.canonicalUrl];
        return rec?.status === 'dead' && (rec.httpStatus === 404 || rec.httpStatus === 410);
      }),
    [entries, records],
  );

  const redirectedTargets = useMemo<RedirectReplaceTarget[]>(() => {
    const list: RedirectReplaceTarget[] = [];
    for (const entry of entries) {
      const rec = records[entry.bookmark.canonicalUrl];
      if (rec?.status === 'redirected' && rec.finalUrl) {
        list.push({ bookmarkId: entry.bookmark.id, targetUrl: rec.finalUrl });
      }
    }
    return list;
  }, [entries, records]);

  const filteredEntries = useMemo(
    () =>
      entries.filter((entry) => {
        const rec = records[entry.bookmark.canonicalUrl];
        if (!rec) {
          return false;
        }
        return displayedFilter === 'all' || rec.status === displayedFilter;
      }),
    [displayedFilter, entries, records],
  );

  const selectableMode =
    displayedFilter === 'dead' || displayedFilter === 'redirected' || displayedFilter === 'uncertain';
  const visibleSelectableIds = useMemo(
    () => (selectableMode ? filteredEntries.map((e) => e.bookmark.id) : []),
    [filteredEntries, selectableMode],
  );
  const allVisibleSelected =
    visibleSelectableIds.length > 0 && visibleSelectableIds.every((id) => selectedIds.has(id));

  const switchFilter = (next: 'all' | LinkHealthStatus) => {
    setFilter(next);
    setSelectedIds(new Set());
  };

  const toggleRowSelected = (bookmarkId: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(bookmarkId);
      if (!checked) next.delete(bookmarkId);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
      return;
    }
    setSelectedIds(new Set(visibleSelectableIds));
  };

  const executeDeleteBookmarks = async (bookmarkIds: readonly string[]) => {
    if (bookmarkIds.length === 0 || busyAction) {
      return;
    }
    setBusyAction(true);
    setExitingIds(new Set(bookmarkIds));
    await new Promise((resolve) => window.setTimeout(resolve, 210));
    try {
      const idSet = new Set(bookmarkIds);
      const prevHealthMap = new Map<CanonicalUrl, LinkHealthRecord>();
      for (const entry of entries) {
        if (!idSet.has(entry.bookmark.id)) {
          continue;
        }
        const rec = records[entry.bookmark.canonicalUrl];
        if (rec) {
          prevHealthMap.set(rec.canonicalUrl, rec);
        }
      }

      const snapshot = await deleteBookmarksWithSnapshot(bookmarkIds, 'dead-link');
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of bookmarkIds) {
          next.delete(id);
        }
        return next;
      });
      await onRefresh();
      await jobs.reloadHealthRecords();

      if (snapshot) {
        jobs.pushUndoToast({
          message: dict.healthDeletedBanner(snapshot.items.length),
          snapshot,
          previousHealthRecords: Array.from(prevHealthMap.values()),
        });
      }
    } finally {
      setExitingIds(new Set());
      setBusyAction(false);
    }
  };

  const executeReplaceRedirects = async (targets: readonly RedirectReplaceTarget[]) => {
    if (targets.length === 0 || busyAction) {
      return;
    }
    setBusyAction(true);
    setExitingIds(new Set(targets.map((t) => t.bookmarkId)));
    await new Promise((resolve) => window.setTimeout(resolve, 210));
    try {
      const idSet = new Set(targets.map((t) => t.bookmarkId));
      const prevHealthMap = new Map<CanonicalUrl, LinkHealthRecord>();
      for (const entry of entries) {
        if (!idSet.has(entry.bookmark.id)) {
          continue;
        }
        const rec = records[entry.bookmark.canonicalUrl];
        if (rec) {
          prevHealthMap.set(rec.canonicalUrl, rec);
        }
      }

      const result = await replaceRedirectedBookmarksWithSnapshot(targets);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const target of targets) {
          next.delete(target.bookmarkId);
        }
        return next;
      });
      await onRefresh();
      await jobs.reloadHealthRecords();

      if (result.snapshot) {
        jobs.pushUndoToast({
          message: dict.healthReplacedBanner(result.updatedCount, result.mergedDuplicateCount),
          snapshot: result.snapshot,
          previousHealthRecords: Array.from(prevHealthMap.values()),
        });
      }
    } finally {
      setExitingIds(new Set());
      setBusyAction(false);
    }
  };

  const handleIgnoreRedirect = async (rec: LinkHealthRecord) => {
    const ignored: LinkHealthRecord = {
      ...rec,
      status: 'skipped',
      ignoredRedirect: true,
      checkedAt: Date.now(),
      reason: rec.finalUrl ? `${dict.healthIgnoredTag} → ${rec.finalUrl}` : dict.healthIgnoredTag,
    };
    await db.linkHealth.put(ignored);
    jobs.setHealthRecordLocal(ignored);
  };

  const handleUnignoreRedirect = async (rec: LinkHealthRecord) => {
    if (rec.finalUrl) {
      const restored: LinkHealthRecord = {
        ...rec,
        status: 'redirected',
        ignoredRedirect: false,
        reason: `Redirected to ${rec.finalUrl}`,
      };
      await db.linkHealth.put(restored);
      jobs.setHealthRecordLocal(restored);
      return;
    }
    await handleRecheckOne(rec.url, rec.canonicalUrl);
  };

  const handleRecheckOne = async (rawUrl: string, canonicalUrl: CanonicalUrl) => {
    if (recheckingUrls.has(canonicalUrl)) {
      return;
    }
    setRecheckingUrls((prev) => new Set(prev).add(canonicalUrl));
    try {
      const fresh = await probeLinkHealth(rawUrl, { timeoutMs: 8000 });
      await db.linkHealth.put(fresh);
      jobs.setHealthRecordLocal(fresh);
    } finally {
      setRecheckingUrls((prev) => {
        const next = new Set(prev);
        next.delete(canonicalUrl);
        return next;
      });
    }
  };

  const handleOpenTab = (url: string) => {
    browser.tabs.create({ url, active: true }).catch(() => undefined);
  };

  const handleConfirmModalAccept = async () => {
    const modal = confirmModal;
    if (!modal) {
      return;
    }
    setConfirmModal(null);
    if (modal.kind === 'clean-dead' || modal.kind === 'delete-selected') {
      await executeDeleteBookmarks(modal.bookmarkIds);
      return;
    }
    await executeReplaceRedirects(modal.targets);
  };

  const selectedBatchTargets = useMemo<RedirectReplaceTarget[]>(() => {
    if (displayedFilter !== 'redirected') {
      return [];
    }
    const list: RedirectReplaceTarget[] = [];
    for (const entry of filteredEntries) {
      if (!selectedIds.has(entry.bookmark.id)) {
        continue;
      }
      const rec = records[entry.bookmark.canonicalUrl];
      if (rec?.finalUrl) {
        list.push({ bookmarkId: entry.bookmark.id, targetUrl: rec.finalUrl });
      }
    }
    return list;
  }, [displayedFilter, filteredEntries, records, selectedIds]);

  const badgeColors: Record<LinkHealthStatus, { bg: string; fg: string; label: string }> = {
    alive: { bg: 'var(--bsb-success-soft)', fg: 'var(--bsb-success)', label: dict.healthAlive },
    redirected: { bg: 'var(--bsb-accent-soft)', fg: 'var(--bsb-accent)', label: dict.healthRedirected },
    uncertain: { bg: 'var(--bsb-warning-soft)', fg: 'var(--bsb-warning)', label: dict.healthUncertain },
    dead: { bg: 'var(--bsb-danger-soft)', fg: 'var(--bsb-danger)', label: dict.healthDead },
    skipped: { bg: 'var(--bsb-surface-subtle)', fg: 'var(--bsb-muted)', label: dict.healthSkipped },
  };

  const scanPercent =
    jobs.healthProgress.total > 0
      ? Math.min(100, Math.round((jobs.healthProgress.done / jobs.healthProgress.total) * 100))
      : 0;

  return (
    <div className="relative h-full flex flex-col overflow-hidden">
      <div className="bsb-scroll flex-1 overflow-y-auto p-6 pb-28 space-y-5 max-w-[1100px] w-full">
        {/* Primary Control Header */}
        <div
          style={{
            backgroundColor: 'var(--bsb-surface-solid)',
            borderColor: jobs.healthRunning ? 'var(--bsb-accent)' : 'var(--bsb-border)',
          }}
          className="rounded-2xl border p-4 space-y-3 transition-colors duration-300"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-[13px]">
              {jobs.healthRunning ? (
                <span className="relative flex h-2.5 w-2.5 shrink-0">
                  <span
                    style={{ backgroundColor: 'var(--bsb-accent)' }}
                    className="bsb-orb-pulse absolute inset-0 rounded-full"
                  />
                  <span
                    style={{ backgroundColor: 'var(--bsb-accent)' }}
                    className="relative inline-flex h-2.5 w-2.5 rounded-full"
                  />
                </span>
              ) : (
                <Activity size={16} className="text-[var(--bsb-accent)]" />
              )}
              <span className="font-medium tabular-nums">
                {jobs.healthRunning
                  ? `${jobs.healthProgress.done} / ${jobs.healthProgress.total}`
                  : `${counts.all} / ${entries.length}`}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!jobs.healthRunning && deadEntries.length > 0 ? (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() =>
                    setConfirmModal({
                      kind: 'clean-dead',
                      bookmarkIds: deadEntries.map((e) => e.bookmark.id),
                    })
                  }
                  style={{
                    backgroundColor: 'var(--bsb-danger-soft)',
                    borderColor: 'var(--bsb-danger)',
                    color: 'var(--bsb-danger)',
                  }}
                  className="bsb-btn h-9 px-3.5 rounded-xl border text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Trash2 size={14} />
                  <span className="tabular-nums">
                    {dict.healthCleanAllDead} ({deadEntries.length})
                  </span>
                </button>
              ) : null}

              {!jobs.healthRunning && redirectedTargets.length > 0 ? (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() =>
                    setConfirmModal({
                      kind: 'replace-redirected',
                      targets: redirectedTargets,
                    })
                  }
                  style={{
                    backgroundColor: 'var(--bsb-accent-soft)',
                    borderColor: 'var(--bsb-accent)',
                    color: 'var(--bsb-accent)',
                  }}
                  className="bsb-btn h-9 px-3.5 rounded-xl border text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <ArrowRightLeft size={14} />
                  <span className="tabular-nums">
                    {dict.healthReplaceAllRedirected} ({redirectedTargets.length})
                  </span>
                </button>
              ) : null}

              {jobs.healthHasCheckpoint && !jobs.healthRunning ? (
                <button
                  type="button"
                  onClick={() => {
                    jobs.startHealthScan(true).catch(() => undefined);
                  }}
                  style={{ borderColor: 'var(--bsb-border-strong)', color: 'var(--bsb-fg)' }}
                  className="bsb-btn h-9 px-3.5 rounded-xl border text-[12.5px] font-medium cursor-pointer"
                >
                  {dict.healthResume}
                </button>
              ) : null}

              {jobs.healthRunning ? (
                <button
                  type="button"
                  onClick={jobs.stopHealthScan}
                  style={{ backgroundColor: 'var(--bsb-warning-soft)', color: 'var(--bsb-warning)' }}
                  className="bsb-btn h-9 px-4 rounded-xl text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Pause size={14} />
                  <span>{dict.healthStop}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    jobs.startHealthScan(false).catch(() => undefined);
                  }}
                  style={{ backgroundColor: 'var(--bsb-accent)', color: 'var(--bsb-accent-fg)' }}
                  className="bsb-btn h-9 px-4 rounded-xl text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Play size={14} />
                  <span>{dict.healthStart}</span>
                </button>
              )}
            </div>
          </div>

          {/* Animated Scan Progress Bar */}
          <Collapse open={jobs.healthRunning}>
            <div
              style={{ backgroundColor: 'var(--bsb-surface-subtle)' }}
              className="h-1.5 w-full rounded-full overflow-hidden"
            >
              <div
                style={{
                  width: `${Math.max(4, scanPercent)}%`,
                  backgroundColor: 'var(--bsb-accent)',
                }}
                className="bsb-progress-fill bsb-shimmer-track h-full rounded-full"
              />
            </div>
          </Collapse>
        </div>

        {/* 5-State Filter Tabs */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['all', dict.healthAll],
              ['dead', dict.healthDead],
              ['redirected', dict.healthRedirected],
              ['uncertain', dict.healthUncertain],
              ['alive', dict.healthAlive],
              ['skipped', dict.healthSkipped],
            ] as const
          ).map(([key, label]) => {
            const active = filter === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => switchFilter(key)}
                style={{
                  backgroundColor: active ? 'var(--bsb-accent-soft)' : 'transparent',
                  borderColor: active ? 'var(--bsb-accent)' : 'var(--bsb-border)',
                  color: active ? 'var(--bsb-accent)' : 'var(--bsb-muted)',
                }}
                className="bsb-btn px-3 py-1.5 rounded-xl border text-[12px] font-medium tabular-nums cursor-pointer hover:text-[var(--bsb-fg)]"
              >
                {label} ({counts[key]})
              </button>
            );
          })}
        </div>

        {/* Compact Select-All Strip for Selectable Filter Modes */}
        <Collapse open={selectableMode && filteredEntries.length > 0}>
          <div
            style={{ backgroundColor: 'var(--bsb-surface-subtle)', borderColor: 'var(--bsb-border)' }}
            className="rounded-xl border px-3.5 py-2 flex items-center justify-between gap-2 text-[12px]"
          >
            <label className="inline-flex items-center gap-2 cursor-pointer select-none text-[var(--bsb-fg)]">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={toggleSelectAllVisible}
                className="accent-[var(--bsb-accent)]"
              />
              <span>{allVisibleSelected ? dict.healthUnselectAll : dict.healthSelectAll}</span>
              {selectedIds.size > 0 ? (
                <span className="text-[var(--bsb-muted)] tabular-nums">({selectedIds.size})</span>
              ) : null}
            </label>
          </div>
        </Collapse>

        {/* Health Result Rows */}
        <div
          key={displayedFilter}
          data-bsb-motion="view"
          data-bsb-state={filterMotionState}
          className="bsb-motion"
        >
          {filteredEntries.length === 0 ? (
            <div className="py-12 text-center text-[13px] text-[var(--bsb-muted)]">
              {dict.healthEmptyList}
            </div>
          ) : (
            <div className="space-y-2">
              {filteredEntries.map((entry, idx) => {
                const rec = records[entry.bookmark.canonicalUrl];
                if (!rec) {
                  return null;
                }
                const badge = badgeColors[rec.status];
                const checked = selectedIds.has(entry.bookmark.id);
                const exiting = exitingIds.has(entry.bookmark.id);
                const isRechecking = recheckingUrls.has(entry.bookmark.canonicalUrl);
                const isRedirected = rec.status === 'redirected' && Boolean(rec.finalUrl);
                const canDeleteRow = rec.status === 'dead' || rec.status === 'uncertain';

                return (
                  <div
                    key={entry.bookmark.id}
                    data-collapsed={exiting ? 'true' : 'false'}
                    className="bsb-collapse"
                  >
                    <div className="bsb-collapse-inner">
                      <div
                        style={{
                          backgroundColor: 'var(--bsb-surface-solid)',
                          borderColor: checked ? 'var(--bsb-accent)' : 'var(--bsb-border)',
                          ...getStaggerStyle(idx),
                        }}
                        className="bsb-animate-card bsb-card-interactive rounded-xl border px-3.5 py-2.5 flex items-start sm:items-center justify-between gap-3 text-[12.5px]"
                      >
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          {selectableMode ? (
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => toggleRowSelected(entry.bookmark.id, e.target.checked)}
                              className="mt-1 accent-[var(--bsb-accent)] cursor-pointer shrink-0"
                            />
                          ) : null}
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-2 min-w-0">
                              <button
                                type="button"
                                onClick={() => handleOpenTab(entry.bookmark.url)}
                                className="font-medium truncate text-left hover:underline cursor-pointer"
                              >
                                {entry.bookmark.title}
                              </button>
                              <span className="text-[11px] text-[var(--bsb-muted)] truncate shrink-0 max-w-[180px]">
                                {entry.folderLabel}
                              </span>
                            </div>

                            <div className="font-mono text-[11px] text-[var(--bsb-muted)] truncate">
                              {entry.bookmark.url}
                            </div>

                            {isRedirected && rec.finalUrl ? (
                              <div className="flex items-center gap-1.5 font-mono text-[11px] text-[var(--bsb-accent)] min-w-0">
                                <ArrowRight size={12} className="shrink-0" />
                                <span className="truncate" title={rec.finalUrl}>
                                  {rec.finalUrl}
                                </span>
                              </div>
                            ) : null}

                            {!isRedirected && rec.reason ? (
                              <div className="text-[11px] text-[var(--bsb-muted)] truncate" title={rec.reason}>
                                {rec.reason}
                              </div>
                            ) : null}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {isRedirected && rec.finalUrl ? (
                            <>
                              <button
                                type="button"
                                disabled={busyAction}
                                onClick={() => {
                                  executeReplaceRedirects([
                                    { bookmarkId: entry.bookmark.id, targetUrl: rec.finalUrl ?? '' },
                                  ]).catch(() => undefined);
                                }}
                                style={{
                                  backgroundColor: 'var(--bsb-accent-soft)',
                                  borderColor: 'var(--bsb-accent)',
                                  color: 'var(--bsb-accent)',
                                }}
                                className="bsb-btn h-7 px-2.5 rounded-lg border text-[11.5px] font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <ArrowRightLeft size={12} />
                                <span>{dict.healthActionReplace}</span>
                              </button>
                              <button
                                type="button"
                                disabled={busyAction}
                                onClick={() => {
                                  handleIgnoreRedirect(rec).catch(() => undefined);
                                }}
                                style={{ borderColor: 'var(--bsb-border-strong)' }}
                                className="bsb-btn h-7 px-2 rounded-lg border text-[11.5px] text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] inline-flex items-center gap-1 cursor-pointer"
                                title={dict.healthActionIgnore}
                              >
                                <EyeOff size={12} />
                                <span>{dict.healthActionIgnore}</span>
                              </button>
                            </>
                          ) : null}

                          {rec.status === 'skipped' && rec.ignoredRedirect ? (
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => {
                                handleUnignoreRedirect(rec).catch(() => undefined);
                              }}
                              style={{ borderColor: 'var(--bsb-border-strong)' }}
                              className="bsb-btn h-7 px-2.5 rounded-lg border text-[11.5px] text-[var(--bsb-fg)] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RotateCcw size={12} />
                              <span>{dict.healthActionUnignore}</span>
                            </button>
                          ) : null}

                          <button
                            type="button"
                            onClick={() => handleOpenTab(entry.bookmark.url)}
                            title={dict.healthActionOpen}
                            className="bsb-btn h-7 w-7 rounded-lg inline-flex items-center justify-center text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] hover:bg-[var(--bsb-surface-hover)] cursor-pointer"
                          >
                            <ExternalLink size={13} />
                          </button>

                          <button
                            type="button"
                            disabled={isRechecking}
                            onClick={() => {
                              handleRecheckOne(entry.bookmark.url, entry.bookmark.canonicalUrl).catch(() => undefined);
                            }}
                            title={dict.healthActionRecheck}
                            className="bsb-btn h-7 w-7 rounded-lg inline-flex items-center justify-center text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] hover:bg-[var(--bsb-surface-hover)] cursor-pointer disabled:opacity-50"
                          >
                            <RefreshCw size={13} className={isRechecking ? 'animate-spin' : ''} />
                          </button>

                          {canDeleteRow ? (
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => {
                                setDeleteConfirmBookmark(entry.bookmark);
                              }}
                              title={dict.healthActionDelete}
                              className="bsb-btn h-7 w-7 rounded-lg inline-flex items-center justify-center text-[var(--bsb-muted)] hover:text-[var(--bsb-danger)] hover:bg-[var(--bsb-danger-soft)] cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 size={13} />
                            </button>
                          ) : null}

                          <span
                            style={{ backgroundColor: badge.bg, color: badge.fg }}
                            className="px-2 py-0.5 rounded-md text-[11px] font-medium"
                          >
                            {rec.ignoredRedirect ? dict.healthIgnoredTag : badge.label}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Floating Bottom Action Dock for Selected Health Items */}
      <FloatingActionDock
        visible={selectableMode && selectedIds.size > 0}
        summary={dict.dockSelectedCount(selectedIds.size)}
        secondaryActions={
          <button
            type="button"
            onClick={toggleSelectAllVisible}
            style={{ borderColor: 'var(--bsb-border-strong)' }}
            className="bsb-btn h-8.5 px-3 rounded-xl border text-[12px] font-medium text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] cursor-pointer"
          >
            {allVisibleSelected ? dict.healthUnselectAll : dict.healthSelectAll}
          </button>
        }
        primaryAction={
          displayedFilter === 'redirected' ? (
            <button
              type="button"
              disabled={busyAction || selectedBatchTargets.length === 0}
              onClick={() => {
                executeReplaceRedirects(selectedBatchTargets).catch(() => undefined);
              }}
              style={{ backgroundColor: 'var(--bsb-accent)', color: 'var(--bsb-accent-fg)' }}
              className="bsb-btn h-8.5 px-4 rounded-xl text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              {busyAction ? <Loader2 size={14} className="animate-spin" /> : <ArrowRightLeft size={14} />}
              <span className="tabular-nums">
                {dict.healthReplaceSelected} ({selectedBatchTargets.length})
              </span>
            </button>
          ) : (
            <button
              type="button"
              disabled={busyAction}
              onClick={() => {
                setConfirmModal({
                  kind: 'delete-selected',
                  bookmarkIds: Array.from(selectedIds),
                });
              }}
              style={{ backgroundColor: 'var(--bsb-danger)', color: '#fff' }}
              className="bsb-btn h-8.5 px-4 rounded-xl text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              {busyAction ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
              <span className="tabular-nums">
                {dict.healthDeleteSelected} ({selectedIds.size})
              </span>
            </button>
          )
        }
      />

      {/* Presence-Animated Confirmation Modal for One-Click Batch Actions */}
      {modalPresence.mounted && retainedModal ? (
        <div
          data-bsb-motion="backdrop"
          data-bsb-state={modalPresence.state}
          className="bsb-motion fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs"
          onClick={() => setConfirmModal(null)}
        >
          <div
            data-bsb-motion="modal"
            data-bsb-state={modalPresence.state}
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: 'var(--bsb-surface-solid)',
              borderColor: 'var(--bsb-border-strong)',
              boxShadow: 'var(--bsb-shadow)',
            }}
            className="bsb-motion w-[420px] rounded-2xl border p-5 space-y-4 text-[13px]"
          >
            <div className="font-semibold text-[15px]">
              {retainedModal.kind === 'clean-dead'
                ? dict.healthConfirmCleanDeadTitle(retainedModal.bookmarkIds.length)
                : retainedModal.kind === 'delete-selected'
                  ? dict.healthConfirmDeleteSelectedTitle(retainedModal.bookmarkIds.length)
                  : dict.healthConfirmReplaceTitle(retainedModal.targets.length)}
            </div>
            <div className="text-[12.5px] text-[var(--bsb-muted)] leading-relaxed">
              {retainedModal.kind === 'replace-redirected'
                ? dict.healthConfirmReplaceDesc
                : dict.healthConfirmCleanDeadDesc}
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                style={{ borderColor: 'var(--bsb-border-strong)' }}
                className="bsb-btn h-9 px-3.5 rounded-xl border text-[12.5px] text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] cursor-pointer"
              >
                {dict.cancel}
              </button>
              <button
                type="button"
                onClick={() => {
                  handleConfirmModalAccept().catch(() => undefined);
                }}
                style={{
                  backgroundColor:
                    retainedModal.kind !== 'replace-redirected'
                      ? 'var(--bsb-danger)'
                      : 'var(--bsb-accent)',
                  color: retainedModal.kind !== 'replace-redirected' ? '#fff' : 'var(--bsb-accent-fg)',
                }}
                className="bsb-btn h-9 px-4 rounded-xl text-[12.5px] font-medium cursor-pointer"
              >
                {dict.confirm}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Single-Row Bookmark Delete Confirmation Modal */}
      <DeleteConfirmModal
        target={
          deleteConfirmBookmark
            ? {
                kind: 'bookmark',
                title: deleteConfirmBookmark.title,
                subtitle: deleteConfirmBookmark.url,
              }
            : null
        }
        locale={locale}
        onConfirm={async () => {
          const target = deleteConfirmBookmark;
          if (!target) {
            return;
          }
          setDeleteConfirmBookmark(null);
          await executeDeleteBookmarks([target.id]);
        }}
        onCancel={() => setDeleteConfirmBookmark(null)}
      />
    </div>
  );
}
