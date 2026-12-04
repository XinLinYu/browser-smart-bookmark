import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { isByokConfigured } from '../../domain/ai-providers';
import {
  buildDefaultSemanticRemoveIds,
  chunkEntries,
  consolidateSemanticGroups,
  flattenFolder,
  flattenRootTrees,
  resolveSemanticDeletePlan,
} from '../../domain/dedup';
import type {
  ByokCredentials,
  CanonicalUrl,
  LinkHealthCheckpointPayload,
  LinkHealthRecord,
  LinkHealthTarget,
  LocaleMode,
  PrivacyMaskEntry,
  RootTreeMap,
  SemanticCheckpointPayload,
  SemanticDedupScope,
  SemanticDuplicateGroup,
  SiteRecommendation,
  TrashSnapshot,
} from '../../domain/types';
import { getDict, resolveLocale } from '../../i18n';
import {
  OllamaCorsError,
  requestSemanticDedupBatch,
  requestSimilarRecommendations,
} from '../../infra/ai-client';
import {
  createBookmarkInFolder,
  findFolderById,
  listAllFolders,
  loadRootTrees,
  mergeDuplicateGroupsWithSnapshot,
  MissingKeepBookmarkError,
  restoreTrashSnapshot,
} from '../../infra/bookmarks-bridge';
import { db } from '../../infra/db';
import { probeLinkHealth } from '../../infra/link-checker';

export type AiSubTab = 'exact' | 'semantic' | 'recommend';
export type WorkbenchTabKey = 'library' | 'ai' | 'health' | 'transfer' | 'settings';
export type JobCompletionBadge = 'done' | 'error' | null;

export type SemanticStage = 'idle' | 'preparing' | 'sending' | 'thinking' | 'streaming' | 'parsing';
export type RecommendStage = 'idle' | 'generating' | 'probing';

export interface ProcessLogEntry {
  readonly id: string;
  readonly text: string;
  readonly tone: 'neutral' | 'accent';
}

export interface UndoToastState {
  readonly id: string;
  readonly message: string;
  readonly snapshot: TrashSnapshot | null;
  readonly previousHealthRecords?: readonly LinkHealthRecord[];
}

const SEMANTIC_CHECKPOINT_ID = 'semantic-dedup-latest';
const HEALTH_CHECKPOINT_ID = 'link-health-latest';
const SEMANTIC_BATCH_SIZE = 45;
const HEALTH_CONCURRENCY = 5;
const RECOMMEND_PROBE_CONCURRENCY = 4;
const UNDO_TOAST_MS = 8000;
const NOTICE_TOAST_MS = 3200;

function isValidSemanticCheckpoint(raw: unknown): raw is SemanticCheckpointPayload {
  if (!raw || typeof raw !== 'object') {
    return false;
  }
  const obj = raw as Record<string, unknown>;
  return (
    (obj.scope === 'all' || obj.scope === 'folder') &&
    typeof obj.folderId === 'string' &&
    typeof obj.folderLabel === 'string' &&
    Array.isArray(obj.frozenBatchIds) &&
    typeof obj.completedBatches === 'number' &&
    typeof obj.totalBatches === 'number' &&
    Array.isArray(obj.groups)
  );
}

function isValidLinkHealthCheckpoint(raw: unknown): raw is LinkHealthCheckpointPayload {
  if (!raw || typeof raw !== 'object') {
    return false;
  }
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.runId !== 'string' ||
    typeof obj.startedAt !== 'number' ||
    !Array.isArray(obj.targets) ||
    !Array.isArray(obj.completedUrls)
  ) {
    return false;
  }
  const validTargets = obj.targets.every(
    (item) =>
      typeof item === 'object' &&
      item !== null &&
      typeof (item as Record<string, unknown>).canonicalUrl === 'string' &&
      typeof (item as Record<string, unknown>).url === 'string',
  );
  const validCompleted = obj.completedUrls.every((url) => typeof url === 'string');
  return validTargets && validCompleted;
}

function normalizeHealthRecord(rec: LinkHealthRecord): LinkHealthRecord {
  if (rec.status === 'dead' && rec.httpStatus !== 404 && rec.httpStatus !== 410) {
    return {
      ...rec,
      status: 'uncertain',
    };
  }
  return rec;
}

interface WorkbenchJobsContextValue {
  readonly aiSubTab: AiSubTab;
  readonly setAiSubTab: (tab: AiSubTab) => void;

  // Semantic Dedup
  readonly semanticScope: SemanticDedupScope;
  readonly setSemanticScope: (scope: SemanticDedupScope) => void;
  readonly semanticFolderId: string;
  readonly setSemanticFolderId: (id: string) => void;
  readonly semanticRunning: boolean;
  readonly semanticCompletedOnce: boolean;
  readonly semanticStage: SemanticStage;
  readonly semanticProgress: { readonly done: number; readonly total: number; readonly currentBatchSize: number };
  readonly semanticStartedAt: number | null;
  readonly semanticThinking: string;
  readonly semanticStream: string;
  readonly semanticLogs: readonly ProcessLogEntry[];
  readonly semanticGroups: readonly SemanticDuplicateGroup[];
  readonly semanticCheckedRemoveIds: ReadonlySet<string>;
  readonly semanticCheckpoint: SemanticCheckpointPayload | null;
  readonly semanticError: string | null;
  readonly semanticOllamaCors: boolean;
  readonly clearSemanticError: () => void;
  readonly startSemanticDedup: (resumeFromCheckpoint: boolean) => Promise<void>;
  readonly stopSemanticDedup: () => void;
  readonly discardSemanticCheckpoint: () => Promise<void>;
  readonly toggleSemanticRemoveId: (bookmarkId: string, checked: boolean) => void;
  readonly resetSemanticRecommendedSelection: () => void;
  readonly clearSemanticSelection: () => void;
  readonly applySemanticDelete: () => Promise<void>;

