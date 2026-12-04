import { browser, type Browser } from 'wxt/browser';
import { extractOrigin, toCanonicalUrl } from '../domain/canonical-url';
import { flattenRootTrees } from '../domain/dedup';
import { combineDistinctUrlStats, mergeUrlStats, rollbackMergedUrlStats } from '../domain/stats';
import { assertValidExportPayloadUrls, countExportNodes, toExportNodes } from '../domain/transfer';
import {
  createEmptyRootTreeMap,
  ROOT_SLOTS,
  type Bookmark,
  type BookmarkTreeNode,
  type BookmarkUrlIndexEntry,
  type CanonicalUrl,
  type ExportPayloadV1,
  type ExportTreeNode,
  type Folder,
  type LocaleMode,
  type RootSlot,
  type RootTreeMap,
  type TopBarFolderSummary,
  type TopBarStripItem,
  type TopBarTrailingRoot,
  type TrashItem,
  type TrashPendingRestoreOp,
  type TrashReason,
  type TrashReplacement,
  type TrashRootBackup,
  type TrashSnapshot,
  type TrashStatsMerge,
  type UrlStats,
} from '../domain/types';
import { getRootDisplayLabel, getRootSlotLabel } from '../i18n';
import { db, getAllUrlStatsMap, saveTrashSnapshot } from './db';
import { isFirefoxRuntime } from './favicon';
import { getSiteBlocklist, setSiteBlocklist, updatePreferences } from './storage';

type NativeNode = Browser.bookmarks.BookmarkTreeNode & {
  folderType?: string;
  syncing?: boolean;
  type?: 'bookmark' | 'folder' | 'separator';
};

// --- Batch Mutation Suppression (PERF-01) ---

let activeBatchDepth = 0;
const batchEndListeners = new Set<() => void>();

export function isBookmarkBatchActive(): boolean {
  return activeBatchDepth > 0;
}

export function onBookmarkBatchEnded(listener: () => void): () => void {
  batchEndListeners.add(listener);
  return () => {
    batchEndListeners.delete(listener);
  };
}

export async function runInBookmarkBatch<T>(fn: () => Promise<T>): Promise<T> {
  activeBatchDepth += 1;
  try {
    return await fn();
  } finally {
    activeBatchDepth = Math.max(0, activeBatchDepth - 1);
    if (activeBatchDepth === 0) {
      for (const listener of batchEndListeners) {
        listener();
      }
    }
  }
}

// --- Native Root Classification & 1:N RootTreeMap (BUG-05) ---

function classifyRootSlot(node: NativeNode): RootSlot | null {
  const id = node.id;
  if (id === 'toolbar_____') return 'toolbar';
  if (id === 'menu________') return 'menu';
  if (id === 'unfiled_____') return 'other';
  if (id === 'mobile______') return 'mobile';

  const folderType = node.folderType;
  if (folderType === 'bookmarks-bar') return 'toolbar';
  if (folderType === 'other') return 'other';
  if (folderType === 'mobile') return 'mobile';

  if (id === '1') return 'toolbar';
  if (id === '2') return 'other';
  if (id === '3') return 'mobile';

  const lower = (node.title || '').trim().toLowerCase();
  if (
    lower === 'bookmarks bar' ||
    lower === 'favorites bar' ||
    lower === '书签栏' ||
    lower === '收藏夹栏' ||
    lower === '书签工具栏'
  ) {
    return 'toolbar';
  }
  if (lower === 'bookmarks menu' || lower === '书签菜单') {
    return 'menu';
  }
  if (lower === 'mobile bookmarks' || lower === '移动设备书签' || lower === '移动书签') {
    return 'mobile';
  }
  if (
    lower === 'other bookmarks' ||
    lower === 'other favorites' ||
    lower === '其他书签' ||
    lower === '其他收藏夹'
  ) {
    return 'other';
  }
  return null;
}

function compareRootsAccountFirst(a: { syncing?: boolean }, b: { syncing?: boolean }): number {
  const rankA = a.syncing === true ? 0 : 1;
  const rankB = b.syncing === true ? 0 : 1;
  return rankA - rankB;
}

export function getPrimaryRoot(roots: RootTreeMap, slot: RootSlot): Folder | null {
  const list = roots[slot];
  return list.find((folder) => folder.syncing === true) ?? list[0] ?? null;
}

function convertNativeNode(
  node: NativeNode,
  rootSlot: RootSlot,
  fallbackIndex: number,
  isRootFolder: boolean = false,
): BookmarkTreeNode | null {
  const parentId = node.parentId ?? '';
  const dateAdded = node.dateAdded ?? Date.now();
  const index = node.index ?? fallbackIndex;

  if (typeof node.url === 'string' && node.url.length > 0) {
    const bookmark: Bookmark = {
      kind: 'bookmark',
      id: node.id,
      parentId,
      rootSlot,
      title: node.title || node.url,
      url: node.url,
      canonicalUrl: toCanonicalUrl(node.url),
      dateAdded,
      index,
    };
    return bookmark;
  }

  if (node.type === 'separator') {
    return null;
  }

  const children: BookmarkTreeNode[] = [];
  const rawChildren = (node.children ?? []) as NativeNode[];
  for (let i = 0; i < rawChildren.length; i += 1) {
    const rawChild = rawChildren[i];
    if (!rawChild) {
      continue;
    }
    const converted = convertNativeNode(rawChild, rootSlot, i, false);
    if (converted) {
      children.push(converted);
    }
  }

  const folder: Folder = {
    kind: 'folder',
    id: node.id,
    parentId,
    rootSlot,
    title: node.title || '',
    dateAdded,
    index,
    ...(isRootFolder && typeof node.syncing === 'boolean' ? { syncing: node.syncing } : {}),
    children,
  };
  return folder;
}

export async function loadRootTrees(): Promise<RootTreeMap> {
  const tree = (await browser.bookmarks.getTree()) as NativeNode[];
  const topRoot = tree[0];
  const buckets: Record<RootSlot, Folder[]> = {
    toolbar: [],
    other: [],
    menu: [],
    mobile: [],
  };

  if (!topRoot || !topRoot.children) {
    return createEmptyRootTreeMap();
  }

  const topChildren = topRoot.children as NativeNode[];
  for (let i = 0; i < topChildren.length; i += 1) {
    const child = topChildren[i];
    if (!child) {
      continue;
    }
    const slot = classifyRootSlot(child);
    if (!slot) {
      continue;
    }
    const converted = convertNativeNode(child, slot, i, true);
    if (converted && converted.kind === 'folder') {
      buckets[slot].push(converted);
    }
  }

  for (const slot of ROOT_SLOTS) {
    buckets[slot].sort(compareRootsAccountFirst);
  }

  return buckets;
}

// --- Shallow On-Demand TopBar Readers (PERF-04, avoids getTree()) ---

async function loadDirectTopLevelRoots(): Promise<NativeNode[]> {
  const candidateIds = isFirefoxRuntime() ? ['root________', '0'] : ['0', 'root________'];
  for (const rootId of candidateIds) {
    try {
      const children = (await browser.bookmarks.getChildren(rootId)) as NativeNode[];
      if (Array.isArray(children) && children.length > 0) {
        return children;
      }
    } catch {
      // Try next platform root ID
    }
  }
  const tree = (await browser.bookmarks.getTree()) as NativeNode[];
  return (tree[0]?.children ?? []) as NativeNode[];
}

function toTopBarBookmark(node: NativeNode, rootSlot: RootSlot, fallbackIndex: number): Bookmark {
  const url = node.url ?? '';
  return {
    kind: 'bookmark',
    id: node.id,
    parentId: node.parentId ?? '',
    rootSlot,
    title: node.title || url,
    url,
    canonicalUrl: toCanonicalUrl(url),
    dateAdded: node.dateAdded ?? Date.now(),
    index: node.index ?? fallbackIndex,
  };
}

function toTopBarFolderSummary(
  node: NativeNode,
  rootSlot: RootSlot,
  fallbackIndex: number,
  childCount: number,
): TopBarFolderSummary {
  return {
    kind: 'folder',
    id: node.id,
    parentId: node.parentId ?? '',
    rootSlot,
    title: node.title || '',
    dateAdded: node.dateAdded ?? Date.now(),
    index: node.index ?? fallbackIndex,
    childCount,
    ...(typeof node.syncing === 'boolean' ? { syncing: node.syncing } : {}),
  };
}

// --- Canonical URL Bookmark Index (PERF-04) ---

const BOOKMARK_URL_INDEX_META_KEY = 'canonical-url';
const SESSION_INDEX_SYNCED_KEY = 'bsb_bookmark_url_index_session_synced';
const INDEX_FLUSH_BATCH_SIZE = 200;
const INDEX_FLUSH_DELAY_MS = 25;

let bookmarkIndexSyncInitialized = false;
let inMemoryIndexReady = false;
let nativeImportInProgress = false;
let indexMutationEpoch = 0;
let lastCommittedEpoch = 0;
let rebuildWorkInProgress = false;
let flushWorkInProgress = false;
let sessionSyncWriteInFlight = false;
let desiredSessionSynced: boolean | null = null;
let lastWrittenSessionSynced: boolean | null = null;
let sessionSyncWaiters: Array<() => void> = [];
let bootSyncPromise: Promise<void> | null = null;
let activeRebuildPromise: Promise<void> | null = null;
let rebuildRerunRequested = false;
let activeRebuildDelta: Map<string, CanonicalUrl | null> | null = null;
let activeIndexFlushPromise: Promise<void> | null = null;
let indexFlushTimer: ReturnType<typeof setTimeout> | null = null;
const pendingIndexMutations = new Map<string, CanonicalUrl | null>();

function collectTreeCanonicalUrls(nodes: readonly NativeNode[], out: Map<string, CanonicalUrl>): void {
  for (const node of nodes) {
    if (typeof node.url === 'string' && node.url.length > 0) {
      const canonical = toCanonicalUrl(node.url);
      if (canonical) {
        out.set(node.id, canonical);
      }
    }
    if (Array.isArray(node.children) && node.children.length > 0) {
      collectTreeCanonicalUrls(node.children as NativeNode[], out);
    }
  }
}

function collectRemovedNodeIds(id: string, node: NativeNode | undefined, out: string[]): boolean {
  out.push(id);
  if (!node) {
    return false;
  }
  if (node.type === 'separator' || (typeof node.url === 'string' && node.url.length > 0)) {
    return true;
  }
  if (!Array.isArray(node.children)) {
    return false;
  }
  const walk = (children: readonly NativeNode[]): void => {
    for (const child of children) {
      out.push(child.id);
      if (Array.isArray(child.children) && child.children.length > 0) {
        walk(child.children as NativeNode[]);
      }
    }
  };
  walk(node.children as NativeNode[]);
  return true;
}

async function readSessionIndexSynced(): Promise<boolean> {
  try {
    const sessionStorage = browser.storage?.session;
    if (!sessionStorage || typeof sessionStorage.get !== 'function') {
      return false;
    }
    const res = await sessionStorage.get(SESSION_INDEX_SYNCED_KEY);
    return res[SESSION_INDEX_SYNCED_KEY] === true;
  } catch {
    return false;
  }
}

function writeSessionIndexSyncedValue(synced: boolean): Promise<boolean> {
  const sessionStorage = browser.storage?.session;
  if (!sessionStorage || typeof sessionStorage.set !== 'function') {
    return Promise.resolve(false);
  }
  try {
    return Promise.resolve(sessionStorage.set({ [SESSION_INDEX_SYNCED_KEY]: synced }))
      .then(() => true)
      .catch(() => false);
  } catch {
    return Promise.resolve(false);
  }
}

function flushSessionSyncWrites(): void {
  if (sessionSyncWriteInFlight) {
    return;
  }
  if (desiredSessionSynced === null || desiredSessionSynced === lastWrittenSessionSynced) {
    if (sessionSyncWaiters.length > 0) {
      const waiters = sessionSyncWaiters;
      sessionSyncWaiters = [];
      for (const resolve of waiters) {
        resolve();
      }
    }
    return;
  }
  const target = desiredSessionSynced;
  sessionSyncWriteInFlight = true;
  void writeSessionIndexSyncedValue(target).then((ok) => {
    sessionSyncWriteInFlight = false;
    if (ok) {
      lastWrittenSessionSynced = target;
      if (desiredSessionSynced !== null && desiredSessionSynced !== lastWrittenSessionSynced) {
        flushSessionSyncWrites();
        return;
      }
    }
    if (!ok && (!target || desiredSessionSynced === false)) {
      void db.bookmarkIndexMeta
        .put({
          key: BOOKMARK_URL_INDEX_META_KEY,
          ready: false,
          updatedAt: Date.now(),
        })
        .catch(() => undefined);
    }
    if (sessionSyncWaiters.length > 0) {
      const waiters = sessionSyncWaiters;
      sessionSyncWaiters = [];
      for (const resolve of waiters) {
        resolve();
      }
    }
  });
}

function markSessionIndexDirty(): void {
  desiredSessionSynced = false;
  flushSessionSyncWrites();
}

