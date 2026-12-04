import { ROOT_SLOTS } from './types';
import type {
  BookmarkTreeNode,
  CanonicalUrl,
  ExactDuplicateGroup,
  FlatBookmarkEntry,
  Folder,
  RootTreeMap,
  SemanticDuplicateGroup,
} from './types';

function collectFolderEntries(
  nodes: readonly BookmarkTreeNode[],
  folderPath: readonly string[],
  folderIdPath: readonly string[],
  out: FlatBookmarkEntry[],
  rootId?: string,
  rootSyncing?: boolean,
): void {
  const folderLabel = folderPath.length > 0 ? folderPath.join(' / ') : '/';
  for (const node of nodes) {
    if (node.kind === 'folder') {
      collectFolderEntries(
        node.children,
        [...folderPath, node.title],
        [...folderIdPath, node.id],
        out,
        rootId,
        rootSyncing,
      );
      continue;
    }
    out.push({
      bookmark: node,
      rootId,
      rootSyncing,
      folderIdPath,
      folderPath,
      folderLabel,
    });
  }
}

export function flattenRootTrees(roots: RootTreeMap): FlatBookmarkEntry[] {
  const out: FlatBookmarkEntry[] = [];
  for (const slot of ROOT_SLOTS) {
    for (const rootFolder of roots[slot]) {
      collectFolderEntries(
        rootFolder.children,
        [rootFolder.title],
        [rootFolder.id],
        out,
        rootFolder.id,
        rootFolder.syncing,
      );
    }
  }
  return out;
}

export function flattenFolder(folder: Folder, prefixPath: readonly string[] = []): FlatBookmarkEntry[] {
  const out: FlatBookmarkEntry[] = [];
  collectFolderEntries(
    folder.children,
    [...prefixPath, folder.title],
    [folder.id],
    out,
    undefined,
    folder.syncing,
  );
  return out;
}

/**
 * 0-Token local exact duplicate detection across the full bookmark library by CanonicalUrl.
 */
export function findExactDuplicates(entries: readonly FlatBookmarkEntry[]): ExactDuplicateGroup[] {
  const buckets = new Map<CanonicalUrl, FlatBookmarkEntry[]>();
  for (const entry of entries) {
    const key = entry.bookmark.canonicalUrl;
    const list = buckets.get(key);
    if (list) {
      list.push(entry);
      continue;
    }
    buckets.set(key, [entry]);
  }

  const groups: ExactDuplicateGroup[] = [];
  for (const [canonicalUrl, list] of buckets.entries()) {
    if (list.length > 1) {
      groups.push({ canonicalUrl, entries: list });
    }
  }

  groups.sort((a, b) => b.entries.length - a.entries.length);
  return groups;
}

/**
 * Merges overlapping semantic duplicate groups into disjoint connected components so cyclic or
 * transitive overlaps (e.g. A/B keep A, B/C keep B, C/A keep C) resolve to a single survivor.
 */
export function consolidateSemanticGroups(
  groups: readonly SemanticDuplicateGroup[],
): SemanticDuplicateGroup[] {
  const validGroups = groups
    .map((group) => ({
      ...group,
      bookmarkIds: Array.from(new Set(group.bookmarkIds)),
    }))
    .filter((group) => group.bookmarkIds.length >= 2);

  if (validGroups.length === 0) {
    return [];
  }

  const parent = validGroups.map((_, index) => index);
  const findRoot = (idx: number): number => {
    let cur = idx;
    while (parent[cur] !== cur) {
      const next = parent[cur] ?? cur;
      parent[cur] = parent[next] ?? next;
      cur = next;
    }
    return cur;
  };
  const union = (a: number, b: number): void => {
    const rootA = findRoot(a);
    const rootB = findRoot(b);
    if (rootA === rootB) {
      return;
    }
    if (rootA < rootB) {
      parent[rootB] = rootA;
      return;
    }
    parent[rootA] = rootB;
  };

  const ownerByBookmark = new Map<string, number>();
  for (let i = 0; i < validGroups.length; i += 1) {
    const group = validGroups[i];
    if (!group) {
      continue;
    }
    for (const id of group.bookmarkIds) {
      const existingOwner = ownerByBookmark.get(id);
      if (existingOwner !== undefined) {
        union(existingOwner, i);
        continue;
      }
      ownerByBookmark.set(id, i);
    }
  }

  const components = new Map<number, SemanticDuplicateGroup[]>();
  for (let i = 0; i < validGroups.length; i += 1) {
    const group = validGroups[i];
    if (!group) {
      continue;
    }
    const root = findRoot(i);
    const bucket = components.get(root);
    if (bucket) {
      bucket.push(group);
      continue;
    }
    components.set(root, [group]);
  }

  const consolidated: SemanticDuplicateGroup[] = [];
  for (const componentGroups of components.values()) {
    const memberIds: string[] = [];
    const seenIds = new Set<string>();
    const reasons: string[] = [];
    const seenReasons = new Set<string>();
    const keepVotes = new Map<string, number>();

    for (const group of componentGroups) {
      for (const id of group.bookmarkIds) {
        if (!seenIds.has(id)) {
          seenIds.add(id);
          memberIds.push(id);
        }
      }
      const trimmedReason = group.reason.trim();
      if (trimmedReason.length > 0 && !seenReasons.has(trimmedReason)) {
        seenReasons.add(trimmedReason);
        reasons.push(trimmedReason);
      }
      if (seenIds.has(group.recommendedKeepId)) {
        keepVotes.set(group.recommendedKeepId, (keepVotes.get(group.recommendedKeepId) ?? 0) + 1);
      }
    }

    let chosenKeepId = memberIds[0] ?? '';
    let bestVotes = -1;
    for (const id of memberIds) {
      const votes = keepVotes.get(id) ?? 0;
      if (votes > bestVotes) {
        bestVotes = votes;
        chosenKeepId = id;
      }
    }

    const firstGroup = componentGroups[0];
    consolidated.push({
      groupId: firstGroup?.groupId ?? memberIds.join(','),
      reason: reasons.join(' / '),
      bookmarkIds: memberIds,
      recommendedKeepId: chosenKeepId,
    });
  }

  return consolidated;
}

