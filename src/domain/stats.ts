import type { CanonicalUrl, TrashStatsMerge, UrlStats } from './types';

export function getTotalVisits(stats: UrlStats | undefined): number {
  if (!stats) {
    return 0;
  }
  return Object.values(stats.visitsByClient).reduce((sum, count) => sum + count, 0);
}

function resolveOwnLastVisitedAt(stats: UrlStats | undefined): number | undefined {
  if (!stats) {
    return 0;
  }
  if (typeof stats.ownLastVisitedAt === 'number') {
    return stats.ownLastVisitedAt;
  }
  if (!stats.appliedMergeIds || stats.appliedMergeIds.length === 0) {
    return stats.lastVisitedAt;
  }
  return undefined;
}

export function recordVisit(
  existing: UrlStats | undefined,
  canonicalUrl: CanonicalUrl,
  clientId: string,
  now: number = Date.now(),
): UrlStats {
  const prevSlots = existing ? existing.visitsByClient : {};
  const nextCount = (prevSlots[clientId] ?? 0) + 1;
  const prevOwn = resolveOwnLastVisitedAt(existing);
  const nextOwn = prevOwn !== undefined ? Math.max(prevOwn, now) : undefined;
  return {
    canonicalUrl,
    visitsByClient: {
      ...prevSlots,
      [clientId]: nextCount,
    },
    lastVisitedAt: Math.max(existing?.lastVisitedAt ?? 0, now),
    ...(nextOwn !== undefined ? { ownLastVisitedAt: nextOwn } : {}),
    updatedAt: Math.max(existing?.updatedAt ?? 0, now),
    appliedMergeIds: existing?.appliedMergeIds ? [...existing.appliedMergeIds] : [],
    ...(existing?.appliedMergeLastVisitedAt && Object.keys(existing.appliedMergeLastVisitedAt).length > 0
      ? { appliedMergeLastVisitedAt: { ...existing.appliedMergeLastVisitedAt } }
      : {}),
  };
}

function resolveMergedOwnLastVisitedAt(
  local: UrlStats,
  incoming: UrlStats,
  hasIncomingVisitIncrease: boolean,
): number | undefined {
  const localOwn = resolveOwnLastVisitedAt(local);
  if (localOwn === undefined) {
    return undefined;
  }
  if (typeof incoming.ownLastVisitedAt === 'number') {
    return Math.max(localOwn, incoming.ownLastVisitedAt);
  }
  if (hasIncomingVisitIncrease || incoming.lastVisitedAt > local.lastVisitedAt) {
    return Math.max(localOwn, incoming.lastVisitedAt);
  }
  return localOwn;
}

/**
 * Idempotent G-Counter merge (ADR-0003): takes per-client max so repeated imports never inflate counts.
 */