async function maybeMarkSessionIndexSynced(): Promise<void> {
  if (
    !inMemoryIndexReady ||
    nativeImportInProgress ||
    rebuildWorkInProgress ||
    flushWorkInProgress ||
    pendingIndexMutations.size > 0 ||
    lastCommittedEpoch < indexMutationEpoch
  ) {
    return;
  }
  desiredSessionSynced = true;
  flushSessionSyncWrites();
  if (!sessionSyncWriteInFlight && desiredSessionSynced === lastWrittenSessionSynced) {
    return;
  }
  await new Promise<void>((resolve) => {
    sessionSyncWaiters.push(resolve);
  });
}

async function flushPendingBookmarkIndexMutations(): Promise<void> {
  if (indexFlushTimer !== null) {
    clearTimeout(indexFlushTimer);
    indexFlushTimer = null;
  }

  while (activeIndexFlushPromise || pendingIndexMutations.size > 0) {
    if (activeIndexFlushPromise) {
      await activeIndexFlushPromise;
      continue;
    }
    const runFlush = async (): Promise<void> => {
      flushWorkInProgress = true;
      try {
        while (pendingIndexMutations.size > 0) {
          if (indexFlushTimer !== null) {
            clearTimeout(indexFlushTimer);
            indexFlushTimer = null;
          }
          const batchEpoch = indexMutationEpoch;
          const batch = Array.from(pendingIndexMutations.entries());
          pendingIndexMutations.clear();
          const toPut: BookmarkUrlIndexEntry[] = [];
          const toDelete: string[] = [];
          for (const [bookmarkId, canonicalUrl] of batch) {
            if (canonicalUrl === null) {
              toDelete.push(bookmarkId);
              continue;
            }
            toPut.push({ bookmarkId, canonicalUrl });
          }
          try {
            await db.transaction('rw', db.bookmarkUrlIndex, async () => {
              if (toDelete.length > 0) {
                await db.bookmarkUrlIndex.bulkDelete(toDelete);
              }
              if (toPut.length > 0) {
                await db.bookmarkUrlIndex.bulkPut(toPut);
              }
            });
          } catch (err) {
            inMemoryIndexReady = false;
            markSessionIndexDirty();
            throw err;
          }
          lastCommittedEpoch = Math.max(lastCommittedEpoch, batchEpoch);
        }
      } finally {
        flushWorkInProgress = false;
      }
      await maybeMarkSessionIndexSynced();
    };
    activeIndexFlushPromise = runFlush().finally(() => {
      activeIndexFlushPromise = null;
    });
    await activeIndexFlushPromise;
  }
}

function enqueueIndexMutation(bookmarkId: string, canonicalUrl: CanonicalUrl | null): void {
  indexMutationEpoch += 1;
  markSessionIndexDirty();
  if (activeRebuildDelta !== null) {
    activeRebuildDelta.set(bookmarkId, canonicalUrl);
    return;
  }
  pendingIndexMutations.set(bookmarkId, canonicalUrl);
  if (pendingIndexMutations.size >= INDEX_FLUSH_BATCH_SIZE) {
    void flushPendingBookmarkIndexMutations().catch(() => undefined);
    return;
  }
  if (indexFlushTimer === null) {
    indexFlushTimer = setTimeout(() => {
      indexFlushTimer = null;
      void flushPendingBookmarkIndexMutations().catch(() => undefined);
    }, INDEX_FLUSH_DELAY_MS);
  }
}

async function rebuildBookmarkUrlIndex(forceRerunIfInFlight: boolean): Promise<void> {
  if (activeRebuildPromise) {
    if (forceRerunIfInFlight) {
      indexMutationEpoch += 1;
      markSessionIndexDirty();
      rebuildRerunRequested = true;
    }
    await activeRebuildPromise;
    return;
  }

  const runRebuild = async (): Promise<void> => {
    rebuildWorkInProgress = true;
    try {
      do {
        rebuildRerunRequested = false;
        indexMutationEpoch += 1;
        markSessionIndexDirty();
        if (indexFlushTimer !== null) {
          clearTimeout(indexFlushTimer);
          indexFlushTimer = null;
        }
        pendingIndexMutations.clear();
        if (activeIndexFlushPromise) {
          await activeIndexFlushPromise.catch(() => undefined);
        }
        if (indexFlushTimer !== null) {
          clearTimeout(indexFlushTimer);
          indexFlushTimer = null;
        }
        pendingIndexMutations.clear();

        const delta = new Map<string, CanonicalUrl | null>();
        activeRebuildDelta = delta;
        try {
          const tree = (await browser.bookmarks.getTree()) as NativeNode[];
          const entries = new Map<string, CanonicalUrl>();
          collectTreeCanonicalUrls(tree, entries);
          const snapshotEpoch = indexMutationEpoch;
          for (const [id, canonical] of delta.entries()) {
            if (canonical === null) {
              entries.delete(id);
              continue;
            }
            entries.set(id, canonical);
          }
          delta.clear();

          const rows: BookmarkUrlIndexEntry[] = [];
          for (const [bookmarkId, canonicalUrl] of entries.entries()) {
            rows.push({ bookmarkId, canonicalUrl });
          }

          await db.transaction('rw', [db.bookmarkUrlIndex, db.bookmarkIndexMeta], async () => {
            await db.bookmarkUrlIndex.clear();
            if (rows.length > 0) {
              await db.bookmarkUrlIndex.bulkPut(rows);
            }
            await db.bookmarkIndexMeta.put({
              key: BOOKMARK_URL_INDEX_META_KEY,
              ready: true,
              updatedAt: Date.now(),
            });
          });

          inMemoryIndexReady = true;
          lastCommittedEpoch = Math.max(lastCommittedEpoch, snapshotEpoch);
          for (const [id, canonical] of delta.entries()) {
            pendingIndexMutations.set(id, canonical);
          }
        } finally {
          activeRebuildDelta = null;
        }
      } while (rebuildRerunRequested);

      if (pendingIndexMutations.size > 0) {
        await flushPendingBookmarkIndexMutations();
      }
    } finally {
      rebuildWorkInProgress = false;
    }
    await maybeMarkSessionIndexSynced();
  };

  activeRebuildPromise = runRebuild().finally(() => {
    activeRebuildPromise = null;
  });
  await activeRebuildPromise;
}

export async function scheduleBookmarkUrlIndexRebuild(forceRerunIfInFlight: boolean = true): Promise<void> {
  await rebuildBookmarkUrlIndex(forceRerunIfInFlight);
}

async function isLatestNativeBookmarkConsistentWithIndex(): Promise<boolean> {
  if (typeof browser.bookmarks.getRecent !== 'function') {
    return true;
  }
  let recent: NativeNode[];
  try {
    recent = (await browser.bookmarks.getRecent(1)) as NativeNode[];
  } catch {
    return true;
  }
  const latest = recent[0];
  if (!latest || typeof latest.url !== 'string' || latest.url.length === 0) {
    return true;
  }
  const expectedCanonical = toCanonicalUrl(latest.url);
  if (!expectedCanonical) {
    return true;
  }
  if (pendingIndexMutations.has(latest.id)) {
    return pendingIndexMutations.get(latest.id) === expectedCanonical;
  }
  if (activeIndexFlushPromise) {
    await activeIndexFlushPromise.catch(() => undefined);
  }
  const indexed = await db.bookmarkUrlIndex.get(latest.id);
  return indexed?.canonicalUrl === expectedCanonical;
}

async function syncBookmarkUrlIndexOnBoot(): Promise<void> {
  const [sessionSynced, meta] = await Promise.all([
    readSessionIndexSynced(),
    db.bookmarkIndexMeta.get(BOOKMARK_URL_INDEX_META_KEY),
  ]);
  if (sessionSynced && meta?.ready) {
    if (activeIndexFlushPromise) {
      await activeIndexFlushPromise.catch(() => undefined);
    }
    const hasLostMutation =
      lastCommittedEpoch < indexMutationEpoch &&
      pendingIndexMutations.size === 0 &&
      !activeIndexFlushPromise;
    if (!hasLostMutation && !nativeImportInProgress && (await isLatestNativeBookmarkConsistentWithIndex())) {
      inMemoryIndexReady = true;
      if (desiredSessionSynced === null) {
        lastWrittenSessionSynced = true;
      }
      if (desiredSessionSynced === false) {
        await maybeMarkSessionIndexSynced();
      }
      return;
    }
  }
  await rebuildBookmarkUrlIndex(false);
}

function ensureBookmarkUrlIndexBootSynced(): Promise<void> {
  if (!bootSyncPromise) {
    bootSyncPromise = syncBookmarkUrlIndexOnBoot()
      .catch(() => undefined)
      .finally(() => {
        bootSyncPromise = null;
      });
  }
  return bootSyncPromise;
}

export function initBookmarkUrlIndexSync(): void {
  if (bookmarkIndexSyncInitialized) {
    return;
  }
  bookmarkIndexSyncInitialized = true;

  browser.bookmarks.onCreated?.addListener((_id, bookmark) => {
    if (nativeImportInProgress) {
      return;
    }
    const created = new Map<string, CanonicalUrl>();
    collectTreeCanonicalUrls([bookmark as NativeNode], created);
    for (const [bookmarkId, canonicalUrl] of created.entries()) {
      enqueueIndexMutation(bookmarkId, canonicalUrl);
    }
  });

  browser.bookmarks.onChanged?.addListener((id, changeInfo) => {
    if (nativeImportInProgress || typeof changeInfo.url !== 'string') {
      return;
    }
    const canonical = changeInfo.url.length > 0 ? toCanonicalUrl(changeInfo.url) : '';
    enqueueIndexMutation(id, canonical || null);
  });

  browser.bookmarks.onRemoved?.addListener((id, removeInfo) => {
    if (nativeImportInProgress) {
      return;
    }
    const removedIds: string[] = [];
    const complete = collectRemovedNodeIds(id, removeInfo?.node as NativeNode | undefined, removedIds);
    if (!complete) {
      indexMutationEpoch += 1;
      markSessionIndexDirty();
      scheduleBookmarkUrlIndexRebuild(true).catch(() => undefined);
      return;
    }
    for (const removedId of removedIds) {
      enqueueIndexMutation(removedId, null);
    }
  });

  if (browser.bookmarks.onImportBegan && browser.bookmarks.onImportEnded) {
    browser.bookmarks.onImportBegan.addListener(() => {
      nativeImportInProgress = true;
      indexMutationEpoch += 1;
      markSessionIndexDirty();
    });
    browser.bookmarks.onImportEnded.addListener(() => {
      nativeImportInProgress = false;
      scheduleBookmarkUrlIndexRebuild(true).catch(() => undefined);
    });
  }

  void ensureBookmarkUrlIndexBootSynced();
}

export function recordBookmarkUrlIndexUpsert(bookmarkId: string, url: string): void {
  if (!bookmarkIndexSyncInitialized) {
    return;
  }
  const canonical = toCanonicalUrl(url);
  enqueueIndexMutation(bookmarkId, canonical || null);
}

export function recordBookmarkUrlIndexRemove(bookmarkId: string): void {
  if (!bookmarkIndexSyncInitialized) {
    return;
  }
  enqueueIndexMutation(bookmarkId, null);
}

async function lookupCanonicalUrlInIndex(targetCanonical: CanonicalUrl): Promise<boolean | null> {
  if (bootSyncPromise) {
    await bootSyncPromise;
  }
  if (activeRebuildPromise) {
    await activeRebuildPromise;
  }
  if (!inMemoryIndexReady) {
    await ensureBookmarkUrlIndexBootSynced();
    if (activeRebuildPromise) {
      await activeRebuildPromise;
    }
    if (!inMemoryIndexReady) {
      return null;
    }
  }
  if (pendingIndexMutations.size > 0 || activeIndexFlushPromise) {
    try {
      await flushPendingBookmarkIndexMutations();
    } catch {
      return null;
    }
  }
  if (!inMemoryIndexReady) {
    return null;
  }
  const hit = await db.bookmarkUrlIndex.where('canonicalUrl').equals(targetCanonical).first();
  return hit !== undefined;
}

function buildBroadUrlSearchQuery(targetCanonical: CanonicalUrl): string | null {
  let parsed: URL;
  try {
    parsed = new URL(targetCanonical);
  } catch {
    return null;
  }
  const protocol = parsed.protocol.toLowerCase();
  if (protocol !== 'http:' && protocol !== 'https:') {
    return targetCanonical;
  }
  return parsed.pathname === '/' ? parsed.hostname : `${parsed.hostname} ${parsed.pathname}`;
}

function buildExactUrlSearchCandidates(pageUrl: string, targetCanonical: CanonicalUrl): string[] {
  const candidates = new Set<string>();
  let parsedRaw: URL | null = null;
  try {
    parsedRaw = new URL(pageUrl);
  } catch {
    parsedRaw = null;
  }

  if (parsedRaw) {
    candidates.add(parsedRaw.href);
    const rawProto = parsedRaw.protocol.toLowerCase();
    if (rawProto === 'https:') {
      candidates.add(`http://${parsedRaw.href.slice('https://'.length)}`);
    }
    if (rawProto === 'http:') {
      candidates.add(`https://${parsedRaw.href.slice('http://'.length)}`);
    }
  }

  let parsedCanonical: URL | null = null;
  try {
    parsedCanonical = new URL(targetCanonical);
  } catch {
    parsedCanonical = null;
  }

  if (parsedCanonical) {
    const proto = parsedCanonical.protocol.toLowerCase();
    candidates.add(parsedCanonical.href);
    if (proto === 'https:') {
      candidates.add(`http://${parsedCanonical.href.slice('https://'.length)}`);
    }
    if (parsedCanonical.pathname !== '/' && !parsedCanonical.pathname.endsWith('/')) {
      const withSlash = `${parsedCanonical.origin}${parsedCanonical.pathname}/${parsedCanonical.search}${parsedCanonical.hash}`;
      candidates.add(withSlash);
      if (proto === 'https:') {
        candidates.add(`http://${withSlash.slice('https://'.length)}`);
      }
    }
  }

  return Array.from(candidates);
}

