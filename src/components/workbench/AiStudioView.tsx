import {
  AlertCircle,
  AlertTriangle,
  BookmarkCheck,
  BookmarkPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  CopyCheck,
  ExternalLink,
  Folder as FolderIcon,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getProviderDisplayName, isByokConfigured } from '../../domain/ai-providers';
import {
  estimateTokensForEntries,
  findExactDuplicates,
  flattenFolder,
  flattenRootTrees,
  resolveSemanticDeletePlan,
} from '../../domain/dedup';
import type {
  ByokCredentials,
  CanonicalUrl,
  LocaleMode,
  PrivacyMaskEntry,
  RootTreeMap,
  SemanticDedupScope,
  SiteRecommendation,
} from '../../domain/types';
import { getDict, resolveLocale } from '../../i18n';
import {
  findFolderById,
  listAllFolders,
  mergeDuplicateGroupsWithSnapshot,
  MissingKeepBookmarkError,
} from '../../infra/bookmarks-bridge';
import { BookmarkIcon } from '../BookmarkIcon';
import {
  Collapse,
  getStaggerStyle,
  Presence,
  useAnimatedKey,
  usePresence,
  useRetainedValue,
} from '../motion/Presence';
import { FloatingActionDock } from './FloatingActionDock';
import { type AiSubTab, type JobCompletionBadge, useWorkbenchJobs } from './WorkbenchJobsContext';

interface AiStudioViewProps {
  readonly roots: RootTreeMap;
  readonly privacyMasks: Record<CanonicalUrl, PrivacyMaskEntry>;
  readonly byok: ByokCredentials;
  readonly favicons: Record<string, string>;
  readonly isFirefox: boolean;
  readonly locale: LocaleMode;
  readonly onRefresh: () => Promise<void>;
  readonly onOpenSettings: () => void;
}

function useElapsedSeconds(startedAt: number | null, active: boolean): number {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!active || startedAt === null) {
      setElapsed(0);
      return;
    }
    const update = () => setElapsed(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [active, startedAt]);
  return elapsed;
}

