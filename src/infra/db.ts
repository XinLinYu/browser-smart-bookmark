import Dexie, { type Table } from 'dexie';
import type {
  BookmarkIndexMeta,
  BookmarkUrlIndexEntry,
  CachedFavicon,
  CanonicalUrl,
  JobCheckpoint,
  LinkHealthRecord,
  TrashRestorePendingRecord,
  TrashRestoreReceipt,
  TrashSnapshot,
  UrlStats,
} from '../domain/types';

const TRASH_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const TRASH_MAX_BATCHES = 50;

class SmartBookmarkDb extends Dexie {
  urlStats!: Table<UrlStats, CanonicalUrl>;
  linkHealth!: Table<LinkHealthRecord, CanonicalUrl>;
  trashSnapshots!: Table<TrashSnapshot, string>;
  trashRestoreReceipts!: Table<TrashRestoreReceipt, string>;
  trashRestorePendingOps!: Table<TrashRestorePendingRecord, string>;
  bookmarkUrlIndex!: Table<BookmarkUrlIndexEntry, string>;
  bookmarkIndexMeta!: Table<BookmarkIndexMeta, string>;
  cachedFavicons!: Table<CachedFavicon, string>;
  jobCheckpoints!: Table<JobCheckpoint, string>;

  constructor() {
    super('BrowserSmartBookmarkDB');
    this.version(1).stores({
      urlStats: 'canonicalUrl, lastVisitedAt, updatedAt',
      linkHealth: 'canonicalUrl, status, checkedAt',
      trashSnapshots: 'id, createdAt, reason',
      cachedFavicons: 'origin, updatedAt',
      jobCheckpoints: 'jobId, kind, updatedAt',
    });
    this.version(2).stores({
      urlStats: 'canonicalUrl, lastVisitedAt, updatedAt',
      linkHealth: 'canonicalUrl, status, checkedAt',
      trashSnapshots: 'id, createdAt, reason',
      trashRestoreReceipts: 'id, snapshotId',
      trashRestorePendingOps: 'snapshotId',
      bookmarkUrlIndex: 'bookmarkId, canonicalUrl',
      bookmarkIndexMeta: 'key',
      cachedFavicons: 'origin, updatedAt',
      jobCheckpoints: 'jobId, kind, updatedAt',
    });
  }
}

export const db = new SmartBookmarkDb();

export async function getAllUrlStatsMap(): Promise<Record<CanonicalUrl, UrlStats>> {
  const rows = await db.urlStats.toArray();
  const map: Record<CanonicalUrl, UrlStats> = {};
  for (const row of rows) {
    map[row.canonicalUrl] = row;
  }
  return map;
}

export async function getUrlStatsSubset(
  canonicalUrls: readonly CanonicalUrl[],
): Promise<Record<CanonicalUrl, UrlStats>> {
  const unique = Array.from(new Set(canonicalUrls));
  if (unique.length === 0) {
    return {};
  }
  const rows = await db.urlStats.bulkGet(unique);
  const map: Record<CanonicalUrl, UrlStats> = {};
  for (const row of rows) {
    if (row) {
      map[row.canonicalUrl] = row;
    }
  }
  return map;
}

export async function getAllCachedFaviconsMap(): Promise<Record<string, string>> {
  const rows = await db.cachedFavicons.toArray();
  const map: Record<string, string> = {};
  for (const row of rows) {
    map[row.origin] = row.dataUrl;
  }
  return map;
}

export async function getCachedFaviconsSubset(
  origins: readonly string[],
): Promise<Record<string, string>> {
  const unique = Array.from(new Set(origins));
  if (unique.length === 0) {
    return {};
  }
  const rows = await db.cachedFavicons.bulkGet(unique);
  const map: Record<string, string> = {};
  for (const row of rows) {
    if (row) {
      map[row.origin] = row.dataUrl;
    }
  }
  return map;
}

async function pruneTrashSnapshotAuxData(expiredIds: readonly string[]): Promise<void> {
  if (expiredIds.length === 0) {
    return;
  }
  await db.transaction('rw', [db.trashRestoreReceipts, db.trashRestorePendingOps], async () => {
    await db.trashRestoreReceipts.where('snapshotId').anyOf([...expiredIds]).delete();
    await db.trashRestorePendingOps.bulkDelete([...expiredIds]);
  });
}

/**
 * Persists a TrashSnapshot and enforces the 30-day / 50-batch rolling retention policy.
 */
export async function saveTrashSnapshot(snapshot: TrashSnapshot): Promise<void> {
  await db.trashSnapshots.put(snapshot);
  const cutoff = Date.now() - TRASH_MAX_AGE_MS;
  const expiredByAge = await db.trashSnapshots.where('createdAt').below(cutoff).primaryKeys();
  if (expiredByAge.length > 0) {
    await db.trashSnapshots.bulkDelete(expiredByAge);
    await pruneTrashSnapshotAuxData(expiredByAge);
  }

  const all = await db.trashSnapshots.orderBy('createdAt').reverse().toArray();
  if (all.length <= TRASH_MAX_BATCHES) {
    return;
  }
  const expiredIds = all.slice(TRASH_MAX_BATCHES).map((item) => item.id);
  await db.trashSnapshots.bulkDelete(expiredIds);
  await pruneTrashSnapshotAuxData(expiredIds);
}

export async function clearAllTrashSnapshots(): Promise<void> {
  await db.transaction('rw', [db.trashSnapshots, db.trashRestoreReceipts, db.trashRestorePendingOps], async () => {
    await db.trashSnapshots.clear();
    await db.trashRestoreReceipts.clear();
    await db.trashRestorePendingOps.clear();
  });
}

export async function listTrashSnapshots(): Promise<TrashSnapshot[]> {
  return db.trashSnapshots.orderBy('createdAt').reverse().toArray();
}