async function checkUrlBookmarkedShallow(
  pageUrl: string | undefined,
  toolbarBookmarks: readonly Bookmark[],
): Promise<boolean> {
  if (!pageUrl) {
    return false;
  }
  const targetCanonical = toCanonicalUrl(pageUrl);
  if (!targetCanonical) {
    return false;
  }
  if (toolbarBookmarks.some((b) => b.canonicalUrl === targetCanonical)) {
    return true;
  }

  const indexedMatch = await lookupCanonicalUrlInIndex(targetCanonical);
  if (indexedMatch !== null) {
    return indexedMatch;
  }

  if (typeof browser.bookmarks.search !== 'function') {
    return false;
  }

  const hasCanonicalMatch = (matches: readonly NativeNode[]): boolean =>
    matches.some(
      (node) => typeof node.url === 'string' && node.url.length > 0 && toCanonicalUrl(node.url) === targetCanonical,
    );

  const candidates = buildExactUrlSearchCandidates(pageUrl, targetCanonical);
  for (const candidateUrl of candidates) {
    try {
      const matches = (await browser.bookmarks.search({ url: candidateUrl })) as NativeNode[];
      if (hasCanonicalMatch(matches)) {
        return true;
      }
    } catch {
      // Ignore URL candidates rejected by browser.bookmarks.search({ url })
    }
  }

  const broadQuery = buildBroadUrlSearchQuery(targetCanonical);
  if (broadQuery) {
    try {
      const matches = (await browser.bookmarks.search(broadQuery)) as NativeNode[];
      if (hasCanonicalMatch(matches)) {
        return true;
      }
    } catch {
      // Ignore query strings rejected by browser.bookmarks.search
    }
  }

  return false;
}

export interface ShallowTopBarData {
  readonly toolbarItems: readonly TopBarStripItem[];
  readonly trailingRoots: readonly TopBarTrailingRoot[];
  readonly currentPageSaved: boolean;
  readonly directBookmarkOrigins: readonly string[];
}

export async function loadTopBarInitialData(
  currentPageUrl: string | undefined,
  locale: LocaleMode,
): Promise<ShallowTopBarData> {
  const topNodes = await loadDirectTopLevelRoots();
  const rootsBySlot: Record<RootSlot, NativeNode[]> = {
    toolbar: [],
    other: [],
    menu: [],
    mobile: [],
  };

  for (const node of topNodes) {
    const slot = classifyRootSlot(node);
    if (slot) {
      rootsBySlot[slot].push(node);
    }
  }
  for (const slot of ROOT_SLOTS) {
    rootsBySlot[slot].sort(compareRootsAccountFirst);
  }

  const toolbarItems: TopBarStripItem[] = [];
  const toolbarBookmarks: Bookmark[] = [];
  const originSet = new Set<string>();

  for (const toolbarRoot of rootsBySlot.toolbar) {
    const directChildren = (await browser.bookmarks.getChildren(toolbarRoot.id)) as NativeNode[];
    for (let i = 0; i < directChildren.length; i += 1) {
      const child = directChildren[i];
      if (!child || child.type === 'separator') {
        continue;
      }
      if (typeof child.url === 'string' && child.url.length > 0) {
        const bm = toTopBarBookmark(child, 'toolbar', toolbarItems.length);
        toolbarItems.push(bm);
        toolbarBookmarks.push(bm);
        const origin = extractOrigin(bm.url);
        if (origin) {
          originSet.add(origin);
        }
        continue;
      }
      toolbarItems.push(toTopBarFolderSummary(child, 'toolbar', toolbarItems.length, 0));
    }
  }

  const trailingRoots: TopBarTrailingRoot[] = [];
  for (const slot of ['other', 'menu', 'mobile'] as const) {
    const slotRoots = rootsBySlot[slot];
    if (slotRoots.length === 0) {
      continue;
    }
    let itemCount = 0;
    const nonEmptyIds: string[] = [];
    for (const root of slotRoots) {
      const directChildren = (await browser.bookmarks.getChildren(root.id)) as NativeNode[];
      const visibleCount = directChildren.filter((child) => child.type !== 'separator').length;
      if (visibleCount > 0) {
        itemCount += visibleCount;
        nonEmptyIds.push(root.id);
      }
    }
    if (itemCount > 0) {
      trailingRoots.push({
        slot,
        folderIds: nonEmptyIds,
        title: getRootSlotLabel(slot, locale),
        itemCount,
      });
    }
  }

  const currentPageSaved = await checkUrlBookmarkedShallow(currentPageUrl, toolbarBookmarks);
  return {
    toolbarItems,
    trailingRoots,
    currentPageSaved,
    directBookmarkOrigins: Array.from(originSet),
  };
}

export async function loadTopBarFolderItems(
  folderIds: readonly string[],
  rootSlot: RootSlot,
): Promise<{
  readonly items: readonly TopBarStripItem[];
  readonly canonicalUrls: readonly CanonicalUrl[];
  readonly origins: readonly string[];
}> {
  const items: TopBarStripItem[] = [];
  const canonicalUrls: CanonicalUrl[] = [];
  const origins = new Set<string>();

  for (const folderId of folderIds) {
    const directChildren = (await browser.bookmarks.getChildren(folderId)) as NativeNode[];
    for (let i = 0; i < directChildren.length; i += 1) {
      const child = directChildren[i];
      if (!child || child.type === 'separator') {
        continue;
      }
      if (typeof child.url === 'string' && child.url.length > 0) {
        const bm = toTopBarBookmark(child, rootSlot, items.length);
        items.push(bm);
        canonicalUrls.push(bm.canonicalUrl);
        const origin = extractOrigin(bm.url);
        if (origin) {
          origins.add(origin);
        }
        continue;
      }
      let subCount = 0;
      try {
        const subChildren = (await browser.bookmarks.getChildren(child.id)) as NativeNode[];
        subCount = subChildren.filter((c) => c.type !== 'separator').length;
      } catch {
        subCount = 0;
      }
      items.push(toTopBarFolderSummary(child, rootSlot, items.length, subCount));
    }
  }

  return {
    items,
    canonicalUrls,
    origins: Array.from(origins),
  };
}

// --- Tree Lookup Helpers ---

export function findFolderById(roots: RootTreeMap, folderId: string): Folder | null {
  const search = (nodes: readonly BookmarkTreeNode[]): Folder | null => {
    for (const node of nodes) {
      if (node.kind !== 'folder') {
        continue;
      }
      if (node.id === folderId) {
        return node;
      }
      const nested = search(node.children);
      if (nested) {
        return nested;
      }
    }
    return null;
  };

  for (const slot of ROOT_SLOTS) {
    for (const root of roots[slot]) {
      if (root.id === folderId) {
        return root;
      }
      const found = search(root.children);
      if (found) {
        return found;
      }
    }
  }
  return null;
}

export function listAllFolders(
  roots: RootTreeMap,
  locale: LocaleMode = 'auto',
): { id: string; label: string; rootSlot: RootSlot }[] {
  const result: { id: string; label: string; rootSlot: RootSlot }[] = [];
  const walk = (folder: Folder, trail: readonly string[], overrideTitle?: string): void => {
    const pathParts = [...trail, overrideTitle ?? folder.title];
    result.push({ id: folder.id, label: pathParts.join(' / '), rootSlot: folder.rootSlot });
    for (const child of folder.children) {
      if (child.kind === 'folder') {
        walk(child, pathParts);
      }
    }
  };

  for (const slot of ROOT_SLOTS) {
    const slotRoots = roots[slot];
    const hasMultiple = slotRoots.length > 1;
    for (const root of slotRoots) {
      const displayTitle = hasMultiple
        ? getRootDisplayLabel(slot, locale, root.syncing, true)
        : root.title || getRootSlotLabel(slot, locale);
      walk(root, [], displayTitle);
    }
  }
  return result;
}

export async function createBookmarkInFolder(
  title: string,
  url: string,
  parentId?: string,
): Promise<{ id: string; alreadyExisted: boolean }> {
  const roots = await loadRootTrees();
  const targetParentId =
    parentId ?? getPrimaryRoot(roots, 'toolbar')?.id ?? getPrimaryRoot(roots, 'other')?.id;
  if (!targetParentId) {
    throw new Error('No writable bookmark root folder found.');
  }

  const canonical = toCanonicalUrl(url);
  const targetFolder = findFolderById(roots, targetParentId);
  if (targetFolder) {
    const existing = targetFolder.children.find(
      (node): node is Bookmark => node.kind === 'bookmark' && node.canonicalUrl === canonical,
    );
    if (existing) {
      return { id: existing.id, alreadyExisted: true };
    }
  }

  const created = await browser.bookmarks.create({
    parentId: targetParentId,
    title: title.trim() || url,
    url: url.trim(),
  });
  return { id: created.id, alreadyExisted: false };
}

// --- Per-Folder Children Cache (PERF-02) ---

interface CachedFolderIndex {
  readonly foldersByTitle: Map<string, string>;
  readonly bookmarkCanonicals: Set<CanonicalUrl>;
}

class FolderChildrenCache {
  private readonly loaded = new Map<string, CachedFolderIndex>();

  async load(parentId: string): Promise<CachedFolderIndex> {
    const existing = this.loaded.get(parentId);
    if (existing) {
      return existing;
    }
    const children = (await browser.bookmarks.getChildren(parentId)) as NativeNode[];
    const foldersByTitle = new Map<string, string>();
    const bookmarkCanonicals = new Set<CanonicalUrl>();
    for (const child of children) {
      if (typeof child.url === 'string' && child.url.length > 0) {
        bookmarkCanonicals.add(toCanonicalUrl(child.url));
        continue;
      }
      if (child.type !== 'separator' && !foldersByTitle.has(child.title)) {
        foldersByTitle.set(child.title, child.id);
      }
    }
    const index: CachedFolderIndex = { foldersByTitle, bookmarkCanonicals };
    this.loaded.set(parentId, index);
    return index;
  }

  async ensureChildFolder(parentId: string, title: string): Promise<string> {
    const index = await this.load(parentId);
    const existingId = index.foldersByTitle.get(title);
    if (existingId) {
      return existingId;
    }
    const created = await browser.bookmarks.create({ parentId, title });
    index.foldersByTitle.set(title, created.id);
    this.loaded.set(created.id, {
      foldersByTitle: new Map(),
      bookmarkCanonicals: new Set(),
    });
    return created.id;
  }
}

async function resolveSlotContainerId(
  roots: RootTreeMap,
  slot: RootSlot,
  locale: LocaleMode,
  cache: FolderChildrenCache,
  preferredRootId?: string,
  preferredSyncing?: boolean,
): Promise<string | null> {
  const slotRoots = roots[slot];
  if (preferredRootId) {
    const exactMatch = slotRoots.find((folder) => folder.id === preferredRootId);
    if (exactMatch) {
      return exactMatch.id;
    }
  }
  if (preferredSyncing !== undefined) {
    const syncingMatch = slotRoots.find((folder) => folder.syncing === preferredSyncing);
    if (syncingMatch) {
      return syncingMatch.id;
    }
  }

  const primary = getPrimaryRoot(roots, slot);
  if (primary) {
    return primary.id;
  }
  const fallbackParent = getPrimaryRoot(roots, 'other') ?? getPrimaryRoot(roots, 'toolbar');
  if (!fallbackParent) {
    return null;
  }
  return cache.ensureChildFolder(fallbackParent.id, getRootSlotLabel(slot, locale));
}

// --- Cross-Tab Exclusive Lock (BUG-02, BUG-03) ---

const FALLBACK_LOCK_QUEUES_SYMBOL = Symbol.for('browser-smart-bookmark.async-lock-queues');

function getFallbackLockQueues(): Map<string, Promise<unknown>> {
  const host = globalThis as Record<PropertyKey, unknown>;
  const existing = host[FALLBACK_LOCK_QUEUES_SYMBOL];
  if (existing instanceof Map) {
    return existing as Map<string, Promise<unknown>>;
  }
  const created = new Map<string, Promise<unknown>>();
  host[FALLBACK_LOCK_QUEUES_SYMBOL] = created;
  return created;
}

async function withCrossTabLock<T>(lockName: string, fn: () => Promise<T>): Promise<T> {
  const lockManager = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  if (lockManager && typeof lockManager.request === 'function') {
    return lockManager.request(lockName, { mode: 'exclusive' }, () => fn());
  }

  const queues = getFallbackLockQueues();
  const prev = queues.get(lockName);
  const run = (prev ? prev.catch(() => undefined) : Promise.resolve()).then(() => fn());
  queues.set(lockName, run);
  try {
    return await run;
  } finally {
    if (queues.get(lockName) === run) {
      queues.delete(lockName);
    }
  }
}

