import { getTotalVisits } from './stats';
import type { Bookmark, CanonicalUrl, SortMode, UrlStats } from './types';

function compareBookmarks(
  a: Bookmark,
  b: Bookmark,
  sortMode: SortMode,
  statsMap: Record<CanonicalUrl, UrlStats>,
): number {
  if (sortMode === 'native') {
    return a.index - b.index;
  }

  if (sortMode === 'added') {
    const diff = b.dateAdded - a.dateAdded;
    return diff !== 0 ? diff : a.index - b.index;
  }

  const statsA = statsMap[a.canonicalUrl];
  const statsB = statsMap[b.canonicalUrl];

  if (sortMode === 'visits') {
    const visitDiff = getTotalVisits(statsB) - getTotalVisits(statsA);
    if (visitDiff !== 0) {
      return visitDiff;
    }
    const recentDiff = (statsB?.lastVisitedAt ?? 0) - (statsA?.lastVisitedAt ?? 0);
    return recentDiff !== 0 ? recentDiff : a.index - b.index;
  }

  const recentDiff = (statsB?.lastVisitedAt ?? 0) - (statsA?.lastVisitedAt ?? 0);
  if (recentDiff !== 0) {
    return recentDiff;
  }
  const visitDiff = getTotalVisits(statsB) - getTotalVisits(statsA);
  return visitDiff !== 0 ? visitDiff : a.index - b.index;
}

/**
 * View-layer folder sort (ADR-0001 + ADR-0011):
 * - In 'native' mode: folders and bookmarks mix strictly by native index
 * - In dynamic modes ('recency' | 'visits' | 'added'): subfolders stay first in native order,
 *   followed by bookmarks sorted by the selected dimension
 */
export function sortFolderChildren<
  T extends Bookmark | { readonly kind: 'folder'; readonly index: number },
>(
  children: readonly T[],
  sortMode: SortMode,
  statsMap: Record<CanonicalUrl, UrlStats>,
): readonly T[] {
  if (sortMode === 'native') {
    return [...children].sort((a, b) => a.index - b.index);
  }

  const folders: Extract<T, { readonly kind: 'folder' }>[] = [];
  const bookmarks: Bookmark[] = [];

  for (const node of children) {
    if (node.kind === 'folder') {
      folders.push(node as Extract<T, { readonly kind: 'folder' }>);
      continue;
    }
    bookmarks.push(node);
  }

  folders.sort((a, b) => a.index - b.index);
  bookmarks.sort((a, b) => compareBookmarks(a, b, sortMode, statsMap));

  return [...folders, ...(bookmarks as T[])];
}