  // Similar Website Recommendations
  readonly recFolderId: string;
  readonly setRecFolderId: (id: string) => void;
  readonly recFocusedBookmarkIds: ReadonlySet<string>;
  readonly toggleRecFocusedBookmark: (bookmarkId: string) => void;
  readonly clearRecFocus: () => void;
  readonly recRunning: boolean;
  readonly recStage: RecommendStage;
  readonly recStartedAt: number | null;
  readonly recThinking: string;
  readonly recStream: string;
  readonly recProbeProgress: { readonly done: number; readonly total: number; readonly alive: number };
  readonly recHasRun: boolean;
  readonly recommendations: readonly SiteRecommendation[];
  readonly savedRecUrls: ReadonlySet<string>;
  readonly recError: string | null;
  readonly recOllamaCors: boolean;
  readonly clearRecError: () => void;
  readonly generateRecommendations: (refreshBatch?: boolean) => Promise<void>;
  readonly stopRecommendations: () => void;
  readonly dismissRecommendation: (url: string) => void;
  readonly saveRecommendation: (rec: SiteRecommendation, targetFolderId: string) => Promise<void>;

  // Link Health
  readonly healthRecords: Record<CanonicalUrl, LinkHealthRecord>;
  readonly healthRunning: boolean;
  readonly healthProgress: { readonly done: number; readonly total: number };
  readonly healthHasCheckpoint: boolean;
  readonly reloadHealthRecords: () => Promise<void>;
  readonly setHealthRecordLocal: (rec: LinkHealthRecord) => void;
  readonly startHealthScan: (resumeOnly: boolean) => Promise<void>;
  readonly stopHealthScan: () => void;

  // Global Undo Toast
  readonly undoToast: UndoToastState | null;
  readonly undoBusy: boolean;
  readonly pushUndoToast: (toast: Omit<UndoToastState, 'id'>) => void;
  readonly dismissUndoToast: () => void;
  readonly executeUndoToast: () => Promise<void>;

  // Nav indicators
  readonly anyAiRunning: boolean;
  readonly semanticBadge: JobCompletionBadge;
  readonly recBadge: JobCompletionBadge;
  readonly aiNavBadge: JobCompletionBadge;
  readonly healthBadge: JobCompletionBadge;
}

const WorkbenchJobsContext = createContext<WorkbenchJobsContextValue | null>(null);

interface WorkbenchJobsProviderProps {
  readonly activeTab: WorkbenchTabKey;
  readonly roots: RootTreeMap;
  readonly privacyMasks: Record<CanonicalUrl, PrivacyMaskEntry>;
  readonly byok: ByokCredentials;
  readonly locale: LocaleMode;
  readonly onRefresh: () => Promise<void>;
  readonly children: ReactNode;
}