async function isNativeBookmarkLive(id: string): Promise<boolean> {
  if (typeof browser.bookmarks.get === 'function') {
    try {
      const nodes = (await browser.bookmarks.get(id)) as NativeNode[];
      return nodes.some((node) => node.id === id && typeof node.url === 'string' && node.url.length > 0);
    } catch {
      return false;
    }
  }
  const roots = await loadRootTrees();
  return flattenRootTrees(roots).some((entry) => entry.bookmark.id === id);
}

async function findMissingLiveBookmarkIds(keepIds: readonly string[]): Promise<string[]> {
  const uniqueIds = Array.from(new Set(keepIds));
  if (uniqueIds.length === 0) {
    return [];
  }
  if (typeof browser.bookmarks.get === 'function') {
    const checks = await Promise.all(
      uniqueIds.map(async (id) => ({ id, alive: await isNativeBookmarkLive(id) })),
    );
    return checks.filter((entry) => !entry.alive).map((entry) => entry.id);
  }
  const roots = await loadRootTrees();
  const liveIds = new Set(flattenRootTrees(roots).map((entry) => entry.bookmark.id));
  return uniqueIds.filter((id) => !liveIds.has(id));
}

// --- Delete, Dedup Merge & Redirect Replace with Snapshot + Stats Delta (BUG-03, BUG-08) ---

export class MissingKeepBookmarkError extends Error {
  readonly missingKeepIds: readonly string[];

  constructor(missingKeepIds: readonly string[]) {
    super('Duplicate merge aborted: the kept bookmark no longer exists in the native bookmark tree.');
    this.name = 'MissingKeepBookmarkError';
    this.missingKeepIds = missingKeepIds;
  }
}

function cloneUrlStats(stats: UrlStats): UrlStats {
  return {
    canonicalUrl: stats.canonicalUrl,
    visitsByClient: { ...stats.visitsByClient },
    lastVisitedAt: stats.lastVisitedAt,
    ...(stats.ownLastVisitedAt !== undefined ? { ownLastVisitedAt: stats.ownLastVisitedAt } : {}),
    updatedAt: stats.updatedAt,
    ...(stats.appliedMergeIds !== undefined ? { appliedMergeIds: [...stats.appliedMergeIds] } : {}),
    ...(stats.appliedMergeLastVisitedAt !== undefined
      ? { appliedMergeLastVisitedAt: { ...stats.appliedMergeLastVisitedAt } }
      : {}),
  };
}

export async function deleteBookmarksWithSnapshot(
  bookmarkIds: readonly string[],
  reason: TrashReason,
): Promise<TrashSnapshot | null> {
  if (bookmarkIds.length === 0) {
    return null;
  }

  const idSet = new Set(bookmarkIds);
  const roots = await loadRootTrees();
  const flat = flattenRootTrees(roots);
  const statsMap = await getAllUrlStatsMap();

  const items: TrashItem[] = [];
  const statsBackup: Record<CanonicalUrl, UrlStats> = {};
  const idsToRemove: string[] = [];

  for (const entry of flat) {
    if (!idSet.has(entry.bookmark.id)) {
      continue;
    }
    idsToRemove.push(entry.bookmark.id);
    items.push({
      rootSlot: entry.bookmark.rootSlot,
      ...(entry.rootId ? { rootId: entry.rootId } : {}),
      ...(entry.rootSyncing !== undefined ? { syncing: entry.rootSyncing } : {}),
      parentId: entry.bookmark.parentId,
      ...(entry.folderIdPath ? { folderIdPath: entry.folderIdPath.slice(1) } : {}),
      folderPath: entry.folderPath.slice(1),
      title: entry.bookmark.title,
      url: entry.bookmark.url,
      dateAdded: entry.bookmark.dateAdded,
    });
    const stats = statsMap[entry.bookmark.canonicalUrl];
    if (stats) {
      statsBackup[entry.bookmark.canonicalUrl] = cloneUrlStats(stats);
    }
  }

  if (idsToRemove.length === 0) {
    return null;
  }

  const snapshot: TrashSnapshot = {
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    reason,
    items,
    statsBackup,
  };
  await saveTrashSnapshot(snapshot);

  await runInBookmarkBatch(async () => {
    for (const id of idsToRemove) {
      try {
        await browser.bookmarks.remove(id);
      } catch {
        // Ignore already-removed IDs during batch cleanup
      }
    }
  });

  return snapshot;
}

export async function deleteFolderWithSnapshot(
  folderId: string,
): Promise<{ readonly snapshot: TrashSnapshot; readonly removedBookmarkIds: readonly string[] } | null> {
  const roots = await loadRootTrees();

  interface LocatedFolder {
    readonly rootSlot: RootSlot;
    readonly rootFolder: Folder;
    readonly folder: Folder;
    readonly ancestorIdPath: readonly string[];
    readonly ancestorTitlePath: readonly string[];
  }

  let located: LocatedFolder | null = null;
  const searchChildren = (
    parent: Folder,
    rootSlot: RootSlot,
    rootFolder: Folder,
    idPath: readonly string[],
    titlePath: readonly string[],
  ): void => {
    if (located) {
      return;
    }
    for (const child of parent.children) {
      if (child.kind !== 'folder') {
        continue;
      }
      if (child.id === folderId) {
        located = {
          rootSlot,
          rootFolder,
          folder: child,
          ancestorIdPath: idPath,
          ancestorTitlePath: titlePath,
        };
        return;
      }
      searchChildren(child, rootSlot, rootFolder, [...idPath, child.id], [...titlePath, child.title]);
      if (located) {
        return;
      }
    }
  };

  for (const slot of ROOT_SLOTS) {
    for (const rootFolder of roots[slot]) {
      if (rootFolder.id === folderId) {
        return null;
      }
      searchChildren(rootFolder, slot, rootFolder, [], []);
      if (located) {
        break;
      }
    }
    if (located) {
      break;
    }
  }

  if (!located) {
    return null;
  }

  const target: LocatedFolder = located;
  const statsMap = await getAllUrlStatsMap();
  const items: TrashItem[] = [];
  const statsBackup: Record<CanonicalUrl, UrlStats> = {};
  const removedBookmarkIds: string[] = [];

  const collectBookmarks = (
    folder: Folder,
    idPath: readonly string[],
    titlePath: readonly string[],
  ): void => {
    for (const child of folder.children) {
      if (child.kind === 'folder') {
        collectBookmarks(child, [...idPath, child.id], [...titlePath, child.title]);
        continue;
      }
      removedBookmarkIds.push(child.id);
      items.push({
        rootSlot: target.rootSlot,
        rootId: target.rootFolder.id,
        ...(target.rootFolder.syncing !== undefined ? { syncing: target.rootFolder.syncing } : {}),
        parentId: child.parentId,
        folderIdPath: idPath,
        folderPath: titlePath,
        title: child.title,
        url: child.url,
        dateAdded: child.dateAdded,
      });
      const stats = statsMap[child.canonicalUrl];
      if (stats) {
        statsBackup[child.canonicalUrl] = cloneUrlStats(stats);
      }
    }
  };

  collectBookmarks(
    target.folder,
    [...target.ancestorIdPath, target.folder.id],
    [...target.ancestorTitlePath, target.folder.title],
  );

  const treeBackup: TrashRootBackup[] = [
    {
      rootSlot: target.rootSlot,
      rootId: target.rootFolder.id,
      ...(target.rootFolder.syncing !== undefined ? { syncing: target.rootFolder.syncing } : {}),
      parentId: target.folder.parentId,
      folderIdPath: target.ancestorIdPath,
      folderPath: target.ancestorTitlePath,
      nodes: toExportNodes([target.folder]),
    },
  ];

  const snapshot: TrashSnapshot = {
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    reason: 'delete',
    items,
    treeBackup,
    statsBackup,
  };
  await saveTrashSnapshot(snapshot);

  await runInBookmarkBatch(async () => {
    await browser.bookmarks.removeTree(folderId);
  });

  return { snapshot, removedBookmarkIds };
}

export async function mergeDuplicateBookmarksWithSnapshot(
  keepId: string,
  removeIds: readonly string[],
): Promise<TrashSnapshot | null> {
  return mergeDuplicateGroupsWithSnapshot([{ keepId, removeIds }]);
}