function formatDuration(seconds: number): string {
  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function shortFolderTitle(label: string): string {
  const parts = label.split(' / ');
  return parts[parts.length - 1] ?? label;
}

function extractDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function AiStudioView({
  roots,
  privacyMasks,
  byok,
  favicons,
  isFirefox,
  locale,
  onRefresh,
  onOpenSettings,
}: AiStudioViewProps) {
  const dict = getDict(locale);
  const resolvedLocale = resolveLocale(locale);
  const modelReady = isByokConfigured(byok);
  const activeProviderLabel = getProviderDisplayName(byok.providerId, resolvedLocale);
  const jobs = useWorkbenchJobs();
  const { renderedKey: displayedSubTab, state: subTabMotionState } = useAnimatedKey(jobs.aiSubTab, 120);

  const allEntries = useMemo(
    () => flattenRootTrees(roots).filter((entry) => !privacyMasks[entry.bookmark.canonicalUrl]),
    [privacyMasks, roots],
  );
  const allFolders = useMemo(() => listAllFolders(roots, locale), [locale, roots]);
  const entryById = useMemo(() => new Map(allEntries.map((e) => [e.bookmark.id, e])), [allEntries]);

  const folderCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const f of allFolders) {
      const folder = findFolderById(roots, f.id);
      map.set(
        f.id,
        folder ? flattenFolder(folder).filter((e) => !privacyMasks[e.bookmark.canonicalUrl]).length : 0,
      );
    }
    return map;
  }, [allFolders, privacyMasks, roots]);

  // --- Exact Dedup Local Selection ---
  const exactGroups = useMemo(() => findExactDuplicates(allEntries), [allEntries]);
  const [keepChoice, setKeepChoice] = useState<Record<string, string>>({});
  const [selectedExactUrls, setSelectedExactUrls] = useState<Set<string>>(new Set());
  const [exitingExactUrls, setExitingExactUrls] = useState<Set<string>>(new Set());
  const [busyExact, setBusyExact] = useState(false);

  useEffect(() => {
    setKeepChoice((prev) => {
      const defaults: Record<string, string> = {};
      for (const g of exactGroups) {
        defaults[g.canonicalUrl] = prev[g.canonicalUrl] ?? g.entries[0]?.bookmark.id ?? '';
      }
      return defaults;
    });
    setSelectedExactUrls(new Set(exactGroups.map((g) => g.canonicalUrl)));
  }, [exactGroups]);

  // --- Semantic UI Local States ---
  const [semanticRawOpen, setSemanticRawOpen] = useState(false);
  const [semanticThinkingExpanded, setSemanticThinkingExpanded] = useState(false);
  const [exitingSemanticGroupIds, setExitingSemanticGroupIds] = useState<Set<string>>(new Set());
  const [busySemanticDelete, setBusySemanticDelete] = useState(false);
  const thinkingBoxRef = useRef<HTMLDivElement | null>(null);
  const semanticElapsed = useElapsedSeconds(jobs.semanticStartedAt, jobs.semanticRunning);

  useEffect(() => {
    if (thinkingBoxRef.current) {
      thinkingBoxRef.current.scrollTop = thinkingBoxRef.current.scrollHeight;
    }
  }, [jobs.semanticThinking]);

  // --- Recommendations UI Local States ---
  const [recBookmarkFilter, setRecBookmarkFilter] = useState('');
  const [recRawOpen, setRecRawOpen] = useState(false);
  const [exitingRecUrls, setExitingRecUrls] = useState<Set<string>>(new Set());
  const [openSaveMenuUrl, setOpenSaveMenuUrl] = useState<string | null>(null);
  const [savingRecUrl, setSavingRecUrl] = useState<string | null>(null);
  const recThinkingRef = useRef<HTMLDivElement | null>(null);
  const recElapsed = useElapsedSeconds(jobs.recStartedAt, jobs.recRunning);

  useEffect(() => {
    if (recThinkingRef.current) {
      recThinkingRef.current.scrollTop = recThinkingRef.current.scrollHeight;
    }
  }, [jobs.recThinking]);

  useEffect(() => {
    setRecBookmarkFilter('');
    setOpenSaveMenuUrl(null);
  }, [jobs.recFolderId]);

  useEffect(() => {
    if (!openSaveMenuUrl) {
      return;
    }
    const closeMenu = () => setOpenSaveMenuUrl(null);
    window.addEventListener('click', closeMenu);
    return () => window.removeEventListener('click', closeMenu);
  }, [openSaveMenuUrl]);

  const scopedSemanticEntries = useMemo(() => {
    if (jobs.semanticScope === 'all') {
      return allEntries;
    }
    const folder = findFolderById(roots, jobs.semanticFolderId);
    return folder
      ? flattenFolder(folder).filter((entry) => !privacyMasks[entry.bookmark.canonicalUrl])
      : [];
  }, [allEntries, jobs.semanticFolderId, jobs.semanticScope, privacyMasks, roots]);

  const estimatedTokens = useMemo(
    () => estimateTokensForEntries(scopedSemanticEntries),
    [scopedSemanticEntries],
  );

  const recFolderEntries = useMemo(() => {
    const folder = findFolderById(roots, jobs.recFolderId);
    return folder
      ? flattenFolder(folder).filter((entry) => !privacyMasks[entry.bookmark.canonicalUrl])
      : [];
  }, [jobs.recFolderId, privacyMasks, roots]);

  const recFolderLabel = useMemo(
    () => allFolders.find((f) => f.id === jobs.recFolderId)?.label ?? '',
    [allFolders, jobs.recFolderId],
  );

  const filteredRecBookmarks = useMemo(() => {
    const q = recBookmarkFilter.trim().toLowerCase();
    if (!q) {
      return recFolderEntries;
    }
    return recFolderEntries.filter(
      (e) => e.bookmark.title.toLowerCase().includes(q) || e.bookmark.url.toLowerCase().includes(q),
    );
  }, [recBookmarkFilter, recFolderEntries]);

  // --- Handlers ---
  const handleMergeExact = async () => {
    if (busyExact || selectedExactUrls.size === 0) {
      return;
    }
    const targets: { keepId: string; removeIds: string[] }[] = [];
    const urlsToExit: string[] = [];

    for (const group of exactGroups) {
      if (!selectedExactUrls.has(group.canonicalUrl)) {
        continue;
      }
      const keepId = keepChoice[group.canonicalUrl] ?? group.entries[0]?.bookmark.id;
      if (!keepId) {
        continue;
      }
      const removeIds = group.entries.map((e) => e.bookmark.id).filter((id) => id !== keepId);
      if (removeIds.length > 0) {
        targets.push({ keepId, removeIds });
        urlsToExit.push(group.canonicalUrl);
      }
    }

    if (targets.length === 0) {
      return;
    }

    setBusyExact(true);
    setExitingExactUrls(new Set(urlsToExit));
    await new Promise((resolve) => window.setTimeout(resolve, 210));
    try {
      const snapshot = await mergeDuplicateGroupsWithSnapshot(targets);
      await onRefresh();
      if (snapshot) {
        jobs.pushUndoToast({
          message: dict.aiDedupDoneToast(snapshot.items.length),
          snapshot,
        });
      }
    } catch (err) {
      await onRefresh();
      jobs.pushUndoToast({
        message: err instanceof MissingKeepBookmarkError ? dict.aiSemanticStaleKeeperError : String(err),
        snapshot: null,
      });
    } finally {
      setExitingExactUrls(new Set());
      setBusyExact(false);
    }
  };

  const handleApplySemanticDelete = async () => {
    if (busySemanticDelete || jobs.semanticRunning || jobs.semanticCheckedRemoveIds.size === 0) {
      return;
    }
    const liveIds = new Set(allEntries.map((e) => e.bookmark.id));
    const plan = resolveSemanticDeletePlan(jobs.semanticGroups, jobs.semanticCheckedRemoveIds, liveIds);
    if (!plan.ok) {
      await jobs.applySemanticDelete();
      return;
    }

    setBusySemanticDelete(true);
    setExitingSemanticGroupIds(new Set(plan.actedGroupIds));
    await new Promise((resolve) => window.setTimeout(resolve, 210));
    try {
      await jobs.applySemanticDelete();
    } finally {
      setExitingSemanticGroupIds(new Set());
      setBusySemanticDelete(false);
    }
  };

  const handleDismissRecommendation = (url: string) => {
    setExitingRecUrls((prev) => new Set(prev).add(url));
    window.setTimeout(() => {
      jobs.dismissRecommendation(url);
      setExitingRecUrls((prev) => {
        const next = new Set(prev);
        next.delete(url);
        return next;
      });
    }, 200);
  };

  const handleSaveRecToFolder = async (rec: SiteRecommendation, targetFolderId: string) => {
    if (savingRecUrl === rec.url) {
      return;
    }
    setOpenSaveMenuUrl(null);
    setSavingRecUrl(rec.url);
    try {
      await jobs.saveRecommendation(rec, targetFolderId);
    } finally {
      setSavingRecUrl(null);
    }
  };

  const activeError =
    displayedSubTab === 'semantic'
      ? jobs.semanticError
      : displayedSubTab === 'recommend'
        ? jobs.recError
        : null;
  const activeOllamaCors =
    displayedSubTab === 'semantic'
      ? jobs.semanticOllamaCors
      : displayedSubTab === 'recommend'
        ? jobs.recOllamaCors
        : false;
  const errorPresence = usePresence(Boolean(activeError), 150);
  const retainedError = useRetainedValue(activeError, errorPresence.mounted);
  const checkpointOpen = Boolean(jobs.semanticCheckpoint && !jobs.semanticRunning);
  const checkpointPresence = usePresence(checkpointOpen, 240);
  const retainedCheckpoint = useRetainedValue(jobs.semanticCheckpoint, checkpointPresence.mounted);

  const semanticStageText = (() => {
    const { done, total, currentBatchSize } = jobs.semanticProgress;
    const currentBatch = Math.min(total, done + 1);
    if (jobs.semanticStage === 'preparing') return dict.aiStagePreparing;
    if (jobs.semanticStage === 'sending') return dict.aiStageSending(currentBatch, total, currentBatchSize);
    if (jobs.semanticStage === 'thinking') {
      return `${dict.aiStageSending(currentBatch, total, currentBatchSize)} · ${dict.aiStageThinking}`;
    }
    if (jobs.semanticStage === 'streaming') {
      return `${dict.aiStageSending(currentBatch, total, currentBatchSize)} · ${dict.aiStageStreaming}`;
    }
    if (jobs.semanticStage === 'parsing') return dict.aiStageParsing;
    return '';
  })();

  const semanticPercent =
    jobs.semanticProgress.total > 0
      ? Math.min(
          100,
          Math.round(
            ((jobs.semanticProgress.done + (jobs.semanticRunning ? 0.35 : 0)) / jobs.semanticProgress.total) * 100,
          ),
        )
      : 0;

  const recPercent = (() => {
    if (jobs.recStage === 'generating') return 35;
    if (jobs.recStage === 'probing' && jobs.recProbeProgress.total > 0) {
      return 45 + Math.round((jobs.recProbeProgress.done / jobs.recProbeProgress.total) * 55);
    }
    return jobs.recRunning ? 20 : 100;
  })();

  const tabBtn = (id: AiSubTab, label: string, running: boolean, badge: JobCompletionBadge = null) => {
    const active = jobs.aiSubTab === id;
    return (
      <button
        type="button"
        onClick={() => {
          jobs.setAiSubTab(id);
        }}
        style={{
          backgroundColor: active ? 'var(--bsb-accent-soft)' : 'transparent',
          borderColor: active ? 'var(--bsb-accent)' : 'var(--bsb-border)',
          color: active ? 'var(--bsb-accent)' : 'var(--bsb-muted)',
        }}
        className="bsb-btn px-3.5 py-2 rounded-xl border text-[12.5px] font-medium cursor-pointer inline-flex items-center gap-2 hover:text-[var(--bsb-fg)]"
      >
        <span>{label}</span>
        {running ? (
          <span className="relative flex h-2 w-2">
            <span
              style={{ backgroundColor: 'var(--bsb-accent)' }}
              className="bsb-orb-pulse absolute inset-0 rounded-full"
            />
            <span
              style={{ backgroundColor: 'var(--bsb-accent)' }}
              className="relative inline-flex h-2 w-2 rounded-full"
            />
          </span>
        ) : badge === 'done' ? (
          <CheckCircle2 size={13} className="text-[var(--bsb-success)] shrink-0" />
        ) : badge === 'error' ? (
          <AlertCircle size={13} className="text-[var(--bsb-danger)] shrink-0" />
        ) : null}
      </button>
    );
  };

  const showExactDock = displayedSubTab === 'exact' && exactGroups.length > 0;
  const showSemanticDock = displayedSubTab === 'semantic' && jobs.semanticGroups.length > 0;
  const exactTotalRemovable = useMemo(() => {
    let count = 0;
    for (const g of exactGroups) {
      if (selectedExactUrls.has(g.canonicalUrl)) {
        count += Math.max(0, g.entries.length - 1);
      }
    }
    return count;
  }, [exactGroups, selectedExactUrls]);

  return (
    <div className="relative h-full flex flex-col overflow-hidden">
      <div className="bsb-scroll flex-1 overflow-y-auto p-6 pb-28 space-y-5 max-w-[1100px] w-full">
        {/* Sub-tab Strip */}
        <div className="flex flex-wrap items-center gap-2">
          {tabBtn('exact', `${dict.aiExactTab} (${exactGroups.length})`, false, null)}
          {tabBtn('semantic', dict.aiSemanticTab, jobs.semanticRunning, jobs.semanticBadge)}
          {tabBtn('recommend', dict.aiRecommendTab, jobs.recRunning, jobs.recBadge)}
        </div>

        {/* Error Banner */}
        {errorPresence.mounted && retainedError ? (
          <div
            data-bsb-motion="banner"
            data-bsb-state={errorPresence.state}
            style={{
              backgroundColor: 'var(--bsb-danger-soft)',
              borderColor: 'var(--bsb-danger)',
              color: 'var(--bsb-danger)',
            }}
            className="bsb-motion rounded-xl border p-3.5 text-[12.5px] space-y-2"
          >
            <div className="flex items-center justify-between gap-2 font-medium">
              <span className="flex items-center gap-2">
                <AlertTriangle size={15} className="shrink-0" />
                <span>{retainedError}</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  if (displayedSubTab === 'semantic') jobs.clearSemanticError();
                  if (displayedSubTab === 'recommend') jobs.clearRecError();
                }}
                className="bsb-btn p-1 rounded-md opacity-80 hover:opacity-100 cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>
            {activeOllamaCors ? (
              <div className="text-[11.5px] text-[var(--bsb-fg)] space-y-1.5 pt-1">
                <div>{dict.settingsOllamaGuide}</div>
                <pre
                  style={{ backgroundColor: 'var(--bsb-surface-solid)', borderColor: 'var(--bsb-border)' }}
                  className="p-2.5 rounded-lg border font-mono text-[11px] overflow-x-auto"
                >
                  {`# macOS\nlaunchctl setenv OLLAMA_ORIGINS "chrome-extension://*,moz-extension://*"\n\n# Windows (PowerShell)\n[Environment]::SetEnvironmentVariable("OLLAMA_ORIGINS", "chrome-extension://*,moz-extension://*", "User")`}
                </pre>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Active AI Model Status Banner */}
        <Collapse open={displayedSubTab !== 'exact'}>
          {modelReady ? (
            <div
              style={{ backgroundColor: 'var(--bsb-surface-solid)', borderColor: 'var(--bsb-border)' }}
              className="rounded-xl border px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px]"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  style={{ backgroundColor: 'var(--bsb-success)' }}
                  className="w-2 h-2 rounded-full shrink-0"
                />
                <span className="text-[var(--bsb-muted)]">{dict.aiModelReadyPrefix}:</span>
                <span className="font-semibold text-[var(--bsb-fg)]">{activeProviderLabel}</span>
                <span className="font-mono text-[11.5px] text-[var(--bsb-muted)] truncate">
                  {byok.model}
                </span>
              </div>
              <button
                type="button"
                onClick={onOpenSettings}
                className="bsb-btn inline-flex items-center gap-1 text-[var(--bsb-accent)] hover:underline cursor-pointer shrink-0 font-medium"
              >
                <Settings size={13} />
                <span>{dict.navSettings}</span>
              </button>
            </div>
          ) : (
            <div
              style={{
                backgroundColor: 'var(--bsb-warning-soft)',
                borderColor: 'var(--bsb-warning)',
              }}
              className="rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-[12.5px]"
            >
              <span className="text-[var(--bsb-fg)]">{dict.aiModelNotConfigured}</span>
              <button
                type="button"
                onClick={onOpenSettings}
                style={{ backgroundColor: 'var(--bsb-accent)', color: 'var(--bsb-accent-fg)' }}
                className="bsb-btn h-8 px-3.5 rounded-lg text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Settings size={13} />
                <span>{dict.aiGoConfigModel}</span>
              </button>
            </div>
          )}
        </Collapse>

        {/* Sub-tab Body with Interruptible Bezier Transition */}
        <div
          key={displayedSubTab}
          data-bsb-motion="view"
          data-bsb-state={subTabMotionState}
          className="bsb-motion"
        >
          {/* 1. Local Exact Dedup */}
          {displayedSubTab === 'exact' ? (
            <div className="space-y-4">
              <div className="text-[12.5px] text-[var(--bsb-muted)]">{dict.aiExactScanDesc}</div>

              {exactGroups.length === 0 ? (
                <div
                  style={{ backgroundColor: 'var(--bsb-surface-solid)', borderColor: 'var(--bsb-border)' }}
                  className="bsb-animate-card rounded-2xl border p-12 text-center text-[13px] text-[var(--bsb-muted)]"
                >
                  {dict.aiNoExactDup}
                </div>
              ) : (
                <div className="space-y-3">
                  {exactGroups.map((group, idx) => {
                    const checked = selectedExactUrls.has(group.canonicalUrl);
                    const keptId = keepChoice[group.canonicalUrl] ?? group.entries[0]?.bookmark.id;
                    const exiting = exitingExactUrls.has(group.canonicalUrl);
                    return (
                      <div
                        key={group.canonicalUrl}
                        data-collapsed={exiting ? 'true' : 'false'}
                        className="bsb-collapse"
                      >
                        <div className="bsb-collapse-inner">
                          <div
                            style={{
                              backgroundColor: 'var(--bsb-surface-solid)',
                              borderColor: 'var(--bsb-border)',
                              ...getStaggerStyle(idx),
                            }}
                            className="bsb-animate-card bsb-card-interactive rounded-xl border p-4 space-y-2.5"
                          >
                            <label className="flex items-center gap-2.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  const next = new Set(selectedExactUrls);
                                  if (e.target.checked) next.add(group.canonicalUrl);
                                  if (!e.target.checked) next.delete(group.canonicalUrl);
                                  setSelectedExactUrls(next);
                                }}
                                className="accent-[var(--bsb-accent)]"
                              />
                              <span className="font-mono text-[12px] text-[var(--bsb-accent)] truncate">
                                {group.canonicalUrl}
                              </span>
                            </label>
                            <div className="space-y-1.5 pl-6">
                              {group.entries.map((entry) => (
                                <label
                                  key={entry.bookmark.id}
                                  style={{
                                    backgroundColor:
                                      keptId === entry.bookmark.id
                                        ? 'var(--bsb-accent-soft)'
                                        : 'var(--bsb-surface-subtle)',
                                    borderColor:
                                      keptId === entry.bookmark.id ? 'var(--bsb-accent)' : 'var(--bsb-border)',
                                  }}
                                  className="bsb-chip flex items-center justify-between gap-3 px-3 py-2 rounded-lg border text-[12px] cursor-pointer"
                                >
                                  <span className="flex items-center gap-2 min-w-0">
                                    <input
                                      type="radio"
                                      name={`keep-${group.canonicalUrl}`}
                                      checked={keptId === entry.bookmark.id}
                                      onChange={() =>
                                        setKeepChoice((prev) => ({
                                          ...prev,
                                          [group.canonicalUrl]: entry.bookmark.id,
                                        }))
                                      }
                                      className="accent-[var(--bsb-accent)]"
                                    />
                                    <span className="font-medium truncate">{entry.bookmark.title}</span>
                                  </span>
                                  <span className="text-[11px] text-[var(--bsb-muted)] shrink-0">
                                    {entry.folderLabel}
                                  </span>
                                </label>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : null}

          {/* 2. BYOK Semantic Dedup */}
          {displayedSubTab === 'semantic' ? (
            <div className="space-y-4">
              {/* Scope & Action Toolbar */}
              <div
                style={{ backgroundColor: 'var(--bsb-surface-solid)', borderColor: 'var(--bsb-border)' }}
                className="rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    disabled={jobs.semanticRunning}
                    value={jobs.semanticScope}
                    onChange={(e) => jobs.setSemanticScope(e.target.value as SemanticDedupScope)}
                    style={{
                      backgroundColor: 'var(--bsb-surface-subtle)',
                      borderColor: 'var(--bsb-border-strong)',
                    }}
                    className="bsb-input h-9 px-3 rounded-lg border text-[12.5px] outline-none disabled:opacity-55 disabled:cursor-not-allowed"
                  >
                    <option value="folder">{dict.aiScopeFolder}</option>
                    <option value="all">{dict.aiScopeAll}</option>
                  </select>

                  {jobs.semanticScope === 'folder' ? (
                    <select
                      disabled={jobs.semanticRunning}
                      value={jobs.semanticFolderId}
                      onChange={(e) => jobs.setSemanticFolderId(e.target.value)}
                      style={{
                        backgroundColor: 'var(--bsb-surface-subtle)',
                        borderColor: 'var(--bsb-border-strong)',
                      }}
                      className="bsb-input h-9 px-3 rounded-lg border text-[12.5px] max-w-[280px] outline-none disabled:opacity-55 disabled:cursor-not-allowed"
                    >
                      {allFolders.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.label} ({folderCounts.get(f.id) ?? 0})
                        </option>
                      ))}
                    </select>
                  ) : null}

                  <span className="text-[12px] text-[var(--bsb-muted)] tabular-nums">
                    {dict.aiEstimateMeta(scopedSemanticEntries.length, estimatedTokens)}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {jobs.semanticRunning ? (
                    <button
                      type="button"
                      onClick={jobs.stopSemanticDedup}
                      style={{ backgroundColor: 'var(--bsb-danger-soft)', color: 'var(--bsb-danger)' }}
                      className="bsb-btn h-9 px-4 rounded-xl text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Square size={13} />
                      <span className="tabular-nums">
                        {dict.aiCancelJob} ({jobs.semanticProgress.done}/{jobs.semanticProgress.total})
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={scopedSemanticEntries.length < 2}
                      onClick={() => {
                        jobs.startSemanticDedup(false).catch(() => undefined);
                      }}
                      style={{ backgroundColor: 'var(--bsb-accent)', color: 'var(--bsb-accent-fg)' }}
                      className="bsb-btn h-9 px-4 rounded-xl text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                    >
                      <Sparkles size={14} />
                      <span>{dict.aiStartSemantic}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Scoped Resumable Checkpoint Banner */}
              <Collapse open={Boolean(jobs.semanticCheckpoint && !jobs.semanticRunning)}>
                {retainedCheckpoint ? (
                  <div
                    style={{
                      backgroundColor: 'var(--bsb-accent-soft)',
                      borderColor: 'var(--bsb-accent)',
                    }}
                    className="rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-[12.5px]"
                  >
                    <span className="font-medium text-[var(--bsb-fg)] tabular-nums">
                      {dict.aiCheckpointLabel(
                        retainedCheckpoint.folderLabel,
                        retainedCheckpoint.completedBatches,
                        retainedCheckpoint.totalBatches,
                      )}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          jobs.startSemanticDedup(true).catch(() => undefined);
                        }}
                        style={{ backgroundColor: 'var(--bsb-accent)', color: 'var(--bsb-accent-fg)' }}
                        className="bsb-btn h-8 px-3.5 rounded-lg text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Play size={12.5} />
                        <span>{dict.aiResumeCheckpoint}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          jobs.discardSemanticCheckpoint().catch(() => undefined);
                        }}
                        style={{
                          backgroundColor: 'var(--bsb-surface-solid)',
                          borderColor: 'var(--bsb-border-strong)',
                        }}
                        className="bsb-btn h-8 px-3 rounded-lg border text-[12px] text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] cursor-pointer"
                      >
                        {dict.aiDiscardCheckpoint}
                      </button>
                    </div>
                  </div>
                ) : null}
              </Collapse>

              {/* Live AI Process Panel (Progress + Streaming Reasoning + Batch Log) */}
              <Collapse open={jobs.semanticRunning || jobs.semanticLogs.length > 0}>
                <div
                  style={{
                    backgroundColor: 'var(--bsb-surface-solid)',
                    borderColor: jobs.semanticRunning ? 'var(--bsb-accent)' : 'var(--bsb-border)',
                  }}
                  className="rounded-2xl border p-4 space-y-3 transition-colors duration-300"
                >
                  {jobs.semanticRunning ? (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                        <div className="flex items-center gap-2.5 min-w-0">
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
                          <span className="font-medium text-[var(--bsb-fg)] truncate">{semanticStageText}</span>
                        </div>

                        <div className="flex items-center gap-3 text-[11.5px] font-mono tabular-nums text-[var(--bsb-muted)] shrink-0">
                          {jobs.semanticStream.length > 0 ? (
                            <span>{dict.aiStreamChars(jobs.semanticStream.length)}</span>
                          ) : null}
                          <span>{formatDuration(semanticElapsed)}</span>
                          <span className="text-[var(--bsb-accent)] font-semibold">
                            {jobs.semanticProgress.done}/{jobs.semanticProgress.total}
                          </span>
                        </div>
                      </div>

                      {/* Fluid Shimmer Progress Bar */}
                      <div
                        style={{ backgroundColor: 'var(--bsb-surface-subtle)' }}
                        className="h-2 w-full rounded-full overflow-hidden"
                      >
                        <div
                          style={{
                            width: `${Math.max(6, semanticPercent)}%`,
                            backgroundColor: 'var(--bsb-accent)',
                          }}
                          className="bsb-progress-fill bsb-shimmer-track h-full rounded-full"
                        />
                      </div>

                      {/* Natural-Language Thinking Stream */}
                      <Collapse open={jobs.semanticThinking.length > 0}>
                        <div
                          style={{
                            backgroundColor: 'var(--bsb-surface-subtle)',
                            borderColor: 'var(--bsb-border)',
                          }}
                          className="rounded-xl border p-3 space-y-1.5"
                        >
                          <div className="flex items-center justify-between text-[11px] text-[var(--bsb-muted)]">
                            <span className="font-medium">{dict.aiThinkingTitle}</span>
                            <button
                              type="button"
                              onClick={() => setSemanticThinkingExpanded((v) => !v)}
                              className="bsb-btn text-[var(--bsb-accent)] hover:underline cursor-pointer"
                            >
                              {semanticThinkingExpanded ? dict.aiStreamRawHide : dict.aiStreamRawToggle}
                            </button>
                          </div>
                          <div
                            ref={thinkingBoxRef}
                            className={`bsb-scroll overflow-y-auto text-[11.5px] leading-relaxed text-[var(--bsb-muted)] whitespace-pre-wrap ${
                              semanticThinkingExpanded ? 'max-h-[220px]' : 'max-h-[76px]'
                            }`}
                          >
                            {jobs.semanticThinking}
                          </div>
                        </div>
                      </Collapse>

                      {/* Collapsible Raw Output Stream */}
                      {jobs.semanticStream.length > 0 ? (
                        <div className="space-y-1.5">
                          <button
                            type="button"
                            onClick={() => setSemanticRawOpen((v) => !v)}
                            className="bsb-btn inline-flex items-center gap-1 text-[11.5px] text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] cursor-pointer"
                          >
                            <ChevronDown
                              size={13}
                              className={`transition-transform duration-200 ${semanticRawOpen ? 'rotate-180' : ''}`}
                            />
                            <span>{semanticRawOpen ? dict.aiStreamRawHide : dict.aiStreamRawToggle}</span>
                          </button>
                          <Collapse open={semanticRawOpen}>
                            <pre
                              style={{
                                backgroundColor: 'var(--bsb-surface-subtle)',
                                borderColor: 'var(--bsb-border)',
                              }}
                              className="bsb-scroll max-h-[140px] overflow-y-auto rounded-xl border p-2.5 font-mono text-[11px] text-[var(--bsb-muted)] whitespace-pre-wrap break-all m-0"
                            >
                              {jobs.semanticStream}
                            </pre>
                          </Collapse>
                        </div>
                      ) : null}
                    </>
                  ) : null}

                  {/* Batch Completion Feed */}
                  {jobs.semanticLogs.length > 0 ? (
                    <div className="space-y-1 pt-0.5">
                      {jobs.semanticLogs.slice(-4).map((entry) => (
                        <div
                          key={entry.id}
                          className="bsb-animate-stream-line flex items-center gap-2 text-[11.5px]"
                        >
                          <span
                            style={{
                              backgroundColor:
                                entry.tone === 'accent' ? 'var(--bsb-accent)' : 'var(--bsb-border-strong)',
                            }}
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                          />
                          <span
                            className={
                              entry.tone === 'accent'
                                ? 'text-[var(--bsb-fg)] font-medium'
                                : 'text-[var(--bsb-muted)]'
                            }
                          >
                            {entry.text}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              </Collapse>

              {/* Waiting Shimmer Skeleton before First Group Arrives */}
              <Collapse open={jobs.semanticRunning && jobs.semanticGroups.length === 0}>
                <div className="space-y-2.5">
                  {[0, 1].map((n) => (
                    <div
                      key={n}
                      style={{
                        backgroundColor: 'var(--bsb-surface-solid)',
                        borderColor: 'var(--bsb-border)',
                      }}
                      className="rounded-xl border p-4 space-y-2.5"
                    >
                      <div
                        style={{ backgroundColor: 'var(--bsb-surface-subtle)' }}
                        className="bsb-shimmer-track h-3.5 w-44 rounded-md"
                      />
                      <div
                        style={{ backgroundColor: 'var(--bsb-surface-subtle)' }}
                        className="bsb-shimmer-track h-9 w-full rounded-lg"
                      />
                      <div
                        style={{ backgroundColor: 'var(--bsb-surface-subtle)' }}
                        className="bsb-shimmer-track h-9 w-11/12 rounded-lg"
                      />
                    </div>
                  ))}
                </div>
              </Collapse>

              {/* Completed Empty State */}
              {!jobs.semanticRunning && jobs.semanticCompletedOnce && jobs.semanticGroups.length === 0 ? (
                <div
                  style={{ backgroundColor: 'var(--bsb-surface-solid)', borderColor: 'var(--bsb-border)' }}
                  className="bsb-animate-card rounded-2xl border p-10 text-center text-[13px] text-[var(--bsb-muted)]"
                >
                  {dict.aiSemanticNoResult}
                </div>
              ) : null}

              {/* Discovered Semantic Duplicate Groups */}
              {jobs.semanticGroups.length > 0 ? (
                <div className="space-y-3">
                  {jobs.semanticGroups.map((group, idx) => {
                    const exiting = exitingSemanticGroupIds.has(group.groupId);
                    return (
                      <div
                        key={group.groupId}
                        data-collapsed={exiting ? 'true' : 'false'}
                        className="bsb-collapse"
                      >
                        <div className="bsb-collapse-inner">
                          <div
                            style={{
                              backgroundColor: 'var(--bsb-surface-solid)',
                              borderColor: 'var(--bsb-border)',
                              ...getStaggerStyle(idx),
                            }}
                            className="bsb-animate-card bsb-card-interactive rounded-xl border p-4 space-y-2.5"
                          >
                            <div className="text-[12.5px] font-medium text-[var(--bsb-accent)]">
                              {group.reason}
                            </div>
                            <div className="space-y-1.5">
                              {group.bookmarkIds.map((id) => {
                                const entry = entryById.get(id);
                                if (!entry) {
                                  return null;
                                }
                                const markedRemove = jobs.semanticCheckedRemoveIds.has(id);
                                return (
                                  <label
                                    key={id}
                                    style={{
                                      backgroundColor: markedRemove
                                        ? 'var(--bsb-danger-soft)'
                                        : 'var(--bsb-surface-subtle)',
                                      borderColor: markedRemove ? 'var(--bsb-danger)' : 'var(--bsb-border)',
                                    }}
                                    className="bsb-chip flex items-center justify-between gap-3 px-3 py-2 rounded-lg border text-[12px] cursor-pointer"
                                  >
                                    <span className="flex items-center gap-2 min-w-0">
                                      <input
                                        type="checkbox"
                                        checked={markedRemove}
                                        onChange={(e) => jobs.toggleSemanticRemoveId(id, e.target.checked)}
                                        className="accent-[var(--bsb-danger)]"
                                      />
                                      <BookmarkIcon
                                        url={entry.bookmark.url}
                                        title={entry.bookmark.title}
                                        cachedFavicons={favicons}
                                        isFirefox={isFirefox}
                                        size={15}
                                      />
                                      <span className="font-medium truncate">{entry.bookmark.title}</span>
                                      <span className="font-mono text-[11px] text-[var(--bsb-muted)] truncate">
                                        {entry.bookmark.url}
                                      </span>
                                    </span>
                                    <span className="text-[11px] text-[var(--bsb-muted)] shrink-0">
                                      {entry.folderLabel}
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* 3. Live-Verified Recommendations (Redesigned Natural Flow) */}
          {displayedSubTab === 'recommend' ? (
            <div className="space-y-4">
              {/* Unified Recommendation Seed Card */}
              <div
                style={{ backgroundColor: 'var(--bsb-surface-solid)', borderColor: 'var(--bsb-border)' }}
                className="rounded-2xl border p-4 space-y-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                    <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--bsb-fg)] shrink-0">
                      <FolderIcon size={15} className="text-[var(--bsb-accent)]" />
                      <span>{dict.aiRecSeedLabel}</span>
                    </span>
                    <select
                      disabled={jobs.recRunning}
                      value={jobs.recFolderId}
                      onChange={(e) => jobs.setRecFolderId(e.target.value)}
                      style={{
                        backgroundColor: 'var(--bsb-surface-subtle)',
                        borderColor: 'var(--bsb-border-strong)',
                      }}
                      className="bsb-input h-9 px-3 rounded-lg border text-[12.5px] max-w-[320px] outline-none disabled:opacity-55 disabled:cursor-not-allowed"
                    >
                      {allFolders.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.label} ({folderCounts.get(f.id) ?? 0})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-2">
                    {jobs.recRunning ? (
                      <button
                        type="button"
                        onClick={jobs.stopRecommendations}
                        style={{ backgroundColor: 'var(--bsb-danger-soft)', color: 'var(--bsb-danger)' }}
                        className="bsb-btn h-9 px-4 rounded-xl text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Square size={13} />
                        <span>{dict.aiCancelJob}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={recFolderEntries.length === 0}
                        onClick={() => {
                          jobs.generateRecommendations(jobs.recHasRun).catch(() => undefined);
                        }}
                        style={{ backgroundColor: 'var(--bsb-accent)', color: 'var(--bsb-accent-fg)' }}
                        className="bsb-btn h-9 px-4 rounded-xl text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                      >
                        {jobs.recHasRun ? <RefreshCw size={14} /> : <Sparkles size={14} />}
                        <span>
                          {jobs.recHasRun ? dict.aiRefreshRecommendations : dict.aiGetRecommendations}
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Inline Bookmark Preview & Optional Focus Chips */}
                {recFolderEntries.length === 0 ? (
                  <div className="text-[12px] text-[var(--bsb-muted)] pt-0.5">{dict.aiRecFolderEmpty}</div>
                ) : (
                  <div
                    style={{ borderColor: 'var(--bsb-border)' }}
                    className="pt-3 border-t space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-[11.5px]">
                        {jobs.recFocusedBookmarkIds.size > 0 ? (
                          <>
                            <span className="font-medium text-[var(--bsb-accent)] tabular-nums">
                              {dict.aiRecFocusedSummary(jobs.recFocusedBookmarkIds.size)}
                            </span>
                            <button
                              type="button"
                              disabled={jobs.recRunning}
                              onClick={jobs.clearRecFocus}
                              className="bsb-btn text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] underline cursor-pointer disabled:opacity-50"
                            >
                              {dict.aiRecClearFocus}
                            </button>
                          </>
                        ) : (
                          <span className="text-[var(--bsb-muted)] tabular-nums">
                            {dict.aiRecFocusHint(recFolderEntries.length)}
                          </span>
                        )}
                      </div>

                      {recFolderEntries.length > 10 ? (
                        <div
                          style={{
                            backgroundColor: 'var(--bsb-surface-subtle)',
                            borderColor: 'var(--bsb-border)',
                          }}
                          className="bsb-input flex items-center gap-1.5 h-7 px-2.5 rounded-lg border w-[210px]"
                        >
                          <Search size={12} className="text-[var(--bsb-muted)] shrink-0" />
                          <input
                            type="text"
                            value={recBookmarkFilter}
                            onChange={(e) => setRecBookmarkFilter(e.target.value)}
                            placeholder={dict.aiRecFilterBookmarks}
                            className="w-full bg-transparent text-[11.5px] outline-none placeholder:text-[var(--bsb-muted)]"
                          />
                          {recBookmarkFilter ? (
                            <button
                              type="button"
                              onClick={() => setRecBookmarkFilter('')}
                              className="text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] cursor-pointer"
                            >
                              <X size={11} />
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>

                    <div className="bsb-scroll flex flex-wrap gap-1.5 max-h-[116px] overflow-y-auto pr-1">
                      {filteredRecBookmarks.slice(0, 40).map((entry) => {
                        const focused = jobs.recFocusedBookmarkIds.has(entry.bookmark.id);
                        return (
                          <button
                            key={entry.bookmark.id}
                            type="button"
                            disabled={jobs.recRunning}
                            onClick={() => jobs.toggleRecFocusedBookmark(entry.bookmark.id)}
                            style={{
                              backgroundColor: focused
                                ? 'var(--bsb-accent-soft)'
                                : 'var(--bsb-surface-subtle)',
                              borderColor: focused ? 'var(--bsb-accent)' : 'var(--bsb-border)',
                              color: focused ? 'var(--bsb-accent)' : 'var(--bsb-fg)',
                            }}
                            className="bsb-chip max-w-[230px] h-7 px-2.5 rounded-lg border text-[11.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-55"
                            title={`${entry.bookmark.title}\n${entry.bookmark.url}`}
                          >
                            <BookmarkIcon
                              url={entry.bookmark.url}
                              title={entry.bookmark.title}
                              cachedFavicons={favicons}
                              isFirefox={isFirefox}
                              size={13}
                            />
                            <span className="truncate">{entry.bookmark.title}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Live Recommendation Generation & Probing Progress */}
              <Collapse open={jobs.recRunning}>
                <div
                  style={{
                    backgroundColor: 'var(--bsb-surface-solid)',
                    borderColor: 'var(--bsb-accent)',
                  }}
                  className="rounded-2xl border p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                    <div className="flex items-center gap-2.5 min-w-0">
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
                      <span className="font-medium text-[var(--bsb-fg)]">
                        {jobs.recStage === 'probing'
                          ? dict.aiRecStageProbing(
                              jobs.recProbeProgress.done,
                              jobs.recProbeProgress.total,
                              jobs.recProbeProgress.alive,
                            )
                          : dict.aiRecStageGenerating}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-[11.5px] font-mono tabular-nums text-[var(--bsb-muted)]">
                      {jobs.recStream.length > 0 && jobs.recStage === 'generating' ? (
                        <span>{dict.aiStreamChars(jobs.recStream.length)}</span>
                      ) : null}
                      <span>{formatDuration(recElapsed)}</span>
                    </div>
                  </div>

                  <div
                    style={{ backgroundColor: 'var(--bsb-surface-subtle)' }}
                    className="h-2 w-full rounded-full overflow-hidden"
                  >
                    <div
                      style={{
                        width: `${recPercent}%`,
                        backgroundColor: 'var(--bsb-accent)',
                      }}
                      className="bsb-progress-fill bsb-shimmer-track h-full rounded-full"
                    />
                  </div>

                  <Collapse open={jobs.recThinking.length > 0 && jobs.recStage === 'generating'}>
                    <div
                      ref={recThinkingRef}
                      style={{
                        backgroundColor: 'var(--bsb-surface-subtle)',
                        borderColor: 'var(--bsb-border)',
                      }}
                      className="bsb-scroll max-h-[76px] overflow-y-auto rounded-xl border p-2.5 text-[11.5px] leading-relaxed text-[var(--bsb-muted)] whitespace-pre-wrap"
                    >
                      {jobs.recThinking}
                    </div>
                  </Collapse>

                  {jobs.recStream.length > 0 && jobs.recStage === 'generating' ? (
                    <div className="space-y-1.5">
                      <button
                        type="button"
                        onClick={() => setRecRawOpen((v) => !v)}
                        className="bsb-btn inline-flex items-center gap-1 text-[11.5px] text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] cursor-pointer"
                      >
                        <ChevronDown
                          size={13}
                          className={`transition-transform duration-200 ${recRawOpen ? 'rotate-180' : ''}`}
                        />
                        <span>{recRawOpen ? dict.aiStreamRawHide : dict.aiStreamRawToggle}</span>
                      </button>
                      <Collapse open={recRawOpen}>
                        <pre
                          style={{
                            backgroundColor: 'var(--bsb-surface-subtle)',
                            borderColor: 'var(--bsb-border)',
                          }}
                          className="bsb-scroll max-h-[120px] overflow-y-auto rounded-xl border p-2.5 font-mono text-[11px] text-[var(--bsb-muted)] whitespace-pre-wrap break-all m-0"
                        >
                          {jobs.recStream}
                        </pre>
                      </Collapse>
                    </div>
                  ) : null}
                </div>
              </Collapse>

              {/* Probe Result Summary */}
              {!jobs.recRunning && jobs.recHasRun && jobs.recProbeProgress.total > 0 ? (
                <div className="text-[12px] text-[var(--bsb-muted)] tabular-nums px-0.5">
                  {dict.aiRecProbeSummary(jobs.recProbeProgress.total, jobs.recommendations.length)}
                </div>
              ) : null}

              {/* Skeleton Cards While Waiting for First Verified Recommendation */}
              <Collapse open={jobs.recRunning && jobs.recommendations.length === 0}>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {[0, 1, 2, 3].map((n) => (
                    <div
                      key={n}
                      style={{
                        backgroundColor: 'var(--bsb-surface-solid)',
                        borderColor: 'var(--bsb-border)',
                      }}
                      className="rounded-xl border p-4 space-y-3"
                    >
                      <div className="flex items-center gap-2.5">
                        <div
                          style={{ backgroundColor: 'var(--bsb-surface-subtle)' }}
                          className="bsb-shimmer-track w-7 h-7 rounded-lg shrink-0"
                        />
                        <div className="flex-1 space-y-1.5">
                          <div
                            style={{ backgroundColor: 'var(--bsb-surface-subtle)' }}
                            className="bsb-shimmer-track h-3.5 w-2/3 rounded-md"
                          />
                          <div
                            style={{ backgroundColor: 'var(--bsb-surface-subtle)' }}
                            className="bsb-shimmer-track h-2.5 w-1/2 rounded-md"
                          />
                        </div>
                      </div>
                      <div
                        style={{ backgroundColor: 'var(--bsb-surface-subtle)' }}
                        className="bsb-shimmer-track h-8 w-full rounded-lg"
                      />
                      <div
                        style={{ backgroundColor: 'var(--bsb-surface-subtle)' }}
                        className="bsb-shimmer-track h-8 w-full rounded-lg"
                      />
                    </div>
                  ))}
                </div>
              </Collapse>

              {/* Empty Verified State */}
              {!jobs.recRunning && jobs.recHasRun && jobs.recommendations.length === 0 ? (
                <div
                  style={{ backgroundColor: 'var(--bsb-surface-solid)', borderColor: 'var(--bsb-border)' }}
                  className="bsb-animate-card rounded-2xl border p-10 text-center text-[13px] text-[var(--bsb-muted)]"
                >
                  {dict.aiRecEmptyVerified}
                </div>
              ) : null}

              {/* Verified Recommendation Cards with Bezier Enter & Exit */}
              {jobs.recommendations.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {jobs.recommendations.map((rec, idx) => {
                    const saved = jobs.savedRecUrls.has(rec.url);
                    const exiting = exitingRecUrls.has(rec.url);
                    const menuOpen = openSaveMenuUrl === rec.url;
                    const saving = savingRecUrl === rec.url;
                    const defaultFolderTitle = shortFolderTitle(recFolderLabel);

                    return (
                      <div
                        key={rec.url}
                        data-bsb-motion="card"
                        data-bsb-state={exiting ? 'exiting' : 'entering'}
                        style={{
                          backgroundColor: 'var(--bsb-surface-solid)',
                          borderColor: 'var(--bsb-border)',
                          ...getStaggerStyle(idx, 45, 12),
                        }}
                        className="bsb-motion bsb-card-interactive relative rounded-2xl border p-4 flex flex-col justify-between gap-3.5"
                      >
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-2.5">
                            <a
                              href={rec.url}
                              target="_blank"
                              rel="noreferrer"
                              className="group flex items-start gap-2.5 min-w-0 flex-1"
                            >
                              <div
                                style={{
                                  backgroundColor: 'var(--bsb-surface-subtle)',
                                  borderColor: 'var(--bsb-border)',
                                }}
                                className="w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 mt-0.5"
                              >
                                <BookmarkIcon
                                  url={rec.url}
                                  title={rec.title}
                                  cachedFavicons={favicons}
                                  isFirefox={isFirefox}
                                  size={16}
                                />
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-semibold text-[13.5px] group-hover:text-[var(--bsb-accent)] transition-colors truncate">
                                    {rec.title}
                                  </span>
                                  <ExternalLink
                                    size={12}
                                    className="text-[var(--bsb-muted)] opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
                                  />
                                </div>
                                <div className="flex items-center gap-1.5 mt-0.5 text-[11px] font-mono text-[var(--bsb-muted)]">
                                  <span
                                    style={{ backgroundColor: 'var(--bsb-success)' }}
                                    className="w-1.5 h-1.5 rounded-full shrink-0"
                                  />
                                  <span className="truncate">{extractDomain(rec.url)}</span>
                                </div>
                              </div>
                            </a>

                            <button
                              type="button"
                              title={dict.aiRecDismiss}
                              aria-label={dict.aiRecDismiss}
                              onClick={() => handleDismissRecommendation(rec.url)}
                              className="bsb-btn p-1 rounded-lg text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] hover:bg-[var(--bsb-surface-hover)] cursor-pointer shrink-0"
                            >
                              <X size={14} />
                            </button>
                          </div>

                          <p className="text-[12px] leading-relaxed text-[var(--bsb-muted)] m-0">
                            {rec.reason}
                          </p>
                        </div>

                        {/* Split Save Button: 1-Click to Source Folder + Optional Folder Picker */}
                        <div className="relative flex items-stretch gap-1">
                          <button
                            type="button"
                            disabled={saved || saving}
                            onClick={() => {
                              handleSaveRecToFolder(rec, jobs.recFolderId).catch(() => undefined);
                            }}
                            style={{
                              backgroundColor: saved
                                ? 'var(--bsb-success-soft)'
                                : 'var(--bsb-surface-subtle)',
                              borderColor: saved ? 'var(--bsb-success)' : 'var(--bsb-border-strong)',
                              color: saved ? 'var(--bsb-success)' : 'var(--bsb-fg)',
                            }}
                            className="bsb-btn flex-1 min-w-0 h-8.5 px-3 rounded-lg border text-[12px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-default"
                          >
                            {saving ? (
                              <Loader2 size={13} className="animate-spin shrink-0" />
                            ) : saved ? (
                              <BookmarkCheck size={13.5} className="shrink-0" />
                            ) : (
                              <BookmarkPlus size={13.5} className="shrink-0" />
                            )}
                            <span className="truncate">
                              {saved ? dict.bookmarked : dict.aiRecSaveToFolder(defaultFolderTitle)}
                            </span>
                          </button>

                          {!saved ? (
                            <button
                              type="button"
                              aria-label={dict.aiRecSaveToOther}
                              title={dict.aiRecSaveToOther}
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenSaveMenuUrl(menuOpen ? null : rec.url);
                              }}
                              style={{
                                backgroundColor: 'var(--bsb-surface-subtle)',
                                borderColor: menuOpen ? 'var(--bsb-accent)' : 'var(--bsb-border-strong)',
                                color: menuOpen ? 'var(--bsb-accent)' : 'var(--bsb-muted)',
                              }}
                              className="bsb-btn w-8.5 h-8.5 rounded-lg border inline-flex items-center justify-center cursor-pointer shrink-0 hover:text-[var(--bsb-fg)]"
                            >
                              <ChevronDown
                                size={14}
                                className={`transition-transform duration-200 ${menuOpen ? 'rotate-180' : ''}`}
                              />
                            </button>
                          ) : null}

                          <Presence
                            present={menuOpen}
                            variant="popover"
                            className="absolute right-0 bottom-full mb-1.5 z-40 w-[240px]"
                          >
                            <div
                              onClick={(e) => e.stopPropagation()}
                              style={{
                                backgroundColor: 'var(--bsb-surface)',
                                borderColor: 'var(--bsb-border-strong)',
                                boxShadow: 'var(--bsb-shadow)',
                                backdropFilter: 'blur(16px)',
                              }}
                              className="bsb-scroll max-h-[210px] overflow-y-auto rounded-xl border p-1.5 space-y-0.5"
                            >
                              {allFolders.map((folder) => {
                                const isDefault = folder.id === jobs.recFolderId;
                                return (
                                  <button
                                    key={folder.id}
                                    type="button"
                                    onClick={() => {
                                      handleSaveRecToFolder(rec, folder.id).catch(() => undefined);
                                    }}
                                    className="bsb-panel-item w-full px-2.5 py-1.5 rounded-lg border text-left text-[12px] flex items-center justify-between gap-2 cursor-pointer"
                                  >
                                    <span className="truncate">{folder.label}</span>
                                    {isDefault ? (
                                      <Check size={12} className="text-[var(--bsb-accent)] shrink-0" />
                                    ) : null}
                                  </button>
                                );
                              })}
                            </div>
                          </Presence>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {/* Floating Bottom Action Dock — Local Exact Dedup */}
      <FloatingActionDock
        visible={showExactDock}
        summary={dict.dockSelectedCount(exactTotalRemovable)}
        secondaryActions={
          <button
            type="button"
            onClick={() => {
              if (selectedExactUrls.size === exactGroups.length) {
                setSelectedExactUrls(new Set());
                return;
              }
              setSelectedExactUrls(new Set(exactGroups.map((g) => g.canonicalUrl)));
            }}
            style={{ borderColor: 'var(--bsb-border-strong)' }}
            className="bsb-btn h-8.5 px-3 rounded-xl border text-[12px] font-medium text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] cursor-pointer"
          >
            {selectedExactUrls.size === exactGroups.length ? dict.healthUnselectAll : dict.healthSelectAll}
          </button>
        }
        primaryAction={
          <button
            type="button"
            disabled={busyExact || selectedExactUrls.size === 0}
            onClick={() => {
              handleMergeExact().catch(() => undefined);
            }}
            style={{ backgroundColor: 'var(--bsb-accent)', color: 'var(--bsb-accent-fg)' }}
            className="bsb-btn h-8.5 px-4 rounded-xl text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
          >
            {busyExact ? <Loader2 size={14} className="animate-spin" /> : <CopyCheck size={14} />}
            <span>{dict.aiMergeSelected}</span>
          </button>
        }
      />

      {/* Floating Bottom Action Dock — AI Semantic Dedup */}
      <FloatingActionDock
        visible={showSemanticDock}
        summary={dict.dockSelectedCount(jobs.semanticCheckedRemoveIds.size)}
        hint={jobs.semanticRunning ? dict.aiWaitBeforeDelete : null}
        secondaryActions={
          <>
            <button
              type="button"
              onClick={jobs.resetSemanticRecommendedSelection}
              style={{ borderColor: 'var(--bsb-border-strong)' }}
              className="bsb-btn h-8.5 px-3 rounded-xl border text-[12px] font-medium text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw size={12.5} />
              <span>{dict.aiSelectAllRecommended}</span>
            </button>
            <button
              type="button"
              disabled={jobs.semanticCheckedRemoveIds.size === 0}
              onClick={jobs.clearSemanticSelection}
              style={{ borderColor: 'var(--bsb-border-strong)' }}
              className="bsb-btn h-8.5 px-3 rounded-xl border text-[12px] font-medium text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] cursor-pointer disabled:opacity-40"
            >
              {dict.aiClearSelection}
            </button>
          </>
        }
        primaryAction={
          <button
            type="button"
            disabled={busySemanticDelete || jobs.semanticRunning || jobs.semanticCheckedRemoveIds.size === 0}
            onClick={() => {
              handleApplySemanticDelete().catch(() => undefined);
            }}
            style={{ backgroundColor: 'var(--bsb-danger)', color: '#fff' }}
            className="bsb-btn h-8.5 px-4 rounded-xl text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
          >
            {busySemanticDelete ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
            <span className="tabular-nums">
              {dict.aiDeleteSelected} ({jobs.semanticCheckedRemoveIds.size})
            </span>
          </button>
        }
      />
    </div>
  );
}