export function WorkbenchJobsProvider({
  activeTab,
  roots,
  privacyMasks,
  byok,
  locale,
  onRefresh,
  children,
}: WorkbenchJobsProviderProps) {
  const dict = getDict(locale);
  const resolvedLocale = resolveLocale(locale);
  const allEntries = useMemo(
    () => flattenRootTrees(roots).filter((entry) => !privacyMasks[entry.bookmark.canonicalUrl]),
    [privacyMasks, roots],
  );
  const allFolders = useMemo(() => listAllFolders(roots, locale), [locale, roots]);

  const activeTabRef = useRef(activeTab);
  const rootsRef = useRef(roots);
  const privacyMasksRef = useRef(privacyMasks);
  const entriesRef = useRef(allEntries);
  const foldersRef = useRef(allFolders);
  const byokRef = useRef(byok);
  const localeRef = useRef(locale);
  activeTabRef.current = activeTab;
  rootsRef.current = roots;
  privacyMasksRef.current = privacyMasks;
  entriesRef.current = allEntries;
  foldersRef.current = allFolders;
  byokRef.current = byok;
  localeRef.current = locale;

  const [aiSubTab, setAiSubTab] = useState<AiSubTab>('exact');
  const aiSubTabRef = useRef<AiSubTab>(aiSubTab);
  aiSubTabRef.current = aiSubTab;

  const [semanticBadge, setSemanticBadge] = useState<JobCompletionBadge>(null);
  const [recBadge, setRecBadge] = useState<JobCompletionBadge>(null);
  const [healthBadge, setHealthBadge] = useState<JobCompletionBadge>(null);

  useEffect(() => {
    if (activeTab === 'health') {
      setHealthBadge(null);
    }
    if (activeTab === 'ai' && aiSubTab === 'semantic') {
      setSemanticBadge(null);
    }
    if (activeTab === 'ai' && aiSubTab === 'recommend') {
      setRecBadge(null);
    }
  }, [activeTab, aiSubTab]);

  // --- Semantic Dedup State ---
  const [semanticScope, setSemanticScopeState] = useState<SemanticDedupScope>('folder');
  const [semanticFolderId, setSemanticFolderIdState] = useState<string>(allFolders[0]?.id ?? '');
  const [semanticRunning, setSemanticRunning] = useState(false);
  const [semanticCompletedOnce, setSemanticCompletedOnce] = useState(false);
  const [semanticStage, setSemanticStage] = useState<SemanticStage>('idle');
  const [semanticProgress, setSemanticProgress] = useState({ done: 0, total: 0, currentBatchSize: 0 });
  const [semanticStartedAt, setSemanticStartedAt] = useState<number | null>(null);
  const [semanticThinking, setSemanticThinking] = useState('');
  const [semanticStream, setSemanticStream] = useState('');
  const [semanticLogs, setSemanticLogs] = useState<ProcessLogEntry[]>([]);
  const [semanticGroups, setSemanticGroups] = useState<SemanticDuplicateGroup[]>([]);
  const [semanticCheckedRemoveIds, setSemanticCheckedRemoveIds] = useState<Set<string>>(new Set());
  const [semanticCheckpoint, setSemanticCheckpoint] = useState<SemanticCheckpointPayload | null>(null);
  const [semanticError, setSemanticError] = useState<string | null>(null);
  const [semanticOllamaCors, setSemanticOllamaCors] = useState(false);

  const semanticAbortRef = useRef<AbortController | null>(null);
  const semanticRunningRef = useRef(false);
  const semanticApplyingRef = useRef(false);
  const semanticManualTogglesRef = useRef<Set<string>>(new Set());

  // --- Recommendations State ---
  const [recFolderId, setRecFolderIdState] = useState<string>(allFolders[0]?.id ?? '');
  const [recFocusedBookmarkIds, setRecFocusedBookmarkIds] = useState<Set<string>>(new Set());
  const [recRunning, setRecRunning] = useState(false);
  const [recStage, setRecStage] = useState<RecommendStage>('idle');
  const [recStartedAt, setRecStartedAt] = useState<number | null>(null);
  const [recThinking, setRecThinking] = useState('');
  const [recStream, setRecStream] = useState('');
  const [recProbeProgress, setRecProbeProgress] = useState({ done: 0, total: 0, alive: 0 });
  const [recHasRun, setRecHasRun] = useState(false);
  const [recommendations, setRecommendations] = useState<SiteRecommendation[]>([]);
  const [seenRecUrls, setSeenRecUrls] = useState<Set<string>>(new Set());
  const [savedRecUrls, setSavedRecUrls] = useState<Set<string>>(new Set());
  const [recError, setRecError] = useState<string | null>(null);
  const [recOllamaCors, setRecOllamaCors] = useState(false);

  const recAbortRef = useRef<AbortController | null>(null);
  const recRunningRef = useRef(false);
  const seenRecUrlsRef = useRef(seenRecUrls);
  seenRecUrlsRef.current = seenRecUrls;

  // --- Link Health State ---
  const [healthRecords, setHealthRecords] = useState<Record<CanonicalUrl, LinkHealthRecord>>({});
  const [healthRunning, setHealthRunning] = useState(false);
  const [healthProgress, setHealthProgress] = useState({ done: 0, total: 0 });
  const [healthHasCheckpoint, setHealthHasCheckpoint] = useState(false);

  const healthAbortRef = useRef<AbortController | null>(null);
  const healthRunningRef = useRef(false);
  const healthRecordsRef = useRef(healthRecords);
  healthRecordsRef.current = healthRecords;

  // --- Global Undo Toast State ---
  const [undoToast, setUndoToast] = useState<UndoToastState | null>(null);
  const [undoBusy, setUndoBusy] = useState(false);
  const undoBusyRef = useRef(false);
  const undoTimerRef = useRef<number | null>(null);

  const clearUndoTimer = useCallback(() => {
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
  }, []);

  const dismissUndoToast = useCallback(() => {
    clearUndoTimer();
    setUndoToast(null);
  }, [clearUndoTimer]);

  const pushUndoToast = useCallback(
    (toast: Omit<UndoToastState, 'id'>) => {
      clearUndoTimer();
      const id = crypto.randomUUID();
      setUndoToast({ ...toast, id });
      const duration = toast.snapshot ? UNDO_TOAST_MS : NOTICE_TOAST_MS;
      undoTimerRef.current = window.setTimeout(() => {
        setUndoToast((curr) => (curr?.id === id ? null : curr));
        undoTimerRef.current = null;
      }, duration);
    },
    [clearUndoTimer],
  );

  // Default folder IDs once bookmark trees load
  useEffect(() => {
    const firstId = allFolders[0]?.id ?? '';
    if (!firstId) {
      return;
    }
    if (!semanticFolderId) {
      setSemanticFolderIdState(firstId);
    }
    if (!recFolderId) {
      setRecFolderIdState(firstId);
    }
  }, [allFolders, recFolderId, semanticFolderId]);

  const reloadHealthRecords = useCallback(async () => {
    const [rows, cp] = await Promise.all([
      db.linkHealth.toArray(),
      db.jobCheckpoints.get(HEALTH_CHECKPOINT_ID),
    ]);
    const map: Record<CanonicalUrl, LinkHealthRecord> = {};
    for (const r of rows) {
      map[r.canonicalUrl] = normalizeHealthRecord(r);
    }
    setHealthRecords(map);

    if (!cp) {
      setHealthHasCheckpoint(false);
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(cp.payloadJson);
    } catch {
      await db.jobCheckpoints.delete(HEALTH_CHECKPOINT_ID);
      setHealthHasCheckpoint(false);
      return;
    }
    if (!isValidLinkHealthCheckpoint(parsed) || parsed.completedUrls.length >= parsed.targets.length) {
      await db.jobCheckpoints.delete(HEALTH_CHECKPOINT_ID);
      setHealthHasCheckpoint(false);
      return;
    }
    setHealthHasCheckpoint(true);
  }, []);

  // Load persisted checkpoints & health records once at Workbench shell boot
  useEffect(() => {
    reloadHealthRecords().catch(() => undefined);

    db.jobCheckpoints
      .get(SEMANTIC_CHECKPOINT_ID)
      .then(async (cp) => {
        if (!cp) {
          return;
        }
        let parsed: unknown;
        try {
          parsed = JSON.parse(cp.payloadJson);
        } catch {
          await db.jobCheckpoints.delete(SEMANTIC_CHECKPOINT_ID);
          return;
        }
        if (!isValidSemanticCheckpoint(parsed) || parsed.completedBatches >= parsed.totalBatches) {
          await db.jobCheckpoints.delete(SEMANTIC_CHECKPOINT_ID);
          return;
        }
        const consolidatedGroups = consolidateSemanticGroups(parsed.groups);
        setSemanticCheckpoint({ ...parsed, groups: consolidatedGroups });
        setSemanticScopeState(parsed.scope);
        if (parsed.scope === 'folder' && parsed.folderId) {
          setSemanticFolderIdState(parsed.folderId);
        }
        setSemanticGroups(consolidatedGroups);
        setSemanticCheckedRemoveIds(buildDefaultSemanticRemoveIds(consolidatedGroups));
      })
      .catch(() => undefined);
  }, [reloadHealthRecords]);

  // Clean up controllers only when the entire Workbench browser tab closes
  useEffect(
    () => () => {
      clearUndoTimer();
      semanticAbortRef.current?.abort();
      recAbortRef.current?.abort();
      healthAbortRef.current?.abort();
    },
    [clearUndoTimer],
  );

  // --- Semantic Dedup Actions ---
  const setSemanticScope = useCallback((next: SemanticDedupScope) => {
    if (semanticRunningRef.current) {
      return;
    }
    setSemanticScopeState(next);
  }, []);

  const setSemanticFolderId = useCallback((id: string) => {
    if (semanticRunningRef.current) {
      return;
    }
    setSemanticFolderIdState(id);
  }, []);

  const toggleSemanticRemoveId = useCallback((bookmarkId: string, checked: boolean) => {
    semanticManualTogglesRef.current.add(bookmarkId);
    setSemanticError(null);
    setSemanticCheckedRemoveIds((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(bookmarkId);
      }
      if (!checked) {
        next.delete(bookmarkId);
      }
      return next;
    });
  }, []);

  const resetSemanticRecommendedSelection = useCallback(() => {
    semanticManualTogglesRef.current.clear();
    setSemanticError(null);
    setSemanticGroups((current) => {
      setSemanticCheckedRemoveIds(buildDefaultSemanticRemoveIds(current));
      return current;
    });
  }, []);

  const clearSemanticSelection = useCallback(() => {
    setSemanticError(null);
    setSemanticGroups((current) => {
      for (const group of current) {
        for (const id of group.bookmarkIds) {
          semanticManualTogglesRef.current.add(id);
        }
      }
      return current;
    });
    setSemanticCheckedRemoveIds(new Set());
  }, []);

  const discardSemanticCheckpoint = useCallback(async () => {
    if (semanticRunningRef.current) {
      return;
    }
    await db.jobCheckpoints.delete(SEMANTIC_CHECKPOINT_ID);
    semanticManualTogglesRef.current.clear();
    setSemanticCheckpoint(null);
    setSemanticGroups([]);
    setSemanticCheckedRemoveIds(new Set());
    setSemanticLogs([]);
    setSemanticThinking('');
    setSemanticStream('');
    setSemanticCompletedOnce(false);
    setSemanticError(null);
  }, []);

  const stopSemanticDedup = useCallback(() => {
    semanticAbortRef.current?.abort();
  }, []);

  const startSemanticDedup = useCallback(
    async (resumeFromCheckpoint: boolean) => {
      if (semanticRunningRef.current) {
        return;
      }

      const activeByok = byokRef.current;
      const runLocale = resolveLocale(localeRef.current);
      const runDict = getDict(localeRef.current);

      if (!isByokConfigured(activeByok)) {
        setSemanticError(runDict.aiNeedByok);
        return;
      }

      // Acquire lock synchronously before any storage await to prevent concurrent runs.
      semanticRunningRef.current = true;
      const controller = new AbortController();
      semanticAbortRef.current = controller;

      try {
        const liveEntries = entriesRef.current;
        const entryById = new Map(liveEntries.map((e) => [e.bookmark.id, e]));

        let runScope: SemanticDedupScope = semanticScope;
        let runFolderId = semanticFolderId;
        let runFolderLabel = runDict.aiScopeAll;
        let frozenBatchIds: readonly (readonly string[])[] = [];
        let startIndex = 0;
        let accumulated: SemanticDuplicateGroup[] = [];

        if (resumeFromCheckpoint && semanticCheckpoint) {
          runScope = semanticCheckpoint.scope;
          runFolderId = semanticCheckpoint.folderId;
          runFolderLabel = semanticCheckpoint.folderLabel;
          frozenBatchIds = semanticCheckpoint.frozenBatchIds;
          startIndex = semanticCheckpoint.completedBatches;
          accumulated = [...semanticCheckpoint.groups];
          setSemanticScopeState(runScope);
          if (runScope === 'folder' && runFolderId) {
            setSemanticFolderIdState(runFolderId);
          }
        }

        if (!resumeFromCheckpoint || !semanticCheckpoint) {
          await db.jobCheckpoints.delete(SEMANTIC_CHECKPOINT_ID);
          setSemanticCheckpoint(null);
          semanticManualTogglesRef.current.clear();

          const scoped =
            runScope === 'all'
              ? liveEntries
              : (() => {
                  const folder = findFolderById(rootsRef.current, runFolderId);
                  return folder
                    ? flattenFolder(folder).filter((e) => !privacyMasksRef.current[e.bookmark.canonicalUrl])
                    : [];
                })();

          if (scoped.length < 2) {
            return;
          }

          if (runScope === 'folder') {
            const foundMeta = foldersRef.current.find((f) => f.id === runFolderId);
            runFolderLabel = foundMeta?.label ?? runDict.aiScopeFolder;
          }

          frozenBatchIds = chunkEntries(scoped, SEMANTIC_BATCH_SIZE).map((batch) =>
            batch.map((e) => e.bookmark.id),
          );
          startIndex = 0;
          accumulated = [];
          setSemanticGroups([]);
          setSemanticCheckedRemoveIds(new Set());
          setSemanticLogs([]);
        }

        const totalBatches = frozenBatchIds.length;
        if (totalBatches === 0 || startIndex >= totalBatches) {
          await db.jobCheckpoints.delete(SEMANTIC_CHECKPOINT_ID);
          setSemanticCheckpoint(null);
          setSemanticCompletedOnce(true);
          return;
        }

        setSemanticRunning(true);
        setSemanticBadge(null);
        setSemanticCompletedOnce(false);
        setSemanticError(null);
        setSemanticOllamaCors(false);
        setSemanticStage('preparing');
        setSemanticStartedAt(Date.now());
        setSemanticThinking('');
        setSemanticStream('');
        setSemanticProgress({ done: startIndex, total: totalBatches, currentBatchSize: 0 });

        const existingGroupIds = new Set(accumulated.map((g) => g.groupId));

        for (let i = startIndex; i < totalBatches; i += 1) {
          if (controller.signal.aborted) {
            break;
          }

          const batchIds = frozenBatchIds[i] ?? [];
          const freshEntryMap = new Map(entriesRef.current.map((e) => [e.bookmark.id, e]));
          const batchEntries = batchIds
            .map((id) => freshEntryMap.get(id) ?? entryById.get(id))
            .filter((item): item is (typeof liveEntries)[number] => Boolean(item));

          setSemanticThinking('');
          setSemanticStream('');
          setSemanticProgress({ done: i, total: totalBatches, currentBatchSize: batchEntries.length });

          let newlyFound: SemanticDuplicateGroup[] = [];
          if (batchEntries.length >= 2) {
            setSemanticStage('sending');
            newlyFound = await requestSemanticDedupBatch(activeByok, batchEntries, runLocale, {
              signal: controller.signal,
              onStreamDelta: (delta) => {
                if (delta.kind === 'thinking') {
                  setSemanticStage('thinking');
                  setSemanticThinking((prev) => prev + delta.text);
                  return;
                }
                setSemanticStage('streaming');
                setSemanticStream((prev) => prev + delta.text);
              },
            });
            setSemanticStage('parsing');
          }

          const dedupedFound = newlyFound.filter((g) => !existingGroupIds.has(g.groupId));
          for (const g of dedupedFound) {
            existingGroupIds.add(g.groupId);
            accumulated.push(g);
          }

          if (dedupedFound.length > 0) {
            accumulated = consolidateSemanticGroups(accumulated);
            const nextGroups = [...accumulated];
            setSemanticGroups(nextGroups);
            setSemanticCheckedRemoveIds((prev) =>
              buildDefaultSemanticRemoveIds(nextGroups, semanticManualTogglesRef.current, prev),
            );
          }

          const completedCount = i + 1;
          setSemanticProgress({ done: completedCount, total: totalBatches, currentBatchSize: batchEntries.length });
          setSemanticLogs((prev) => [
            ...prev,
            {
              id: `${i}-${Date.now()}`,
              text: runDict.aiBatchFoundLog(completedCount, totalBatches, dedupedFound.length),
              tone: dedupedFound.length > 0 ? 'accent' : 'neutral',
            },
          ]);

          const payload: SemanticCheckpointPayload = {
            scope: runScope,
            folderId: runFolderId,
            folderLabel: runFolderLabel,
            frozenBatchIds,
            completedBatches: completedCount,
            totalBatches,
            groups: [...accumulated],
          };

          if (completedCount < totalBatches) {
            setSemanticCheckpoint(payload);
            await db.jobCheckpoints.put({
              jobId: SEMANTIC_CHECKPOINT_ID,
              kind: 'semantic-dedup',
              updatedAt: Date.now(),
              total: totalBatches,
              completed: completedCount,
              payloadJson: JSON.stringify(payload),
            });
          }
        }

        if (!controller.signal.aborted) {
          await db.jobCheckpoints.delete(SEMANTIC_CHECKPOINT_ID);
          setSemanticCheckpoint(null);
          setSemanticCompletedOnce(true);
          if (activeTabRef.current !== 'ai' || aiSubTabRef.current !== 'semantic') {
            setSemanticBadge('done');
          }
        }
      } catch (err) {
        if (err instanceof OllamaCorsError) {
          setSemanticOllamaCors(true);
        }
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          setSemanticError(err instanceof Error ? err.message : String(err));
          if (activeTabRef.current !== 'ai' || aiSubTabRef.current !== 'semantic') {
            setSemanticBadge('error');
          }
        }
      } finally {
        semanticAbortRef.current = null;
        semanticRunningRef.current = false;
        setSemanticRunning(false);
        setSemanticStage('idle');
      }
    },
    [semanticCheckpoint, semanticFolderId, semanticScope],
  );

  const applySemanticDelete = useCallback(async () => {
    if (semanticRunningRef.current || semanticApplyingRef.current || semanticCheckedRemoveIds.size === 0) {
      return;
    }

    semanticApplyingRef.current = true;
    try {
      const liveRoots = await loadRootTrees();
      const liveBookmarkIds = new Set(flattenRootTrees(liveRoots).map((entry) => entry.bookmark.id));
      const plan = resolveSemanticDeletePlan(semanticGroups, semanticCheckedRemoveIds, liveBookmarkIds);
      if (!plan.ok) {
        const runDict = getDict(localeRef.current);
        if (plan.staleKeeperGroupIds.length > 0) {
          setSemanticError(runDict.aiSemanticStaleKeeperError);
          await onRefresh();
          return;
        }
        setSemanticError(runDict.aiSemanticKeepOneError);
        return;
      }

      if (plan.targets.length === 0) {
        await onRefresh();
        return;
      }

      setSemanticError(null);
      let snapshot: TrashSnapshot | null = null;
      try {
        snapshot = await mergeDuplicateGroupsWithSnapshot(plan.targets);
      } catch (err) {
        if (err instanceof MissingKeepBookmarkError) {
          setSemanticError(getDict(localeRef.current).aiSemanticStaleKeeperError);
          await onRefresh();
          return;
        }
        setSemanticError(err instanceof Error ? err.message : String(err));
        return;
      }

      const remainingGroups = semanticGroups.filter((g) => !plan.actedGroupIds.has(g.groupId));
      setSemanticGroups(remainingGroups);
      setSemanticCheckedRemoveIds((prev) => {
        const next = new Set(prev);
        for (const t of plan.targets) {
          for (const id of t.removeIds) {
            next.delete(id);
          }
        }
        return next;
      });

      if (semanticCheckpoint) {
        const updatedPayload: SemanticCheckpointPayload = {
          ...semanticCheckpoint,
          groups: remainingGroups,
        };
        setSemanticCheckpoint(updatedPayload);
        await db.jobCheckpoints.put({
          jobId: SEMANTIC_CHECKPOINT_ID,
          kind: 'semantic-dedup',
          updatedAt: Date.now(),
          total: updatedPayload.totalBatches,
          completed: updatedPayload.completedBatches,
          payloadJson: JSON.stringify(updatedPayload),
        });
      }

      await onRefresh();

      if (snapshot) {
        const runDict = getDict(localeRef.current);
        pushUndoToast({
          message: runDict.aiDedupDoneToast(snapshot.items.length),
          snapshot,
        });
      }
    } finally {
      semanticApplyingRef.current = false;
    }
  }, [onRefresh, pushUndoToast, semanticCheckedRemoveIds, semanticCheckpoint, semanticGroups]);

  // --- Recommendations Actions ---
  const setRecFolderId = useCallback((id: string) => {
    if (recRunningRef.current) {
      return;
    }
    setRecFolderIdState(id);
    setRecFocusedBookmarkIds(new Set());
    setRecommendations([]);
    setSeenRecUrls(new Set());
    setRecHasRun(false);
    setRecError(null);
    setRecProbeProgress({ done: 0, total: 0, alive: 0 });
  }, []);

  const toggleRecFocusedBookmark = useCallback((bookmarkId: string) => {
    if (recRunningRef.current) {
      return;
    }
    setRecHasRun(false);
    setRecFocusedBookmarkIds((prev) => {
      const next = new Set(prev);
      if (next.has(bookmarkId)) {
        next.delete(bookmarkId);
        return next;
      }
      next.add(bookmarkId);
      return next;
    });
  }, []);

  const clearRecFocus = useCallback(() => {
    if (recRunningRef.current) {
      return;
    }
    setRecHasRun(false);
    setRecFocusedBookmarkIds(new Set());
  }, []);

  const stopRecommendations = useCallback(() => {
    recAbortRef.current?.abort();
  }, []);

  const generateRecommendations = useCallback(
    async (refreshBatch = false) => {
      if (recRunningRef.current) {
        return;
      }

      const activeByok = byokRef.current;
      const runLocale = resolveLocale(localeRef.current);
      const runDict = getDict(localeRef.current);

      if (!isByokConfigured(activeByok)) {
        setRecError(runDict.aiNeedByok);
        return;
      }

      const folder = findFolderById(rootsRef.current, recFolderId);
      if (!folder) {
        return;
      }

      const folderEntries = flattenFolder(folder).filter(
        (entry) => !privacyMasksRef.current[entry.bookmark.canonicalUrl],
      );
      if (folderEntries.length === 0) {
        setRecError(runDict.aiRecFolderEmpty);
        return;
      }

      const focusedEntries = folderEntries.filter((e) => recFocusedBookmarkIds.has(e.bookmark.id));
      const excludeUrls = refreshBatch ? Array.from(seenRecUrlsRef.current) : [];

      recRunningRef.current = true;
      setRecRunning(true);
      setRecBadge(null);
      setRecError(null);
      setRecOllamaCors(false);
      setRecStage('generating');
      setRecStartedAt(Date.now());
      setRecThinking('');
      setRecStream('');
      setRecommendations([]);
      setRecProbeProgress({ done: 0, total: 0, alive: 0 });
      if (!refreshBatch) {
        setSeenRecUrls(new Set());
      }

      const controller = new AbortController();
      recAbortRef.current = controller;

      try {
        const candidates = await requestSimilarRecommendations(
          activeByok,
          {
            folderName: folder.title,
            folderEntries,
            focusedEntries,
            excludeUrls,
          },
          runLocale,
          {
            signal: controller.signal,
            onStreamDelta: (delta) => {
              if (delta.kind === 'thinking') {
                setRecThinking((prev) => prev + delta.text);
                return;
              }
              setRecStream((prev) => prev + delta.text);
            },
          },
        );

        const uniqueCandidates = candidates.filter((cand, index, arr) => {
          const normalized = cand.url.trim().toLowerCase();
          return arr.findIndex((item) => item.url.trim().toLowerCase() === normalized) === index;
        });

        setSeenRecUrls((prev) => {
          const next = new Set(prev);
          for (const cand of uniqueCandidates) {
            next.add(cand.url);
          }
          return next;
        });

        setRecStage('probing');
        setRecProbeProgress({ done: 0, total: uniqueCandidates.length, alive: 0 });

        let cursor = 0;
        let doneCount = 0;
        const verified: SiteRecommendation[] = [];

        const worker = async () => {
          while (cursor < uniqueCandidates.length && !controller.signal.aborted) {
            const candidate = uniqueCandidates[cursor];
            cursor += 1;
            if (!candidate) {
              continue;
            }
            const health = await probeLinkHealth(candidate.url, {
              timeoutMs: 8000,
              signal: controller.signal,
            });
            doneCount += 1;
            if (health.status === 'alive' || health.status === 'redirected') {
              verified.push({
                title: candidate.title,
                url: candidate.url,
                reason: candidate.reason,
                health,
              });
              setRecommendations([...verified]);
            }
            setRecProbeProgress({
              done: doneCount,
              total: uniqueCandidates.length,
              alive: verified.length,
            });
          }
        };

        await Promise.all(
          Array.from(
            { length: Math.min(RECOMMEND_PROBE_CONCURRENCY, Math.max(1, uniqueCandidates.length)) },
            () => worker(),
          ),
        );

        if (!controller.signal.aborted) {
          setRecHasRun(true);
          if (activeTabRef.current !== 'ai' || aiSubTabRef.current !== 'recommend') {
            setRecBadge('done');
          }
        }
      } catch (err) {
        if (err instanceof OllamaCorsError) {
          setRecOllamaCors(true);
        }
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          setRecError(err instanceof Error ? err.message : String(err));
          if (activeTabRef.current !== 'ai' || aiSubTabRef.current !== 'recommend') {
            setRecBadge('error');
          }
        }
      } finally {
        recAbortRef.current = null;
        recRunningRef.current = false;
        setRecRunning(false);
        setRecStage('idle');
      }
    },
    [recFocusedBookmarkIds, recFolderId],
  );

  const dismissRecommendation = useCallback((url: string) => {
    setSeenRecUrls((prev) => new Set(prev).add(url));
    setRecommendations((prev) => prev.filter((item) => item.url !== url));
  }, []);

  const saveRecommendation = useCallback(
    async (rec: SiteRecommendation, targetFolderId: string) => {
      await createBookmarkInFolder(rec.title, rec.url, targetFolderId || undefined);
      setSavedRecUrls((prev) => new Set(prev).add(rec.url));
      await onRefresh();
    },
    [onRefresh],
  );

  // --- Link Health Actions ---
  const setHealthRecordLocal = useCallback((rec: LinkHealthRecord) => {
    setHealthRecords((prev) => ({ ...prev, [rec.canonicalUrl]: rec }));
  }, []);

  const stopHealthScan = useCallback(() => {
    healthAbortRef.current?.abort();
  }, []);

  const startHealthScan = useCallback(async (resumeOnly: boolean) => {
    if (healthRunningRef.current) {
      return;
    }

    // Acquire lock synchronously before any storage await to prevent concurrent duplicate scans (BUG-06).
    healthRunningRef.current = true;
    const controller = new AbortController();
    healthAbortRef.current = controller;

    try {
      const uniqueByCanonical = new Map<CanonicalUrl, string>();
      for (const entry of entriesRef.current) {
        if (!uniqueByCanonical.has(entry.bookmark.canonicalUrl)) {
          uniqueByCanonical.set(entry.bookmark.canonicalUrl, entry.bookmark.url);
        }
      }

      const currentRecords = healthRecordsRef.current;
      let runId: string = crypto.randomUUID();
      let startedAt = Date.now();
      let roundTargets: LinkHealthTarget[] = [];
      const completedSet = new Set<CanonicalUrl>();

      if (resumeOnly) {
        const savedCp = await db.jobCheckpoints.get(HEALTH_CHECKPOINT_ID);
        let parsedCp: LinkHealthCheckpointPayload | null = null;
        if (savedCp) {
          try {
            const parsed: unknown = JSON.parse(savedCp.payloadJson);
            if (isValidLinkHealthCheckpoint(parsed)) {
              parsedCp = parsed;
            }
          } catch {
            parsedCp = null;
          }
        }

        if (parsedCp) {
          runId = parsedCp.runId;
          startedAt = parsedCp.startedAt;
          for (const doneUrl of parsedCp.completedUrls) {
            completedSet.add(doneUrl);
          }
          roundTargets = parsedCp.targets.filter(
            (item) =>
              completedSet.has(item.canonicalUrl) ||
              (uniqueByCanonical.has(item.canonicalUrl) && !currentRecords[item.canonicalUrl]?.ignoredRedirect),
          );
        }
      }

      if (!resumeOnly) {
        await db.jobCheckpoints.delete(HEALTH_CHECKPOINT_ID);
        setHealthHasCheckpoint(false);
      }

      if (roundTargets.length === 0) {
        completedSet.clear();
        roundTargets = Array.from(uniqueByCanonical.entries())
          .filter(([canonical]) => !currentRecords[canonical]?.ignoredRedirect)
          .map(([canonicalUrl, url]) => ({ canonicalUrl, url }));
      }

      const pendingTargets = roundTargets.filter((item) => !completedSet.has(item.canonicalUrl));
      if (pendingTargets.length === 0) {
        await db.jobCheckpoints.delete(HEALTH_CHECKPOINT_ID);
        setHealthHasCheckpoint(false);
        return;
      }

      const totalEligible = roundTargets.length;
      const initialDone = roundTargets.length - pendingTargets.length;

      setHealthRunning(true);
      setHealthBadge(null);
      setHealthProgress({ done: initialDone, total: totalEligible });

      let cursor = 0;
      let finished = initialDone;

      const persistCheckpoint = async () => {
        const payload: LinkHealthCheckpointPayload = {
          runId,
          startedAt,
          targets: roundTargets,
          completedUrls: Array.from(completedSet),
        };
        await db.jobCheckpoints.put({
          jobId: HEALTH_CHECKPOINT_ID,
          kind: 'link-health',
          updatedAt: Date.now(),
          total: totalEligible,
          completed: finished,
          payloadJson: JSON.stringify(payload),
        });
        setHealthHasCheckpoint(true);
      };

      const worker = async () => {
        while (cursor < pendingTargets.length && !controller.signal.aborted) {
          const current = pendingTargets[cursor];
          cursor += 1;
          if (!current) {
            continue;
          }
          try {
            const result = await probeLinkHealth(current.url, { timeoutMs: 8000, signal: controller.signal });
            await db.linkHealth.put(result);
            setHealthRecords((prev) => ({ ...prev, [result.canonicalUrl]: result }));
            completedSet.add(current.canonicalUrl);
            finished = completedSet.size;
            setHealthProgress({ done: finished, total: totalEligible });

            if (finished % HEALTH_CONCURRENCY === 0 && finished < totalEligible) {
              await persistCheckpoint();
            }
          } catch {
            if (controller.signal.aborted) {
              return;
            }
          }
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(HEALTH_CONCURRENCY, pendingTargets.length) }, () => worker()),
      );
      if (controller.signal.aborted) {
        if (completedSet.size > 0 && completedSet.size < totalEligible) {
          await persistCheckpoint();
        }
        return;
      }
      await db.jobCheckpoints.delete(HEALTH_CHECKPOINT_ID);
      setHealthHasCheckpoint(false);
      if (activeTabRef.current !== 'health') {
        setHealthBadge('done');
      }
    } catch {
      if (activeTabRef.current !== 'health') {
        setHealthBadge('error');
      }
    } finally {
      healthAbortRef.current = null;
      healthRunningRef.current = false;
      setHealthRunning(false);
    }
  }, []);

  // --- Global Undo Execution ---
  const executeUndoToast = useCallback(async () => {
    if (!undoToast?.snapshot || undoBusyRef.current) {
      return;
    }
    undoBusyRef.current = true;
    setUndoBusy(true);
    clearUndoTimer();
    try {
      await restoreTrashSnapshot(undoToast.snapshot, localeRef.current);
      if (undoToast.previousHealthRecords && undoToast.previousHealthRecords.length > 0) {
        await db.linkHealth.bulkPut([...undoToast.previousHealthRecords]);
      }
      await onRefresh();
      await reloadHealthRecords();
      pushUndoToast({
        message: getDict(localeRef.current).healthUndoneBanner,
        snapshot: null,
      });
    } finally {
      undoBusyRef.current = false;
      setUndoBusy(false);
    }
  }, [clearUndoTimer, onRefresh, pushUndoToast, reloadHealthRecords, undoToast]);

  const clearSemanticError = useCallback(() => {
    setSemanticError(null);
    setSemanticOllamaCors(false);
  }, []);

  const clearRecError = useCallback(() => {
    setRecError(null);
    setRecOllamaCors(false);
  }, []);

  void dict;

  const value: WorkbenchJobsContextValue = {
    aiSubTab,
    setAiSubTab,
    semanticScope,
    setSemanticScope,
    semanticFolderId,
    setSemanticFolderId,
    semanticRunning,
    semanticCompletedOnce,
    semanticStage,
    semanticProgress,
    semanticStartedAt,
    semanticThinking,
    semanticStream,
    semanticLogs,
    semanticGroups,
    semanticCheckedRemoveIds,
    semanticCheckpoint,
    semanticError,
    semanticOllamaCors,
    clearSemanticError,
    startSemanticDedup,
    stopSemanticDedup,
    discardSemanticCheckpoint,
    toggleSemanticRemoveId,
    resetSemanticRecommendedSelection,
    clearSemanticSelection,
    applySemanticDelete,
    recFolderId,
    setRecFolderId,
    recFocusedBookmarkIds,
    toggleRecFocusedBookmark,
    clearRecFocus,
    recRunning,
    recStage,
    recStartedAt,
    recThinking,
    recStream,
    recProbeProgress,
    recHasRun,
    recommendations,
    savedRecUrls,
    recError,
    recOllamaCors,
    clearRecError,
    generateRecommendations,
    stopRecommendations,
    dismissRecommendation,
    saveRecommendation,
    healthRecords,
    healthRunning,
    healthProgress,
    healthHasCheckpoint,
    reloadHealthRecords,
    setHealthRecordLocal,
    startHealthScan,
    stopHealthScan,
    undoToast,
    undoBusy,
    pushUndoToast,
    dismissUndoToast,
    executeUndoToast,
    anyAiRunning: semanticRunning || recRunning,
    semanticBadge,
    recBadge,
    aiNavBadge:
      semanticBadge === 'error' || recBadge === 'error'
        ? 'error'
        : semanticBadge === 'done' || recBadge === 'done'
          ? 'done'
          : null,
    healthBadge,
  };

  return <WorkbenchJobsContext.Provider value={value}>{children}</WorkbenchJobsContext.Provider>;
}

export function useWorkbenchJobs(): WorkbenchJobsContextValue {
  const ctx = useContext(WorkbenchJobsContext);
  if (!ctx) {
    throw new Error('useWorkbenchJobs must be used inside WorkbenchJobsProvider.');
  }
  return ctx;
}