export async function mergeDuplicateGroupsWithSnapshot(
  groups: readonly { readonly keepId: string; readonly removeIds: readonly string[] }[],
): Promise<TrashSnapshot | null> {
  return withCrossTabLock('bsb:dedup-merge', async () => {
    const roots = await loadRootTrees();
    const flat = flattenRootTrees(roots);
    const entryById = new Map(flat.map((e) => [e.bookmark.id, e]));

    // Hard invariant guard (BUG-03): verify against the live native bookmark tree that every
    // group's kept bookmark still exists and is never scheduled for deletion.
    const allRemoveIds = new Set<string>();
    const allKeepIds = new Set<string>();
    const missingKeepIds: string[] = [];
    const validLiveGroups: { keepId: string; removeIds: string[] }[] = [];

    for (const group of groups) {
      const memberIds = Array.from(new Set([group.keepId, ...group.removeIds]));
      const requestedRemovals = Array.from(new Set(group.removeIds));
      if (requestedRemovals.length === 0) {
        continue;
      }
      if (!group.keepId || requestedRemovals.includes(group.keepId)) {
        throw new Error('Duplicate merge plan would remove the kept bookmark. Keep at least one copy per group.');
      }
      const remainingMembers = memberIds.filter((id) => !requestedRemovals.includes(id));
      if (remainingMembers.length === 0) {
        throw new Error('Duplicate merge plan would remove all copies in a group. Keep at least one copy.');
      }
      const liveRemovals = requestedRemovals.filter((id) => entryById.has(id));
      if (liveRemovals.length === 0) {
        continue;
      }
      if (!entryById.has(group.keepId)) {
        missingKeepIds.push(group.keepId);
        continue;
      }
      allKeepIds.add(group.keepId);
      for (const rid of liveRemovals) {
        allRemoveIds.add(rid);
      }
      validLiveGroups.push({ keepId: group.keepId, removeIds: liveRemovals });
    }

    if (missingKeepIds.length > 0) {
      throw new MissingKeepBookmarkError(missingKeepIds);
    }

    for (const keepId of allKeepIds) {
      if (allRemoveIds.has(keepId)) {
        throw new Error('Overlapping duplicate groups conflict: a kept bookmark is marked for removal by another group.');
      }
    }

    if (allRemoveIds.size === 0) {
      return null;
    }

    const statsMap = await getAllUrlStatsMap();

    const buildDedupArtifacts = (
      targetRemoveIds: ReadonlySet<string>,
      excludedKeepIds: ReadonlySet<string> = new Set(),
    ) => {
      const pendingStats: Record<CanonicalUrl, UrlStats> = { ...statsMap };
      const dirtyStatsKeys = new Set<CanonicalUrl>();
      const absorbedCanonicalsByTarget = new Map<CanonicalUrl, Set<CanonicalUrl>>();
      const mergeTrackers = new Map<
        CanonicalUrl,
        {
          preMergeStats: UrlStats | null;
          addedVisitsByClient: Record<string, number>;
          absorbedLastVisitedAt: number;
        }
      >();

      for (const group of validLiveGroups) {
        if (excludedKeepIds.has(group.keepId)) {
          continue;
        }
        const keptEntry = entryById.get(group.keepId);
        if (!keptEntry) {
          continue;
        }
        const keptCanonical = keptEntry.bookmark.canonicalUrl;
        const absorbedSet = absorbedCanonicalsByTarget.get(keptCanonical) ?? new Set<CanonicalUrl>();
        absorbedCanonicalsByTarget.set(keptCanonical, absorbedSet);

        for (const rid of group.removeIds) {
          if (!targetRemoveIds.has(rid)) {
            continue;
          }
          const removedEntry = entryById.get(rid);
          if (!removedEntry) {
            continue;
          }
          const removedCanonical = removedEntry.bookmark.canonicalUrl;
          if (removedCanonical === keptCanonical || absorbedSet.has(removedCanonical)) {
            continue;
          }
          absorbedSet.add(removedCanonical);

          const absorbed = statsMap[removedCanonical];
          if (!absorbed) {
            continue;
          }

          const tracker = mergeTrackers.get(keptCanonical) ?? {
            preMergeStats: statsMap[keptCanonical] ? cloneUrlStats(statsMap[keptCanonical]) : null,
            addedVisitsByClient: {},
            absorbedLastVisitedAt: 0,
          };
          for (const [clientId, count] of Object.entries(absorbed.visitsByClient)) {
            if (count > 0) {
              tracker.addedVisitsByClient[clientId] = (tracker.addedVisitsByClient[clientId] ?? 0) + count;
            }
          }
          tracker.absorbedLastVisitedAt = Math.max(tracker.absorbedLastVisitedAt, absorbed.lastVisitedAt);
          mergeTrackers.set(keptCanonical, tracker);

          pendingStats[keptCanonical] = combineDistinctUrlStats(pendingStats[keptCanonical], absorbed, keptCanonical);
          dirtyStatsKeys.add(keptCanonical);
        }
      }

      const items: TrashItem[] = [];
      const itemById = new Map<string, TrashItem>();
      const statsBackup: Record<CanonicalUrl, UrlStats> = {};
      const idsToRemove: string[] = [];

      for (const entry of flat) {
        if (!targetRemoveIds.has(entry.bookmark.id)) {
          continue;
        }
        idsToRemove.push(entry.bookmark.id);
        const trashItem: TrashItem = {
          rootSlot: entry.bookmark.rootSlot,
          ...(entry.rootId ? { rootId: entry.rootId } : {}),
          ...(entry.rootSyncing !== undefined ? { syncing: entry.rootSyncing } : {}),
          parentId: entry.bookmark.parentId,
          ...(entry.folderIdPath ? { folderIdPath: entry.folderIdPath.slice(1) } : {}),
          folderPath: entry.folderPath.slice(1),
          title: entry.bookmark.title,
          url: entry.bookmark.url,
          dateAdded: entry.bookmark.dateAdded,
        };
        items.push(trashItem);
        itemById.set(entry.bookmark.id, trashItem);
        const stats = statsMap[entry.bookmark.canonicalUrl];
        if (stats) {
          statsBackup[entry.bookmark.canonicalUrl] = cloneUrlStats(stats);
        }
      }

      const statsMerges: TrashStatsMerge[] = [];
      for (const [targetCanonicalUrl, tracker] of mergeTrackers.entries()) {
        const mergedRecord = pendingStats[targetCanonicalUrl];
        statsMerges.push({
          mergeId: crypto.randomUUID(),
          targetCanonicalUrl,
          addedVisitsByClient: tracker.addedVisitsByClient,
          preMergeStats: tracker.preMergeStats,
          postMergeLastVisitedAt: mergedRecord?.lastVisitedAt ?? 0,
          absorbedLastVisitedAt: tracker.absorbedLastVisitedAt,
        });
      }

      return { items, itemById, statsBackup, idsToRemove, statsMerges, dirtyStatsKeys };
    };

    const planned = buildDedupArtifacts(allRemoveIds);
    if (planned.idsToRemove.length === 0) {
      return null;
    }

    const snapshot: TrashSnapshot = {
      id: crypto.randomUUID(),
      createdAt: Date.now(),
      reason: 'dedup',
      items: planned.items,
      statsBackup: planned.statsBackup,
      ...(planned.statsMerges.length > 0 ? { statsMerges: planned.statsMerges } : {}),
    };
    await saveTrashSnapshot(snapshot);

    // Re-verify every kept bookmark immediately before native deletion (BUG-03):
    // closes the race window where an external actor deletes the keeper while stats/snapshot I/O runs.
    const missingBeforeDelete = await findMissingLiveBookmarkIds(Array.from(allKeepIds));
    if (missingBeforeDelete.length > 0) {
      await db.trashSnapshots.delete(snapshot.id).catch(() => undefined);
      throw new MissingKeepBookmarkError(missingBeforeDelete);
    }

    const actuallyRemovedIds = new Set<string>();
    const removedIdsByKeepId = new Map<string, string[]>();
    const missingKeepIdsAfterStart = new Set<string>();
    let hasAwaitedRemove = false;

    await runInBookmarkBatch(async () => {
      for (const group of validLiveGroups) {
        if (missingKeepIdsAfterStart.has(group.keepId)) {
          continue;
        }
        const groupRemoved = removedIdsByKeepId.get(group.keepId) ?? [];
        for (const rid of group.removeIds) {
          if (actuallyRemovedIds.has(rid)) {
            continue;
          }
          if (hasAwaitedRemove) {
            const keeperAlive = await isNativeBookmarkLive(group.keepId);
            if (!keeperAlive) {
              missingKeepIdsAfterStart.add(group.keepId);
              break;
            }
          }
          hasAwaitedRemove = true;
          try {
            await browser.bookmarks.remove(rid);
            actuallyRemovedIds.add(rid);
            groupRemoved.push(rid);
          } catch {
            // Ignore already-removed IDs during batch cleanup
          }
        }
        if (groupRemoved.length > 0) {
          removedIdsByKeepId.set(group.keepId, groupRemoved);
        }
        // Post-removal verification (BUG-03): Chrome get() and remove() are separate calls;
        // verify the keeper is still alive after each group's final removal before reporting success.
        if (!missingKeepIdsAfterStart.has(group.keepId)) {
          const keeperStillAlive = await isNativeBookmarkLive(group.keepId);
          if (!keeperStillAlive) {
            missingKeepIdsAfterStart.add(group.keepId);
          }
        }
      }

      if (validLiveGroups.length > 1) {
        const survivingTouchedKeepIds = Array.from(removedIdsByKeepId.keys()).filter(
          (keepId) => !missingKeepIdsAfterStart.has(keepId),
        );
        if (survivingTouchedKeepIds.length > 0) {
          const missingAtEnd = await findMissingLiveBookmarkIds(survivingTouchedKeepIds);
          for (const id of missingAtEnd) {
            missingKeepIdsAfterStart.add(id);
          }
        }
      }

      // Compensate any group whose keeper disappeared before completion by restoring
      // every duplicate copy this operation removed for that group.
      const idsToCompensate: string[] = [];
      for (const missingKeepId of missingKeepIdsAfterStart) {
        const removedForGroup = removedIdsByKeepId.get(missingKeepId);
        if (!removedForGroup) {
          continue;
        }
        for (const rid of removedForGroup) {
          if (actuallyRemovedIds.has(rid)) {
            idsToCompensate.push(rid);
          }
        }
      }

      if (idsToCompensate.length > 0) {
        const liveRoots = await loadRootTrees();
        const { folders: liveFolders } = indexLiveRoots(liveRoots);
        const cache = new FolderChildrenCache();
        const recreatedFoldersByOrigId = new Map<string, string>();

        for (const rid of idsToCompensate) {
          const item = planned.itemById.get(rid);
          if (!item) {
            continue;
          }
          try {
            const targetParentId = await resolveItemParentIdFromLive({
              item,
              roots: liveRoots,
              liveFolders,
              cache,
              locale: 'auto',
              recreatedFoldersByOrigId,
            });
            if (!targetParentId) {
              continue;
            }
            await browser.bookmarks.create({
              parentId: targetParentId,
              title: item.title,
              url: item.url,
            });
            actuallyRemovedIds.delete(rid);
          } catch {
            // Retain uncompensated IDs in actuallyRemovedIds so the snapshot still covers them
          }
        }
      }
    });

    if (actuallyRemovedIds.size === 0) {
      await db.trashSnapshots.delete(snapshot.id).catch(() => undefined);
      if (missingKeepIdsAfterStart.size > 0) {
        throw new MissingKeepBookmarkError(Array.from(missingKeepIdsAfterStart));
      }
      return null;
    }

    const isFullRemoval =
      actuallyRemovedIds.size === planned.idsToRemove.length && missingKeepIdsAfterStart.size === 0;
    const finalized = isFullRemoval
      ? planned
      : buildDedupArtifacts(actuallyRemovedIds, missingKeepIdsAfterStart);
    const finalSnapshot: TrashSnapshot = isFullRemoval
      ? snapshot
      : {
          id: snapshot.id,
          createdAt: snapshot.createdAt,
          reason: snapshot.reason,
          items: finalized.items,
          statsBackup: finalized.statsBackup,
          ...(finalized.statsMerges.length > 0 ? { statsMerges: finalized.statsMerges } : {}),
        };

    if (!isFullRemoval) {
      await db.trashSnapshots.put(finalSnapshot);
    }

    if (finalized.dirtyStatsKeys.size > 0) {
      await db.transaction('rw', db.urlStats, async () => {
        const now = Date.now();
        for (const merge of finalized.statsMerges) {
          const current = await db.urlStats.get(merge.targetCanonicalUrl);
          const deltaStats: UrlStats = {
            canonicalUrl: merge.targetCanonicalUrl,
            visitsByClient: merge.addedVisitsByClient,
            lastVisitedAt: merge.absorbedLastVisitedAt ?? merge.postMergeLastVisitedAt,
            updatedAt: now,
          };
          const updated = combineDistinctUrlStats(current, deltaStats, merge.targetCanonicalUrl, now, merge.mergeId);
          await db.urlStats.put(updated);
        }
      });
    }

    if (missingKeepIdsAfterStart.size > 0) {
      throw new MissingKeepBookmarkError(Array.from(missingKeepIdsAfterStart));
    }

    return finalSnapshot;
  });
}

export interface RedirectReplaceTarget {
  readonly bookmarkId: string;
  readonly targetUrl: string;
}

export interface RedirectReplaceResult {
  readonly updatedCount: number;
  readonly mergedDuplicateCount: number;
  readonly snapshot: TrashSnapshot | null;
}

/**
 * Replaces redirected bookmark URLs with their resolved targets:
 * - merges duplicate bookmarks when the target CanonicalUrl already exists in the same folder,
 * - migrates UrlStats from old CanonicalUrl into target CanonicalUrl with delta tracking for lossless undo,
 * - records a persistent TrashSnapshot ('redirect-replace') before mutating native bookmarks.
 */
export async function replaceRedirectedBookmarksWithSnapshot(
  targets: readonly RedirectReplaceTarget[],
): Promise<RedirectReplaceResult> {
  if (targets.length === 0) {
    return { updatedCount: 0, mergedDuplicateCount: 0, snapshot: null };
  }

  const roots = await loadRootTrees();
  const flat = flattenRootTrees(roots);
  const statsMap = await getAllUrlStatsMap();

  const entryById = new Map(flat.map((e) => [e.bookmark.id, e]));
  const folderCanonicals = new Map<string, Set<CanonicalUrl>>();
  for (const entry of flat) {
    const set = folderCanonicals.get(entry.bookmark.parentId) ?? new Set<CanonicalUrl>();
    set.add(entry.bookmark.canonicalUrl);
    folderCanonicals.set(entry.bookmark.parentId, set);
  }

  const pendingStats: Record<CanonicalUrl, UrlStats> = { ...statsMap };
  const dirtyStatsKeys = new Set<CanonicalUrl>();
  const statsBackup: Record<CanonicalUrl, UrlStats> = {};
  const absorbedCanonicalsByTarget = new Map<CanonicalUrl, Set<CanonicalUrl>>();
  const mergeTrackers = new Map<
    CanonicalUrl,
    {
      preMergeStats: UrlStats | null;
      addedVisitsByClient: Record<string, number>;
      absorbedLastVisitedAt: number;
    }
  >();
  const removedItems: TrashItem[] = [];
  const replacements: TrashReplacement[] = [];
  const updatesToApply: { id: string; url: string; targetCanonical: CanonicalUrl }[] = [];
  const idsToRemove: string[] = [];

  for (const target of targets) {
    const entry = entryById.get(target.bookmarkId);
    const trimmedTarget = target.targetUrl.trim();
    if (!entry || trimmedTarget.length === 0) {
      continue;
    }

    const oldCanonical = entry.bookmark.canonicalUrl;
    const targetCanonical = toCanonicalUrl(trimmedTarget);
    if (!targetCanonical || targetCanonical === oldCanonical) {
      continue;
    }

    const origOldStats = statsMap[oldCanonical];
    if (origOldStats && !statsBackup[oldCanonical]) {
      statsBackup[oldCanonical] = cloneUrlStats(origOldStats);
    }

    const absorbedSet = absorbedCanonicalsByTarget.get(targetCanonical) ?? new Set<CanonicalUrl>();
    absorbedCanonicalsByTarget.set(targetCanonical, absorbedSet);
    if (origOldStats && !absorbedSet.has(oldCanonical)) {
      absorbedSet.add(oldCanonical);
      const tracker = mergeTrackers.get(targetCanonical) ?? {
        preMergeStats: statsMap[targetCanonical] ? cloneUrlStats(statsMap[targetCanonical]) : null,
        addedVisitsByClient: {},
        absorbedLastVisitedAt: 0,
      };
      for (const [clientId, count] of Object.entries(origOldStats.visitsByClient)) {
        if (count > 0) {
          tracker.addedVisitsByClient[clientId] = (tracker.addedVisitsByClient[clientId] ?? 0) + count;
        }
      }
      tracker.absorbedLastVisitedAt = Math.max(tracker.absorbedLastVisitedAt, origOldStats.lastVisitedAt);
      mergeTrackers.set(targetCanonical, tracker);
      pendingStats[targetCanonical] = combineDistinctUrlStats(
        pendingStats[targetCanonical],
        origOldStats,
        targetCanonical,
      );
      dirtyStatsKeys.add(targetCanonical);
    }

    const siblingSet = folderCanonicals.get(entry.bookmark.parentId) ?? new Set<CanonicalUrl>();
    if (siblingSet.has(targetCanonical)) {
      removedItems.push({
        rootSlot: entry.bookmark.rootSlot,
        ...(entry.rootId ? { rootId: entry.rootId } : {}),
        ...(entry.rootSyncing !== undefined ? { syncing: entry.rootSyncing } : {}),
        parentId: entry.bookmark.parentId,
        ...(entry.folderIdPath ? { folderIdPath: entry.folderIdPath.slice(1) } : {}),
        folderPath: entry.folderPath.slice(1),
        title: entry.bookmark.title,
        url: entry.bookmark.url,
        dateAdded: entry.bookmark.dateAdded,
      });
      idsToRemove.push(entry.bookmark.id);
      continue;
    }

    replacements.push({
      bookmarkId: entry.bookmark.id,
      rootSlot: entry.bookmark.rootSlot,
      ...(entry.rootId ? { rootId: entry.rootId } : {}),
      ...(entry.rootSyncing !== undefined ? { syncing: entry.rootSyncing } : {}),
      parentId: entry.bookmark.parentId,
      ...(entry.folderIdPath ? { folderIdPath: entry.folderIdPath.slice(1) } : {}),
      folderPath: entry.folderPath.slice(1),
      title: entry.bookmark.title,
      previousUrl: entry.bookmark.url,
      replacedUrl: trimmedTarget,
    });
    updatesToApply.push({
      id: entry.bookmark.id,
      url: trimmedTarget,
      targetCanonical,
    });
    siblingSet.add(targetCanonical);
    folderCanonicals.set(entry.bookmark.parentId, siblingSet);
  }

  if (updatesToApply.length === 0 && idsToRemove.length === 0) {
    return { updatedCount: 0, mergedDuplicateCount: 0, snapshot: null };
  }

  const statsMerges: TrashStatsMerge[] = [];
  for (const [targetCanonicalUrl, tracker] of mergeTrackers.entries()) {
    const mergedRecord = pendingStats[targetCanonicalUrl];
    statsMerges.push({
      mergeId: crypto.randomUUID(),
      targetCanonicalUrl,
      addedVisitsByClient: tracker.addedVisitsByClient,
      preMergeStats: tracker.preMergeStats,
      postMergeLastVisitedAt: mergedRecord?.lastVisitedAt ?? 0,
      absorbedLastVisitedAt: tracker.absorbedLastVisitedAt,
    });
  }

  const snapshot: TrashSnapshot = {
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    reason: 'redirect-replace',
    items: removedItems,
    replacements,
    statsBackup,
    ...(statsMerges.length > 0 ? { statsMerges } : {}),
  };
  await saveTrashSnapshot(snapshot);

  if (dirtyStatsKeys.size > 0) {
    await db.transaction('rw', db.urlStats, async () => {
      const now = Date.now();
      for (const merge of statsMerges) {
        const current = await db.urlStats.get(merge.targetCanonicalUrl);
        const deltaStats: UrlStats = {
          canonicalUrl: merge.targetCanonicalUrl,
          visitsByClient: merge.addedVisitsByClient,
          lastVisitedAt: merge.absorbedLastVisitedAt ?? merge.postMergeLastVisitedAt,
          updatedAt: now,
        };
        const updated = combineDistinctUrlStats(current, deltaStats, merge.targetCanonicalUrl, now, merge.mergeId);
        await db.urlStats.put(updated);
      }
    });
  }

  await runInBookmarkBatch(async () => {
    for (const update of updatesToApply) {
      try {
        await browser.bookmarks.update(update.id, { url: update.url });
      } catch {
        // Ignore concurrently deleted bookmark IDs
      }
    }

    for (const id of idsToRemove) {
      try {
        await browser.bookmarks.remove(id);
      } catch {
        // Ignore concurrently deleted bookmark IDs
      }
    }
  });

  const now = Date.now();
  const healthUpdates = updatesToApply.map((u) => ({
    canonicalUrl: u.targetCanonical,
    url: u.url,
    status: 'alive' as const,
    httpStatus: 200,
    finalUrl: u.url,
    checkedAt: now,
    reason: null,
  }));
  if (healthUpdates.length > 0) {
    await db.linkHealth.bulkPut(healthUpdates);
  }

  return {
    updatedCount: updatesToApply.length,
    mergedDuplicateCount: idsToRemove.length,
    snapshot,
  };
}