export function mergeUrlStats(local: UrlStats | undefined, incoming: UrlStats): UrlStats {
  if (!local) {
    const incomingOwn = resolveOwnLastVisitedAt(incoming);
    return {
      canonicalUrl: incoming.canonicalUrl,
      visitsByClient: { ...incoming.visitsByClient },
      lastVisitedAt: incoming.lastVisitedAt,
      ...(incomingOwn !== undefined ? { ownLastVisitedAt: incomingOwn } : {}),
      updatedAt: incoming.updatedAt,
      ...(incoming.appliedMergeIds && incoming.appliedMergeIds.length > 0
        ? { appliedMergeIds: [...incoming.appliedMergeIds] }
        : {}),
      ...(incoming.appliedMergeLastVisitedAt && Object.keys(incoming.appliedMergeLastVisitedAt).length > 0
        ? { appliedMergeLastVisitedAt: { ...incoming.appliedMergeLastVisitedAt } }
        : {}),
    };
  }

  const mergedSlots: Record<string, number> = { ...local.visitsByClient };
  let hasIncomingVisitIncrease = false;
  for (const [clientId, incomingCount] of Object.entries(incoming.visitsByClient)) {
    const current = mergedSlots[clientId] ?? 0;
    if (incomingCount > current) {
      hasIncomingVisitIncrease = true;
      mergedSlots[clientId] = incomingCount;
    }
  }

  const nextOwn = resolveMergedOwnLastVisitedAt(local, incoming, hasIncomingVisitIncrease);

  return {
    canonicalUrl: local.canonicalUrl,
    visitsByClient: mergedSlots,
    lastVisitedAt: Math.max(local.lastVisitedAt, incoming.lastVisitedAt),
    ...(nextOwn !== undefined ? { ownLastVisitedAt: nextOwn } : {}),
    updatedAt: Math.max(local.updatedAt, incoming.updatedAt),
    ...(local.appliedMergeIds && local.appliedMergeIds.length > 0
      ? { appliedMergeIds: [...local.appliedMergeIds] }
      : {}),
    ...(local.appliedMergeLastVisitedAt && Object.keys(local.appliedMergeLastVisitedAt).length > 0
      ? { appliedMergeLastVisitedAt: { ...local.appliedMergeLastVisitedAt } }
      : {}),
  };
}

/**
 * Combines stats from distinct CanonicalUrls when merging semantic duplicates into a single kept bookmark.
 */
export function combineDistinctUrlStats(
  target: UrlStats | undefined,
  absorbed: UrlStats | undefined,
  targetUrl: CanonicalUrl,
  now: number = Date.now(),
  mergeId?: string,
): UrlStats {
  const slots: Record<string, number> = target ? { ...target.visitsByClient } : {};
  if (absorbed) {
    for (const [clientId, count] of Object.entries(absorbed.visitsByClient)) {
      slots[clientId] = (slots[clientId] ?? 0) + count;
    }
  }
  const absorbedLastVisitedAt = absorbed?.lastVisitedAt ?? 0;
  const ownLastVisitedAt = resolveOwnLastVisitedAt(target);
  const mergeIds = new Set<string>(target?.appliedMergeIds ?? []);
  const mergeLastVisited: Record<string, number> = {
    ...(target?.appliedMergeLastVisitedAt ?? {}),
  };
  if (mergeId) {
    mergeIds.add(mergeId);
    mergeLastVisited[mergeId] = absorbedLastVisitedAt;
  }
  return {
    canonicalUrl: targetUrl,
    visitsByClient: slots,
    lastVisitedAt: Math.max(target?.lastVisitedAt ?? 0, absorbedLastVisitedAt),
    ...(ownLastVisitedAt !== undefined ? { ownLastVisitedAt } : {}),
    updatedAt: Math.max(target?.updatedAt ?? 0, absorbed?.updatedAt ?? 0, now),
    ...(mergeIds.size > 0 ? { appliedMergeIds: Array.from(mergeIds) } : {}),
    ...(Object.keys(mergeLastVisited).length > 0 ? { appliedMergeLastVisitedAt: mergeLastVisited } : {}),
  };
}

/**
 * Reverses a previous distinct-URL stats merge by subtracting only the absorbed per-client deltas,
 * preserving post-merge visits, supporting arbitrary out-of-order rollbacks, and skipping rollback
 * if the target stats were reset after the merge.
 */