export function buildDefaultSemanticRemoveIds(
  groups: readonly SemanticDuplicateGroup[],
  manualToggles: ReadonlySet<string> = new Set(),
  currentSelection: ReadonlySet<string> = new Set(),
): Set<string> {
  const unified = consolidateSemanticGroups(groups);
  const next = new Set<string>();

  for (const id of currentSelection) {
    if (manualToggles.has(id)) {
      next.add(id);
    }
  }

  for (const group of unified) {
    const manualKept = group.bookmarkIds.find((id) => manualToggles.has(id) && !currentSelection.has(id));
    const preferredKeepId =
      manualKept ??
      (!manualToggles.has(group.recommendedKeepId) ? group.recommendedKeepId : undefined) ??
      group.bookmarkIds.find((id) => !next.has(id)) ??
      group.recommendedKeepId;

    for (const id of group.bookmarkIds) {
      if (id === preferredKeepId) {
        continue;
      }
      if (manualToggles.has(id)) {
        if (currentSelection.has(id)) {
          next.add(id);
        }
        continue;
      }
      next.add(id);
    }

    const hasSurvivor = group.bookmarkIds.some((id) => !next.has(id));
    if (!hasSurvivor && !manualToggles.has(preferredKeepId)) {
      next.delete(preferredKeepId);
    }
  }

  return next;
}

export type SemanticDeletePlanResult =
  | {
      readonly ok: true;
      readonly targets: readonly { readonly keepId: string; readonly removeIds: readonly string[] }[];
      readonly actedGroupIds: ReadonlySet<string>;
    }
  | {
      readonly ok: false;
      readonly emptySurvivorGroupIds: readonly string[];
      readonly staleKeeperGroupIds: readonly string[];
    };

/**
 * Resolves a deletion plan across potentially overlapping groups and rejects any plan
 * that would delete every live copy of a duplicate component.
 */
export function resolveSemanticDeletePlan(
  groups: readonly SemanticDuplicateGroup[],
  checkedRemoveIds: ReadonlySet<string>,
  liveBookmarkIds?: ReadonlySet<string>,
): SemanticDeletePlanResult {
  const unified = consolidateSemanticGroups(groups);
  const emptySurvivorGroupIds: string[] = [];
  const staleKeeperGroupIds: string[] = [];
  const targets: { keepId: string; removeIds: string[] }[] = [];
  const actedMemberIds = new Set<string>();

  for (const component of unified) {
    const liveMembers = liveBookmarkIds
      ? component.bookmarkIds.filter((id) => liveBookmarkIds.has(id))
      : component.bookmarkIds;
    const toRemove = liveMembers.filter((id) => checkedRemoveIds.has(id));
    if (toRemove.length === 0) {
      continue;
    }
    const survivors = liveMembers.filter((id) => !checkedRemoveIds.has(id));
    if (survivors.length === 0) {
      emptySurvivorGroupIds.push(component.groupId);
      if (
        liveBookmarkIds &&
        component.bookmarkIds.some((id) => !checkedRemoveIds.has(id) && !liveBookmarkIds.has(id))
      ) {
        staleKeeperGroupIds.push(component.groupId);
      }
      continue;
    }
    const keepId = survivors.includes(component.recommendedKeepId)
      ? component.recommendedKeepId
      : (survivors[0] ?? '');
    targets.push({ keepId, removeIds: toRemove });
    for (const id of component.bookmarkIds) {
      actedMemberIds.add(id);
    }
  }

  if (emptySurvivorGroupIds.length > 0) {
    return { ok: false, emptySurvivorGroupIds, staleKeeperGroupIds };
  }

  const actedGroupIds = new Set<string>();
  for (const group of groups) {
    if (group.bookmarkIds.some((id) => actedMemberIds.has(id))) {
      actedGroupIds.add(group.groupId);
    }
  }

  return { ok: true, targets, actedGroupIds };
}

/**
 * Rough token count estimate before invoking BYOK LLM endpoints (mix of CJK + ASCII URLs).
 */
export function estimateTokensForEntries(entries: readonly FlatBookmarkEntry[]): number {
  const promptOverhead = 280;
  let charUnits = 0;
  for (const entry of entries) {
    const sample = `${entry.bookmark.title} ${entry.bookmark.url} ${entry.folderLabel}`;
    for (const ch of sample) {
      charUnits += ch.charCodeAt(0) > 0x7f ? 1.5 : 0.35;
    }
  }
  return Math.ceil(promptOverhead + charUnits);
}

export function chunkEntries<T>(items: readonly T[], batchSize: number): T[][] {
  const size = Math.max(1, batchSize);
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    batches.push(items.slice(i, i + size));
  }
  return batches;
}