// --- SmartMerge, Overwrite & Snapshot Restore Writers (BUG-01, BUG-02, PERF-01, PERF-02) ---

async function mergeNodesIntoFolder(
  parentId: string,
  nodes: readonly ExportTreeNode[],
  cache: FolderChildrenCache,
): Promise<{ added: number; skipped: number }> {
  let added = 0;
  let skipped = 0;

  const index = await cache.load(parentId);

  for (const node of nodes) {
    if (node.kind === 'folder') {
      const folderId = await cache.ensureChildFolder(parentId, node.title);
      const sub = await mergeNodesIntoFolder(folderId, node.children, cache);
      added += sub.added;
      skipped += sub.skipped;
      continue;
    }

    const canonical = toCanonicalUrl(node.url);
    if (index.bookmarkCanonicals.has(canonical)) {
      skipped += 1;
      continue;
    }

    await browser.bookmarks.create({
      parentId,
      title: node.title,
      url: node.url,
    });
    index.bookmarkCanonicals.add(canonical);
    added += 1;
  }

  return { added, skipped };
}

/**
 * Exact 1:1 structure-preserving write path for Overwrite imports (BUG-02):
 * preserves empty folders, order, and duplicate same-URL bookmarks with different titles.
 */
async function writeNodesExactFresh(
  parentId: string,
  nodes: readonly ExportTreeNode[],
): Promise<number> {
  let added = 0;
  for (const node of nodes) {
    if (node.kind === 'folder') {
      const createdFolder = await browser.bookmarks.create({
        parentId,
        title: node.title,
      });
      added += await writeNodesExactFresh(createdFolder.id, node.children);
      continue;
    }
    await browser.bookmarks.create({
      parentId,
      title: node.title,
      url: node.url,
    });
    added += 1;
  }
  return added;
}

const restoredReceiptCache = new Map<string, Record<string, string>>();

interface TrashItemLocation {
  readonly rootSlot: RootSlot;
  readonly rootId?: string;
  readonly syncing?: boolean;
  readonly parentId?: string;
  readonly folderIdPath?: readonly string[];
  readonly folderPath: readonly string[];
}

function matchesBookmarkIdentity(live: Bookmark, expectedTitle: string, expectedUrl: string): boolean {
  const expectedCanonical = toCanonicalUrl(expectedUrl);
  const urlMatches = live.url === expectedUrl || live.canonicalUrl === expectedCanonical;
  if (!urlMatches) {
    return false;
  }
  if (!expectedTitle) {
    return live.title === '' || live.title === live.url || live.title === expectedUrl;
  }
  return live.title === expectedTitle;
}

async function resolveItemParentIdFromLive(params: {
  readonly item: TrashItemLocation;
  readonly roots: RootTreeMap;
  readonly liveFolders: Map<string, Folder>;
  readonly cache: FolderChildrenCache;
  readonly locale: LocaleMode;
  readonly recreatedFoldersByOrigId: Map<string, string>;
  readonly receipt?: Record<string, string>;
  readonly createTrackedFolder?: (
    receiptKey: string | null,
    parentId: string,
    title: string,
    rootSlot: RootSlot,
  ) => Promise<string>;
}): Promise<string | null> {
  const { item, roots, liveFolders, cache, locale, recreatedFoldersByOrigId, receipt, createTrackedFolder } = params;

  if (item.parentId && liveFolders.has(item.parentId)) {
    return item.parentId;
  }

  if (item.folderIdPath && item.folderIdPath.length === item.folderPath.length && item.folderIdPath.length > 0) {
    let startIdx = 0;
    let currentParentId: string | null = null;

    for (let i = item.folderIdPath.length - 1; i >= 0; i -= 1) {
      const origId = item.folderIdPath[i];
      const title = item.folderPath[i] ?? '';
      if (!origId) {
        continue;
      }
      if (liveFolders.has(origId)) {
        currentParentId = origId;
        startIdx = i + 1;
        break;
      }
      const sessionMapped = recreatedFoldersByOrigId.get(origId);
      if (sessionMapped) {
        currentParentId = sessionMapped;
        startIdx = i + 1;
        break;
      }
      const receiptId = receipt?.[`folder:${origId}`];
      const liveReceipt = receiptId ? liveFolders.get(receiptId) : undefined;
      if (liveReceipt && liveReceipt.title === title) {
        recreatedFoldersByOrigId.set(origId, liveReceipt.id);
        currentParentId = liveReceipt.id;
        startIdx = i + 1;
        break;
      }
    }

    if (!currentParentId) {
      currentParentId = await resolveSlotContainerId(
        roots,
        item.rootSlot,
        locale,
        cache,
        item.rootId,
        item.syncing,
      );
    }
    if (!currentParentId) {
      return null;
    }

    let cursorParentId: string = currentParentId;
    for (let i = startIdx; i < item.folderPath.length; i += 1) {
      const origId = item.folderIdPath[i];
      const title = item.folderPath[i] ?? '';
      const receiptKey = origId ? `folder:${origId}` : null;
      const folderId = createTrackedFolder
        ? await createTrackedFolder(receiptKey, cursorParentId, title, item.rootSlot)
        : (await browser.bookmarks.create({ parentId: cursorParentId, title })).id;
      if (!createTrackedFolder) {
        liveFolders.set(folderId, {
          kind: 'folder',
          id: folderId,
          parentId: cursorParentId,
          rootSlot: item.rootSlot,
          title,
          dateAdded: Date.now(),
          index: 0,
          children: [],
        });
      }
      if (origId) {
        recreatedFoldersByOrigId.set(origId, folderId);
      }
      cursorParentId = folderId;
    }
    return cursorParentId;
  }

  const rootContainerId = await resolveSlotContainerId(
    roots,
    item.rootSlot,
    locale,
    cache,
    item.rootId,
    item.syncing,
  );
  if (!rootContainerId) {
    return null;
  }
  let currentParentId = rootContainerId;
  for (const folderName of item.folderPath) {
    currentParentId = await cache.ensureChildFolder(currentParentId, folderName);
  }
  return currentParentId;
}

function indexLiveRoots(roots: RootTreeMap): {
  readonly folders: Map<string, Folder>;
  readonly bookmarks: Map<string, Bookmark>;
} {
  const folders = new Map<string, Folder>();
  const bookmarks = new Map<string, Bookmark>();

  const walk = (node: BookmarkTreeNode): void => {
    if (node.kind === 'folder') {
      folders.set(node.id, node);
      for (const child of node.children) {
        walk(child);
      }
      return;
    }
    bookmarks.set(node.id, node);
  };

  for (const slot of ROOT_SLOTS) {
    for (const root of roots[slot]) {
      walk(root);
    }
  }
  return { folders, bookmarks };
}

async function mergeIncomingStats(payload: ExportPayloadV1): Promise<number> {
  const entries = Object.entries(payload.urlStats);
  if (entries.length === 0) {
    return 0;
  }
  await db.transaction('rw', db.urlStats, async () => {
    for (const [canonicalUrl, incoming] of entries) {
      const local = await db.urlStats.get(canonicalUrl);
      const merged = mergeUrlStats(local, {
        canonicalUrl,
        visitsByClient: incoming.visitsByClient,
        lastVisitedAt: incoming.lastVisitedAt,
        ...(typeof incoming.ownLastVisitedAt === 'number'
          ? { ownLastVisitedAt: incoming.ownLastVisitedAt }
          : {}),
        updatedAt: incoming.updatedAt,
      });
      await db.urlStats.put(merged);
    }
  });
  return entries.length;
}

export interface ImportSummary {
  readonly addedBookmarks: number;
  readonly skippedDuplicates: number;
  readonly mergedStatsCount: number;
  readonly snapshotId: string | null;
}

export interface OverwriteImportOptions {
  readonly allowEmptyClear?: boolean;
}

/**
 * Lossless union import (ADR-0003): preserves local bookmarks and titles, adds missing entries, merges G-Counter stats.
 */
export async function applySmartMergeImport(
  payload: ExportPayloadV1,
  locale: LocaleMode,
  applyOptionalSettings: boolean,
): Promise<ImportSummary> {
  assertValidExportPayloadUrls(payload);
  const roots = await loadRootTrees();
  const cache = new FolderChildrenCache();
  let addedBookmarks = 0;
  let skippedDuplicates = 0;

  await runInBookmarkBatch(async () => {
    for (const slot of ROOT_SLOTS) {
      const incomingNodes = payload.roots[slot];
      if (incomingNodes.length === 0) {
        continue;
      }
      const containerId = await resolveSlotContainerId(roots, slot, locale, cache);
      if (!containerId) {
        continue;
      }
      const result = await mergeNodesIntoFolder(containerId, incomingNodes, cache);
      addedBookmarks += result.added;
      skippedDuplicates += result.skipped;
    }
  });

  const mergedStatsCount = await mergeIncomingStats(payload);

  if (applyOptionalSettings) {
    if (payload.preferences) {
      await updatePreferences(payload.preferences);
    }
    if (payload.siteBlocklist) {
      const existing = await getSiteBlocklist();
      await setSiteBlocklist([...existing, ...payload.siteBlocklist]);
    }
  }

  return {
    addedBookmarks,
    skippedDuplicates,
    mergedStatsCount,
    snapshotId: null,
  };
}