export function rollbackMergedUrlStats(
  current: UrlStats | undefined,
  merge: TrashStatsMerge,
  now: number = Date.now(),
): UrlStats | null {
  if (!current) {
    return null;
  }

  const preserveCurrent = (): UrlStats => ({
    canonicalUrl: current.canonicalUrl,
    visitsByClient: { ...current.visitsByClient },
    lastVisitedAt: current.lastVisitedAt,
    ...(current.ownLastVisitedAt !== undefined ? { ownLastVisitedAt: current.ownLastVisitedAt } : {}),
    updatedAt: current.updatedAt,
    ...(current.appliedMergeIds !== undefined ? { appliedMergeIds: [...current.appliedMergeIds] } : {}),
    ...(current.appliedMergeLastVisitedAt !== undefined
      ? { appliedMergeLastVisitedAt: { ...current.appliedMergeLastVisitedAt } }
      : {}),
  });

  if (merge.invalidatedByReset) {
    return preserveCurrent();
  }

  if (merge.mergeId && current.appliedMergeIds !== undefined && !current.appliedMergeIds.includes(merge.mergeId)) {
    return preserveCurrent();
  }

  for (const [clientId, added] of Object.entries(merge.addedVisitsByClient)) {
    if (added > 0 && (current.visitsByClient[clientId] ?? 0) < added) {
      return preserveCurrent();
    }
  }

  const nextSlots: Record<string, number> = { ...current.visitsByClient };
  for (const [clientId, added] of Object.entries(merge.addedVisitsByClient)) {
    const remaining = Math.max(0, (nextSlots[clientId] ?? 0) - added);
    if (remaining === 0) {
      delete nextSlots[clientId];
      continue;
    }
    nextSlots[clientId] = remaining;
  }

  const remainingMergeIds = merge.mergeId
    ? (current.appliedMergeIds ?? []).filter((id) => id !== merge.mergeId)
    : (current.appliedMergeIds ?? []);

  const remainingMergeLastVisited: Record<string, number> = {};
  if (current.appliedMergeLastVisitedAt) {
    for (const [id, ts] of Object.entries(current.appliedMergeLastVisitedAt)) {
      if (id !== merge.mergeId) {
        remainingMergeLastVisited[id] = ts;
      }
    }
  }

  const hasRemainingVisits = Object.values(nextSlots).some((count) => count > 0);
  const hasExactTimestampLedger =
    typeof current.ownLastVisitedAt === 'number' &&
    Boolean(merge.mergeId && current.appliedMergeLastVisitedAt && merge.mergeId in current.appliedMergeLastVisitedAt) &&
    remainingMergeIds.every((id) => typeof remainingMergeLastVisited[id] === 'number');

  if (hasExactTimestampLedger) {
    const ownLastVisitedAt = current.ownLastVisitedAt;
    if (!hasRemainingVisits && remainingMergeIds.length === 0 && ownLastVisitedAt === 0) {
      return null;
    }
    let lastVisitedAt = ownLastVisitedAt;
    for (const id of remainingMergeIds) {
      lastVisitedAt = Math.max(lastVisitedAt, remainingMergeLastVisited[id] ?? 0);
    }
    return {
      canonicalUrl: merge.targetCanonicalUrl,
      visitsByClient: nextSlots,
      lastVisitedAt,
      ownLastVisitedAt,
      updatedAt: Math.max(current.updatedAt, now),
      ...(remainingMergeIds.length > 0 ? { appliedMergeIds: remainingMergeIds } : {}),
      ...(Object.keys(remainingMergeLastVisited).length > 0
        ? { appliedMergeLastVisitedAt: remainingMergeLastVisited }
        : {}),
    };
  }

  if (!hasRemainingVisits && !merge.preMergeStats) {
    return null;
  }

  const hadPostMergeVisit = current.lastVisitedAt > merge.postMergeLastVisitedAt;
  const lastVisitedAt = hadPostMergeVisit
    ? current.lastVisitedAt
    : (merge.preMergeStats?.lastVisitedAt ?? 0);

  return {
    canonicalUrl: merge.targetCanonicalUrl,
    visitsByClient: nextSlots,
    lastVisitedAt,
    updatedAt: Math.max(current.updatedAt, now),
    ...(remainingMergeIds.length > 0 ? { appliedMergeIds: remainingMergeIds } : {}),
    ...(Object.keys(remainingMergeLastVisited).length > 0
      ? { appliedMergeLastVisitedAt: remainingMergeLastVisited }
      : {}),
  };
}