/**
 * Destructive overwrite import with mandatory pre-overwrite tree TrashSnapshot protection,
 * empty-backup clear guard (BUG-01), structure-preserving exact writes (BUG-02),
 * and multi-root slot cleanup (BUG-05).
 */
export async function applyOverwriteImport(
  payload: ExportPayloadV1,
  locale: LocaleMode,
  applyOptionalSettings: boolean,
  options: OverwriteImportOptions = {},
): Promise<ImportSummary> {
  assertValidExportPayloadUrls(payload);

  const counts = countExportNodes(payload);
  if (counts.bookmarks === 0 && !options.allowEmptyClear) {
    throw new Error('Empty backup overwrite requires explicit empty-library clear confirmation.');
  }

  const roots = await loadRootTrees();
  const flat = flattenRootTrees(roots);
  const statsMap = await getAllUrlStatsMap();

  const treeBackup: TrashRootBackup[] = [];
  for (const slot of ROOT_SLOTS) {
    for (const rootFolder of roots[slot]) {
      if (rootFolder.children.length === 0) {
        continue;
      }
      treeBackup.push({
        rootSlot: slot,
        rootId: rootFolder.id,
        ...(rootFolder.syncing !== undefined ? { syncing: rootFolder.syncing } : {}),
        nodes: toExportNodes(rootFolder.children),
      });
    }
  }

  const snapshot: TrashSnapshot = {
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    reason: 'overwrite',
    items: flat.map((entry) => ({
      rootSlot: entry.bookmark.rootSlot,
      ...(entry.rootId ? { rootId: entry.rootId } : {}),
      ...(entry.rootSyncing !== undefined ? { syncing: entry.rootSyncing } : {}),
      parentId: entry.bookmark.parentId,
      ...(entry.folderIdPath ? { folderIdPath: entry.folderIdPath.slice(1) } : {}),
      folderPath: entry.folderPath.slice(1),
      title: entry.bookmark.title,
      url: entry.bookmark.url,
      dateAdded: entry.bookmark.dateAdded,
    })),
    treeBackup,
    statsBackup: statsMap,
  };
  await saveTrashSnapshot(snapshot);

  let addedBookmarks = 0;

  await runInBookmarkBatch(async () => {
    for (const slot of ROOT_SLOTS) {
      for (const rootFolder of roots[slot]) {
        for (const child of rootFolder.children) {
          try {
            if (child.kind === 'folder') {
              await browser.bookmarks.removeTree(child.id);
              continue;
            }
            await browser.bookmarks.remove(child.id);
          } catch {
            // Ignore protected or already removed nodes
          }
        }
      }
    }

    const freshRoots = await loadRootTrees();
    const cache = new FolderChildrenCache();

    for (const slot of ROOT_SLOTS) {
      const incomingNodes = payload.roots[slot];
      if (incomingNodes.length === 0) {
        continue;
      }
      const containerId = await resolveSlotContainerId(freshRoots, slot, locale, cache);
      if (!containerId) {
        continue;
      }
      addedBookmarks += await writeNodesExactFresh(containerId, incomingNodes);
    }
  });

  const mergedStatsCount = await mergeIncomingStats(payload);

  if (applyOptionalSettings) {
    if (payload.preferences) {
      await updatePreferences(payload.preferences);
    }
    if (payload.siteBlocklist) {
      await setSiteBlocklist(payload.siteBlocklist);
    }
  }

  return {
    addedBookmarks,
    skippedDuplicates: 0,
    mergedStatsCount,
    snapshotId: snapshot.id,
  };
}

function makeRestoreReceiptId(snapshotId: string, itemKey: string): string {
  return `${snapshotId}\u0000${itemKey}`;
}

async function restoreTrashSnapshotInternal(snapshot: TrashSnapshot, locale: LocaleMode): Promise<number> {
  const [roots, persistedBefore, persistedReceiptRows, persistedPending] = await Promise.all([
    loadRootTrees(),
    db.trashSnapshots.get(snapshot.id),
    db.trashRestoreReceipts.where('snapshotId').equals(snapshot.id).toArray(),
    db.trashRestorePendingOps.get(snapshot.id),
  ]);
  const { folders: liveFolders, bookmarks: liveBookmarks } = indexLiveRoots(roots);
  const knownBookmarksByParentAndCanonical = new Map<string, Map<CanonicalUrl, Bookmark[]>>();
  const knownFoldersByParentAndTitle = new Map<string, Map<string, Folder[]>>();

  const indexKnownBookmark = (parentId: string, bookmark: Bookmark): void => {
    const byCanonical = knownBookmarksByParentAndCanonical.get(parentId) ?? new Map<CanonicalUrl, Bookmark[]>();
    const list = byCanonical.get(bookmark.canonicalUrl) ?? [];
    list.push(bookmark);
    byCanonical.set(bookmark.canonicalUrl, list);
    knownBookmarksByParentAndCanonical.set(parentId, byCanonical);
  };

  const indexKnownFolder = (parentId: string, folder: Folder): void => {
    const byTitle = knownFoldersByParentAndTitle.get(parentId) ?? new Map<string, Folder[]>();
    const list = byTitle.get(folder.title) ?? [];
    list.push(folder);
    byTitle.set(folder.title, list);
    knownFoldersByParentAndTitle.set(parentId, byTitle);
  };

  for (const [folderId, folder] of liveFolders.entries()) {
    for (const child of folder.children) {
      if (child.kind === 'folder') {
        indexKnownFolder(folderId, child);
        continue;
      }
      indexKnownBookmark(folderId, child);
    }
  }
  const cache = new FolderChildrenCache();

  // Persisted per-item receipts in IndexedDB (db.trashRestoreReceipts) are the cross-tab source
  // of truth; legacy snapshot.restoredNodeIds and in-memory cache are merged as lower-priority bases.
  const receipt: Record<string, string> = {
    ...(snapshot.restoredNodeIds ?? {}),
    ...(persistedBefore?.restoredNodeIds ?? {}),
    ...(restoredReceiptCache.get(snapshot.id) ?? {}),
  };
  for (const row of persistedReceiptRows) {
    receipt[row.itemKey] = row.nodeId;
  }

  const writePendingOp = async (pendingOp: TrashPendingRestoreOp): Promise<void> => {
    await db.trashRestorePendingOps.put({
      snapshotId: snapshot.id,
      op: pendingOp,
    });
  };

  const clearPendingOp = async (clearLegacySnapshotPending: boolean = false): Promise<void> => {
    await db.trashRestorePendingOps.delete(snapshot.id);
    if (!clearLegacySnapshotPending) {
      return;
    }
    await db.transaction('rw', db.trashSnapshots, async () => {
      const persisted = await db.trashSnapshots.get(snapshot.id);
      if (!persisted || !('pendingRestoreOp' in persisted)) {
        return;
      }
      const next: TrashSnapshot = { ...persisted };
      delete (next as { pendingRestoreOp?: TrashPendingRestoreOp }).pendingRestoreOp;
      await db.trashSnapshots.put(next);
    });
  };

  const commitReceiptAndClearPending = async (
    key: string,
    nodeId: string,
    clearLegacySnapshotPending: boolean = false,
  ): Promise<void> => {
    receipt[key] = nodeId;
    restoredReceiptCache.set(snapshot.id, { ...receipt });
    await db.transaction('rw', [db.trashRestoreReceipts, db.trashRestorePendingOps], async () => {
      await db.trashRestoreReceipts.put({
        id: makeRestoreReceiptId(snapshot.id, key),
        snapshotId: snapshot.id,
        itemKey: key,
        nodeId,
      });
      await db.trashRestorePendingOps.delete(snapshot.id);
    });
    if (clearLegacySnapshotPending) {
      await clearPendingOp(true);
    }
  };

  const isReceiptEntryLiveForPending = (pending: TrashPendingRestoreOp): boolean => {
    const existingId = receipt[pending.key];
    if (!existingId || pending.existingMatchingIds.includes(existingId)) {
      return false;
    }
    if (pending.kind === 'folder') {
      const live = liveFolders.get(existingId);
      return Boolean(live && live.parentId === pending.parentId && live.title === pending.title);
    }
    const live = liveBookmarks.get(existingId);
    return Boolean(
      live &&
        live.parentId === pending.parentId &&
        matchesBookmarkIdentity(live, pending.title, pending.url ?? ''),
    );
  };

  // Reconcile any write-ahead pending create left behind if a previous tab closed mid-write (BUG-02).
  const hasLegacyPending = Boolean(persistedBefore?.pendingRestoreOp);
  const previousPending = persistedPending?.op ?? persistedBefore?.pendingRestoreOp;
  if (previousPending) {
    let reconciledId: string | null = null;
    if (!isReceiptEntryLiveForPending(previousPending)) {
      const excludedIds = new Set<string>(previousPending.existingMatchingIds);
      for (const [k, id] of Object.entries(receipt)) {
        if (k !== previousPending.key) {
          excludedIds.add(id);
        }
      }
      if (previousPending.kind === 'folder') {
        const candidates =
          knownFoldersByParentAndTitle.get(previousPending.parentId)?.get(previousPending.title) ?? [];
        const matched = candidates.find((child) => !excludedIds.has(child.id));
        if (matched) {
          reconciledId = matched.id;
        }
      }
      if (previousPending.kind === 'bookmark') {
        const expectedUrl = previousPending.url ?? '';
        const expectedCanonical = toCanonicalUrl(expectedUrl);
        const candidates =
          knownBookmarksByParentAndCanonical.get(previousPending.parentId)?.get(expectedCanonical) ?? [];
        const matched = candidates.find(
          (child) => !excludedIds.has(child.id) && matchesBookmarkIdentity(child, previousPending.title, expectedUrl),
        );
        if (matched) {
          reconciledId = matched.id;
        }
      }
    }
    if (reconciledId) {
      await commitReceiptAndClearPending(previousPending.key, reconciledId, hasLegacyPending);
    }
    if (!reconciledId) {
      await clearPendingOp(hasLegacyPending);
    }
  }

  const collectExistingMatchingIds = (
    parentId: string,
    kind: 'bookmark' | 'folder',
    title: string,
    url?: string,
  ): string[] => {
    if (kind === 'folder') {
      const folders = knownFoldersByParentAndTitle.get(parentId)?.get(title) ?? [];
      return folders.map((folder) => folder.id);
    }
    const expectedUrl = url ?? '';
    const expectedCanonical = toCanonicalUrl(expectedUrl);
    const bookmarks = knownBookmarksByParentAndCanonical.get(parentId)?.get(expectedCanonical) ?? [];
    const ids: string[] = [];
    for (const child of bookmarks) {
      if (matchesBookmarkIdentity(child, title, expectedUrl)) {
        ids.push(child.id);
      }
    }
    return ids;
  };

  const trackLiveCreatedFolder = (
    folderId: string,
    parentId: string,
    title: string,
    rootSlot: RootSlot,
  ): void => {
    const folder: Folder = {
      kind: 'folder',
      id: folderId,
      parentId,
      rootSlot,
      title,
      dateAdded: Date.now(),
      index: 0,
      children: [],
    };
    liveFolders.set(folderId, folder);
    indexKnownFolder(parentId, folder);
  };

  const trackLiveCreatedBookmark = (
    bookmarkId: string,
    parentId: string,
    title: string,
    url: string,
    rootSlot: RootSlot,
  ): void => {
    const bookmark: Bookmark = {
      kind: 'bookmark',
      id: bookmarkId,
      parentId,
      rootSlot,
      title: title || url,
      url,
      canonicalUrl: toCanonicalUrl(url),
      dateAdded: Date.now(),
      index: 0,
    };
    liveBookmarks.set(bookmarkId, bookmark);
    indexKnownBookmark(parentId, bookmark);
  };

  const recordReceiptImmediate = async (key: string, nodeId: string): Promise<void> => {
    await commitReceiptAndClearPending(key, nodeId);
  };

  const createTrackedFolder = async (
    key: string | null,
    parentId: string,
    title: string,
    rootSlot: RootSlot,
  ): Promise<string> => {
    if (key) {
      await writePendingOp({
        key,
        kind: 'folder',
        parentId,
        title,
        existingMatchingIds: collectExistingMatchingIds(parentId, 'folder', title),
      });
    }
    let createdFolder: Browser.bookmarks.BookmarkTreeNode;
    try {
      createdFolder = await browser.bookmarks.create({ parentId, title });
    } catch (err) {
      if (key) {
        await clearPendingOp();
      }
      throw err;
    }
    trackLiveCreatedFolder(createdFolder.id, parentId, title, rootSlot);
    if (key) {
      await recordReceiptImmediate(key, createdFolder.id);
    }
    return createdFolder.id;
  };

  const createTrackedBookmark = async (
    key: string,
    parentId: string,
    title: string,
    url: string,
    rootSlot: RootSlot,
  ): Promise<string> => {
    await writePendingOp({
      key,
      kind: 'bookmark',
      parentId,
      title,
      url,
      existingMatchingIds: collectExistingMatchingIds(parentId, 'bookmark', title, url),
    });
    let created: Browser.bookmarks.BookmarkTreeNode;
    try {
      created = await browser.bookmarks.create({ parentId, title, url });
    } catch (err) {
      await clearPendingOp();
      throw err;
    }
    trackLiveCreatedBookmark(created.id, parentId, title, url, rootSlot);
    await recordReceiptImmediate(key, created.id);
    return created.id;
  };

  const getLiveRestoredFolderId = (key: string, expectedParentId: string, expectedTitle: string): string | null => {
    const existingId = receipt[key];
    if (!existingId) {
      return null;
    }
    const live = liveFolders.get(existingId);
    if (!live || live.parentId !== expectedParentId || live.title !== expectedTitle) {
      return null;
    }
    return existingId;
  };

  const hasLiveRestoredBookmark = (
    key: string,
    expectedParentId: string,
    expectedTitle: string,
    expectedUrl: string,
  ): boolean => {
    const existingId = receipt[key];
    if (!existingId) {
      return false;
    }
    const live = liveBookmarks.get(existingId);
    if (!live || live.parentId !== expectedParentId) {
      return false;
    }
    return matchesBookmarkIdentity(live, expectedTitle, expectedUrl);
  };

  const restoreTreeNodes = async (
    parentId: string,
    nodes: readonly ExportTreeNode[],
    keyPrefix: string,
    rootSlot: RootSlot,
  ): Promise<number> => {
    let count = 0;
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      if (!node) {
        continue;
      }
      const nodeKey = `${keyPrefix}/${i}`;
      if (node.kind === 'folder') {
        const existingFolderId = getLiveRestoredFolderId(nodeKey, parentId, node.title);
        const folderId =
          existingFolderId ?? (await createTrackedFolder(nodeKey, parentId, node.title, rootSlot));
        const childRestored = await restoreTreeNodes(folderId, node.children, nodeKey, rootSlot);
        count += childRestored + (existingFolderId === null && node.children.length === 0 ? 1 : 0);
        continue;
      }

      if (hasLiveRestoredBookmark(nodeKey, parentId, node.title, node.url)) {
        continue;
      }
      await createTrackedBookmark(nodeKey, parentId, node.title, node.url, rootSlot);
      count += 1;
    }
    return count;
  };

  const recreatedFoldersByOrigId = new Map<string, string>();
  const resolveItemParentId = (item: TrashItemLocation): Promise<string | null> =>
    resolveItemParentIdFromLive({
      item,
      roots,
      liveFolders,
      cache,
      locale,
      recreatedFoldersByOrigId,
      receipt,
      createTrackedFolder,
    });

  let restored = 0;

  await runInBookmarkBatch(async () => {
    if (snapshot.treeBackup && snapshot.treeBackup.length > 0) {
      for (let rootIdx = 0; rootIdx < snapshot.treeBackup.length; rootIdx += 1) {
        const rootBackup = snapshot.treeBackup[rootIdx];
        if (!rootBackup) {
          continue;
        }
        const containerId =
          rootBackup.parentId || (rootBackup.folderPath && rootBackup.folderPath.length > 0)
            ? await resolveItemParentId({
                rootSlot: rootBackup.rootSlot,
                ...(rootBackup.rootId ? { rootId: rootBackup.rootId } : {}),
                ...(rootBackup.syncing !== undefined ? { syncing: rootBackup.syncing } : {}),
                ...(rootBackup.parentId ? { parentId: rootBackup.parentId } : {}),
                ...(rootBackup.folderIdPath ? { folderIdPath: rootBackup.folderIdPath } : {}),
                folderPath: rootBackup.folderPath ?? [],
              })
            : await resolveSlotContainerId(
                roots,
                rootBackup.rootSlot,
                locale,
                cache,
                rootBackup.rootId,
                rootBackup.syncing,
              );
        if (!containerId) {
          continue;
        }
        restored += await restoreTreeNodes(containerId, rootBackup.nodes, `tree:${rootIdx}`, rootBackup.rootSlot);
      }
    }

    if (!snapshot.treeBackup || snapshot.treeBackup.length === 0) {
      for (let i = 0; i < snapshot.items.length; i += 1) {
        const item = snapshot.items[i];
        if (!item) {
          continue;
        }
        const targetParentId = await resolveItemParentId(item);
        if (!targetParentId) {
          continue;
        }
        const itemKey = `item:${i}`;
        if (hasLiveRestoredBookmark(itemKey, targetParentId, item.title, item.url)) {
          continue;
        }
        await createTrackedBookmark(itemKey, targetParentId, item.title, item.url, item.rootSlot);
        restored += 1;
      }
    }

    const replacements = snapshot.replacements ?? [];
    for (let i = 0; i < replacements.length; i += 1) {
      const rep = replacements[i];
      if (!rep) {
        continue;
      }
      const repKey = `rep:${i}`;
      const previousCanonical = toCanonicalUrl(rep.previousUrl);
      const recordedId = receipt[repKey];
      if (recordedId) {
        const liveRecorded = liveBookmarks.get(recordedId);
        if (liveRecorded && (liveRecorded.url === rep.previousUrl || liveRecorded.canonicalUrl === previousCanonical)) {
          continue;
        }
      }

      const liveOriginal = liveBookmarks.get(rep.bookmarkId);
      if (liveOriginal) {
        if (liveOriginal.url === rep.previousUrl || liveOriginal.canonicalUrl === previousCanonical) {
          await recordReceiptImmediate(repKey, liveOriginal.id);
          continue;
        }
        try {
          await browser.bookmarks.update(rep.bookmarkId, { url: rep.previousUrl });
          await recordReceiptImmediate(repKey, rep.bookmarkId);
          restored += 1;
          continue;
        } catch {
          // Fall through to path lookup or recreate
        }
      }

      const targetParentId = await resolveItemParentId(rep);
      if (!targetParentId) {
        continue;
      }
      const replacedCanonical = toCanonicalUrl(rep.replacedUrl);
      const liveParent = liveFolders.get(targetParentId);
      const matched = liveParent?.children.find(
        (child): child is Bookmark => child.kind === 'bookmark' && child.canonicalUrl === replacedCanonical,
      );
      if (matched) {
        await browser.bookmarks.update(matched.id, { url: rep.previousUrl });
        await recordReceiptImmediate(repKey, matched.id);
        restored += 1;
        continue;
      }
      await createTrackedBookmark(repKey, targetParentId, rep.title, rep.previousUrl, rep.rootSlot);
      restored += 1;
    }
  });

  restoredReceiptCache.set(snapshot.id, { ...receipt });

  const hasStatsMerges = Boolean(
    (persistedBefore?.statsMerges && persistedBefore.statsMerges.length > 0) ||
      (snapshot.statsMerges && snapshot.statsMerges.length > 0),
  );
  const statsBackupEntries = Object.entries(snapshot.statsBackup);

  if (hasStatsMerges || statsBackupEntries.length > 0) {
    await db.transaction('rw', [db.urlStats, db.trashSnapshots], async () => {
      const persisted = await db.trashSnapshots.get(snapshot.id);
      const alreadyRolledBack = persisted?.statsRollbackApplied ?? snapshot.statsRollbackApplied ?? false;
      const rolledBackTargets = new Set<CanonicalUrl>();
      let appliedStatsRollback = false;

      const activeStatsMerges = persisted?.statsMerges ?? snapshot.statsMerges;
      if (activeStatsMerges && activeStatsMerges.length > 0 && !alreadyRolledBack) {
        for (const merge of activeStatsMerges) {
          rolledBackTargets.add(merge.targetCanonicalUrl);
          const current = await db.urlStats.get(merge.targetCanonicalUrl);
          const rolledBack = rollbackMergedUrlStats(current, merge);
          if (rolledBack === null) {
            await db.urlStats.delete(merge.targetCanonicalUrl);
            continue;
          }
          await db.urlStats.put(rolledBack);
        }
        appliedStatsRollback = true;
      }

      if (persisted && appliedStatsRollback) {
        await db.trashSnapshots.put({
          ...persisted,
          statsRollbackApplied: true,
        });
      }

      for (const [key, backup] of statsBackupEntries) {
        if (rolledBackTargets.has(key)) {
          continue;
        }
        const current = await db.urlStats.get(key);
        await db.urlStats.put(mergeUrlStats(current, backup));
      }
    });
  }

  return restored;
}

export async function restoreTrashSnapshot(snapshot: TrashSnapshot, locale: LocaleMode): Promise<number> {
  return withCrossTabLock(`bsb:restore-snapshot:${snapshot.id}`, () =>
    restoreTrashSnapshotInternal(snapshot, locale),
  );
}

// --- Explicit Drag-and-Drop Native Mutations (ADR-0011) ---

export async function isDescendantBookmarkNode(
  nodeId: string,
  potentialAncestorId: string,
): Promise<boolean> {
  if (nodeId === potentialAncestorId) {
    return true;
  }
  let currentId: string | undefined = nodeId;
  const visited = new Set<string>();
  while (currentId && !visited.has(currentId)) {
    visited.add(currentId);
    let nodes: NativeNode[];
    try {
      nodes = (await browser.bookmarks.get(currentId)) as NativeNode[];
    } catch {
      return false;
    }
    const parentId = nodes[0]?.parentId;
    if (!parentId) {
      return false;
    }
    if (parentId === potentialAncestorId) {
      return true;
    }
    currentId = parentId;
  }
  return false;
}

export async function moveBookmarkNodeRelative(
  draggedId: string,
  targetId: string,
  position: 'before' | 'after',
): Promise<boolean> {
  if (draggedId === targetId) {
    return false;
  }
  const [draggedList, targetList] = (await Promise.all([
    browser.bookmarks.get(draggedId),
    browser.bookmarks.get(targetId),
  ])) as [NativeNode[], NativeNode[]];
  const dragged = draggedList[0];
  const target = targetList[0];
  if (!dragged || !target || !target.parentId) {
    return false;
  }
  if (!dragged.url && (await isDescendantBookmarkNode(target.parentId, draggedId))) {
    return false;
  }

  const siblings = (await browser.bookmarks.getChildren(target.parentId)) as NativeNode[];
  const targetPos = siblings.findIndex((item) => item.id === targetId);
  if (targetPos < 0) {
    return false;
  }

  const rawSlot = position === 'before' ? targetPos : targetPos + 1;
  const sameParent = dragged.parentId === target.parentId;
  let moveIndex = rawSlot;

  if (sameParent) {
    const oldPos = siblings.findIndex((item) => item.id === draggedId);
    if (oldPos < 0 || oldPos === rawSlot || oldPos + 1 === rawSlot) {
      return false;
    }
    if (isFirefoxRuntime() && oldPos < rawSlot) {
      moveIndex = rawSlot - 1;
    }
  }

  await browser.bookmarks.move(draggedId, {
    parentId: target.parentId,
    index: Math.max(0, moveIndex),
  });
  return true;
}

export async function moveBookmarkNodeIntoFolder(
  draggedId: string,
  targetFolderId: string,
): Promise<boolean> {
  if (draggedId === targetFolderId) {
    return false;
  }
  const [draggedList, folderList] = (await Promise.all([
    browser.bookmarks.get(draggedId),
    browser.bookmarks.get(targetFolderId),
  ])) as [NativeNode[], NativeNode[]];
  const dragged = draggedList[0];
  const folder = folderList[0];
  if (!dragged || !folder || typeof folder.url === 'string') {
    return false;
  }
  if (dragged.parentId === targetFolderId) {
    return false;
  }
  if (!dragged.url && (await isDescendantBookmarkNode(targetFolderId, draggedId))) {
    return false;
  }

  await browser.bookmarks.move(draggedId, { parentId: targetFolderId });
  return true;
}

export async function mergeBookmarksIntoNewFolder(
  draggedId: string,
  targetId: string,
  defaultTitle: string,
): Promise<{ readonly folderId: string; readonly parentId: string; readonly title: string } | null> {
  if (draggedId === targetId) {
    return null;
  }
  const [draggedList, targetList] = (await Promise.all([
    browser.bookmarks.get(draggedId),
    browser.bookmarks.get(targetId),
  ])) as [NativeNode[], NativeNode[]];
  const dragged = draggedList[0];
  const target = targetList[0];
  if (
    !dragged ||
    !target ||
    !target.parentId ||
    typeof dragged.url !== 'string' ||
    typeof target.url !== 'string'
  ) {
    return null;
  }

  const targetParentId = target.parentId;
  const folderTitle = defaultTitle.trim() || 'New Folder';

  return runInBookmarkBatch(async () => {
    const siblings = (await browser.bookmarks.getChildren(targetParentId)) as NativeNode[];
    const targetPos = siblings.findIndex((item) => item.id === targetId);
    const created = (await browser.bookmarks.create({
      parentId: targetParentId,
      ...(targetPos >= 0 ? { index: targetPos } : {}),
      title: folderTitle,
    })) as NativeNode;
    await browser.bookmarks.move(targetId, { parentId: created.id, index: 0 });
    await browser.bookmarks.move(draggedId, { parentId: created.id, index: 1 });
    return {
      folderId: created.id,
      parentId: targetParentId,
      title: created.title || folderTitle,
    };
  });
}

export async function renameBookmarkFolder(folderId: string, nextTitle: string): Promise<boolean> {
  const trimmed = nextTitle.trim();
  if (trimmed.length === 0) {
    return false;
  }
  await browser.bookmarks.update(folderId, { title: trimmed });
  return true;
}
