import {
  Eye,
  EyeOff,
  Folder as FolderIcon,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { browser } from 'wxt/browser';
import { extractOrigin } from '../../domain/canonical-url';
import { flattenRootTrees } from '../../domain/dedup';
import { searchBookmarks } from '../../domain/search';
import { sortFolderChildren } from '../../domain/sorting';
import { getTotalVisits } from '../../domain/stats';
import {
  ROOT_SLOTS,
  type Bookmark,
  type BookmarkTreeNode,
  type CanonicalUrl,
  type Folder,
  type Preferences,
  type PrivacyClientSummary,
  type RootTreeMap,
  type SortMode,
  type UrlStats,
} from '../../domain/types';
import { getDict, getRootDisplayLabel, getSortLabel } from '../../i18n';
import {
  deleteBookmarksWithSnapshot,
  deleteFolderWithSnapshot,
  findFolderById,
  mergeBookmarksIntoNewFolder,
  moveBookmarkNodeIntoFolder,
  moveBookmarkNodeRelative,
  renameBookmarkFolder,
} from '../../infra/bookmarks-bridge';
import { db } from '../../infra/db';
import { fetchSiteFaviconDataUrl } from '../../infra/favicon';
import { sendBackgroundRequest } from '../../infra/messaging';
import {
  getPrivacyClientSummary,
  isPlatformWebAuthnAvailable,
  isPrivacyGraceCurrentlyActive,
  maskBookmarkUrl,
  registerPlatformWebAuthn,
  renamePrivacyMaskAlias,
  setupPrivacyPassword,
  unmaskBookmarkUrl,
  verifyPlatformWebAuthn,
  verifyPrivacyPassword,
} from '../../infra/privacy';
import { BookmarkIcon } from '../BookmarkIcon';
import { DeleteConfirmModal, type DeleteConfirmTarget } from '../DeleteConfirmModal';
import {
  type DragPayload,
  type DropHintState,
  type InlineRenameState,
  resolveDropZone,
} from '../FolderPanel';
import { PrivacyAuthModal, type PrivacyAuthModalMode } from '../PrivacyAuthModal';
import { getStaggerStyle, useAnimatedKey, usePresence, useRetainedValue } from '../motion/Presence';
import { useWorkbenchJobs } from './WorkbenchJobsContext';

interface LibraryViewProps {
  readonly roots: RootTreeMap;
  readonly stats: Record<CanonicalUrl, UrlStats>;
  readonly favicons: Record<string, string>;
  readonly privacy: PrivacyClientSummary;
  readonly isFirefox: boolean;
  readonly preferences: Preferences;
  readonly initialQuery: string;
  readonly queryVersion?: number;
  readonly onUpdatePreferences: (patch: Partial<Preferences>) => Promise<void>;
  readonly onPrivacyChanged: (next: PrivacyClientSummary) => void;
  readonly onRefresh: () => Promise<void>;
}

interface PrivacyModalState {
  readonly mode: PrivacyAuthModalMode;
  readonly bookmark: Bookmark;
}

type DeleteConfirmState =
  | { readonly kind: 'bookmark'; readonly bookmark: Bookmark }
  | { readonly kind: 'folder'; readonly folder: Folder };

function countFolderContents(folder: Folder): { bookmarks: number; subfolders: number } {
  let bookmarks = 0;
  let subfolders = 0;
  const walk = (nodes: readonly BookmarkTreeNode[]) => {
    for (const child of nodes) {
      if (child.kind === 'folder') {
        subfolders += 1;
        walk(child.children);
        continue;
      }
      bookmarks += 1;
    }
  };
  walk(folder.children);
  return { bookmarks, subfolders };
}

function formatDate(ts: number): string {
  const d = new Date(ts);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function LibraryView({
  roots,
  stats,
  favicons,
  privacy,
  isFirefox,
  preferences,
  initialQuery,
  queryVersion = 0,
  onUpdatePreferences,
  onPrivacyChanged,
  onRefresh,
}: LibraryViewProps) {
  const dict = getDict(preferences.locale);
  const jobs = useWorkbenchJobs();
  const defaultFolderId =
    roots.toolbar[0]?.id ?? roots.other[0]?.id ?? roots.menu[0]?.id ?? roots.mobile[0]?.id ?? '';
  const [selectedFolderId, setSelectedFolderId] = useState<string>(defaultFolderId);
  const [query, setQuery] = useState(initialQuery);
  const [editing, setEditing] = useState<{ id: string; title: string; url: string } | null>(null);
  const [privacyModal, setPrivacyModal] = useState<PrivacyModalState | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<DeleteConfirmState | null>(null);
  const [platformPinAvailable, setPlatformPinAvailable] = useState(false);
  const [inlineRename, setInlineRename] = useState<InlineRenameState | null>(null);
  const [dragItem, setDragItem] = useState<DragPayload | null>(null);
  const [dropHint, setDropHint] = useState<DropHintState | null>(null);
  const [treeDropFolderId, setTreeDropFolderId] = useState<string | null>(null);
  const [exitingIds, setExitingIds] = useState<Set<string>>(new Set());
  const [fetchingIcons, setFetchingIcons] = useState(false);

  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const renameCommittingRef = useRef(false);
  const lastFocusedRenameKeyRef = useRef<string | null>(null);
  const dragItemRef = useRef<DragPayload | null>(null);
  const gridScrollRef = useRef<HTMLDivElement | null>(null);

  const editPresence = usePresence(editing !== null, 150);
  const retainedEditing = useRetainedValue(editing, editPresence.mounted);
  const viewKey = query.trim().length > 0 ? 'search' : `folder:${selectedFolderId}:${preferences.sortMode}`;
  const { renderedKey: displayedViewKey, state: viewMotionState } = useAnimatedKey(viewKey, 95);

  const displayedView = useMemo(() => {
    if (displayedViewKey === 'search') {
      return {
        isSearch: true as const,
        folderId: selectedFolderId,
        sortMode: preferences.sortMode,
      };
    }
    const prefix = 'folder:';
    const body = displayedViewKey.startsWith(prefix) ? displayedViewKey.slice(prefix.length) : '';
    const lastColon = body.lastIndexOf(':');
    const parsedFolderId = lastColon >= 0 ? body.slice(0, lastColon) : selectedFolderId;
    const rawSort = lastColon >= 0 ? body.slice(lastColon + 1) : preferences.sortMode;
    const parsedSort: SortMode =
      rawSort === 'recency' || rawSort === 'visits' || rawSort === 'added' || rawSort === 'native'
        ? rawSort
        : preferences.sortMode;
    return {
      isSearch: false as const,
      folderId: parsedFolderId || selectedFolderId,
      sortMode: parsedSort,
    };
  }, [displayedViewKey, preferences.sortMode, selectedFolderId]);

  useLayoutEffect(() => {
    if (gridScrollRef.current) {
      gridScrollRef.current.scrollTop = 0;
    }
  }, [displayedViewKey]);

  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery, queryVersion]);

  useEffect(() => {
    if (!selectedFolderId && defaultFolderId) {
      setSelectedFolderId(defaultFolderId);
    }
  }, [defaultFolderId, selectedFolderId]);

  useEffect(() => {
    isPlatformWebAuthnAvailable()
      .then((ok) => setPlatformPinAvailable(ok))
      .catch(() => setPlatformPinAvailable(false));
  }, []);

  useEffect(() => {
    if (!inlineRename) {
      lastFocusedRenameKeyRef.current = null;
      return;
    }
    const renameKey = `${inlineRename.kind}:${inlineRename.source ?? ''}:${inlineRename.id}`;
    if (lastFocusedRenameKeyRef.current === renameKey) {
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      const input = renameInputRef.current;
      if (input) {
        lastFocusedRenameKeyRef.current = renameKey;
        input.focus({ preventScroll: true });
        input.select();
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [inlineRename?.id, inlineRename?.kind, inlineRename?.source, roots]);

  const flatEntries = useMemo(() => flattenRootTrees(roots), [roots]);
  const displayedFolder = useMemo(
    () => (displayedView.folderId ? findFolderById(roots, displayedView.folderId) : null),
    [displayedView.folderId, roots],
  );

  const sortedNodes = useMemo(() => {
    if (!displayedFolder) {
      return [];
    }
    return sortFolderChildren(displayedFolder.children, displayedView.sortMode, stats);
  }, [displayedFolder, displayedView.sortMode, stats]);

  const searchResults = useMemo(() => {
    return searchBookmarks(flatEntries, query, stats, 200, privacy.masks);
  }, [flatEntries, privacy.masks, query, stats]);

  const openBookmark = async (bookmark: Bookmark, background: boolean) => {
    await sendBackgroundRequest({
      type: 'OPEN_BOOKMARK',
      url: bookmark.url,
      disposition: background ? 'background-tab' : 'new-tab',
    });
    await onRefresh();
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) {
      return;
    }
    await browser.bookmarks.update(editing.id, {
      title: editing.title.trim(),
      url: editing.url.trim(),
    });
    setEditing(null);
    await onRefresh();
  };

  const handleDelete = async (id: string) => {
    setExitingIds((prev) => new Set(prev).add(id));
    await new Promise((resolve) => window.setTimeout(resolve, 180));
    try {
      const snapshot = await deleteBookmarksWithSnapshot([id], 'delete');
      await onRefresh();
      if (snapshot) {
        jobs.pushUndoToast({
          message: dict.healthDeletedBanner(snapshot.items.length),
          snapshot,
        });
      }
    } finally {
      setExitingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const handleDeleteFolder = async (folder: Folder) => {
    const containsFolderId = (root: Folder, targetId: string): boolean => {
      if (root.id === targetId) {
        return true;
      }
      return root.children.some(
        (child) => child.kind === 'folder' && containsFolderId(child, targetId),
      );
    };

    setExitingIds((prev) => new Set(prev).add(folder.id));
    await new Promise((resolve) => window.setTimeout(resolve, 180));
    try {
      const result = await deleteFolderWithSnapshot(folder.id);
      if (containsFolderId(folder, selectedFolderId)) {
        setSelectedFolderId(folder.parentId || defaultFolderId);
      }
      await onRefresh();
      if (result?.snapshot) {
        jobs.pushUndoToast({
          message: dict.folderDeletedBanner(folder.title, result.removedBookmarkIds.length),
          snapshot: result.snapshot,
        });
      }
    } finally {
      setExitingIds((prev) => {
        const next = new Set(prev);
        next.delete(folder.id);
        return next;
      });
    }
  };

  const deleteConfirmTarget = useMemo<DeleteConfirmTarget | null>(() => {
    if (!deleteConfirm) {
      return null;
    }
    if (deleteConfirm.kind === 'folder') {
      const counts = countFolderContents(deleteConfirm.folder);
      return {
        kind: 'folder',
        title: deleteConfirm.folder.title,
        bookmarkCount: counts.bookmarks,
        subfolderCount: counts.subfolders,
      };
    }
    const mask = privacy.masks[deleteConfirm.bookmark.canonicalUrl];
    return {
      kind: 'bookmark',
      title: mask ? mask.aliasTitle : deleteConfirm.bookmark.title,
      ...(mask ? {} : { subtitle: deleteConfirm.bookmark.url }),
    };
  }, [deleteConfirm, privacy.masks]);

  const handleConfirmDelete = async () => {
    const target = deleteConfirm;
    if (!target) {
      return;
    }
    setDeleteConfirm(null);
    if (target.kind === 'folder') {
      await handleDeleteFolder(target.folder);
      return;
    }
    await handleDelete(target.bookmark.id);
  };

  const handleRefreshFirefoxFavicons = async () => {
    if (fetchingIcons) {
      return;
    }
    setFetchingIcons(true);
    try {
      const missingOrigins = Array.from(
        new Set(
          flatEntries
            .filter((e) => !privacy.masks[e.bookmark.canonicalUrl])
            .map((e) => extractOrigin(e.bookmark.url))
            .filter((o): o is string => o !== null && !favicons[o]),
        ),
      ).slice(0, 80);

      for (const origin of missingOrigins) {
        const dataUrl = await fetchSiteFaviconDataUrl(origin);
        if (dataUrl) {
          await db.cachedFavicons.put({ origin, dataUrl, updatedAt: Date.now() });
        }
      }
      await onRefresh();
    } finally {
      setFetchingIcons(false);
    }
  };

  // --- Inline Rename Commit ---

  const commitInlineRename = useCallback(async () => {
    if (!inlineRename || renameCommittingRef.current) {
      return;
    }
    renameCommittingRef.current = true;
    const current = inlineRename;
    setInlineRename(null);
    try {
      const trimmed = current.value.trim();
      if (trimmed.length === 0) {
        return;
      }
      if (current.kind === 'privacy' && current.canonicalUrl) {
        const nextSummary = await renamePrivacyMaskAlias(current.canonicalUrl, trimmed);
        onPrivacyChanged(nextSummary);
        return;
      }
      if (current.kind === 'folder') {
        await renameBookmarkFolder(current.id, trimmed);
        await onRefresh();
      }
    } finally {
      renameCommittingRef.current = false;
    }
  }, [inlineRename, onPrivacyChanged, onRefresh]);

  const cancelInlineRename = useCallback(() => {
    setInlineRename(null);
  }, []);

  // --- Privacy Mask Actions ---

  const applyMaskAndFocus = useCallback(
    async (bookmark: Bookmark) => {
      const { entry, summary } = await maskBookmarkUrl(bookmark.canonicalUrl, preferences.locale);
      onPrivacyChanged(summary);
      setInlineRename({
        kind: 'privacy',
        id: bookmark.id,
        canonicalUrl: bookmark.canonicalUrl,
        value: entry.aliasTitle,
      });
    },
    [onPrivacyChanged, preferences.locale],
  );

  const handleTogglePrivacy = async (bookmark: Bookmark) => {
    const masked = Boolean(privacy.masks[bookmark.canonicalUrl]);
    if (!masked) {
      if (!privacy.configured) {
        setPrivacyModal({ mode: 'setup', bookmark });
        return;
      }
      await applyMaskAndFocus(bookmark);
      return;
    }

    if (await isPrivacyGraceCurrentlyActive()) {
      const summary = await unmaskBookmarkUrl(bookmark.canonicalUrl);
      onPrivacyChanged(summary);
      return;
    }
    setPrivacyModal({ mode: 'verify-unmask', bookmark });
  };

  const handleSetupPrivacyPassword = async (password: string, bindPin: boolean) => {
    const targetBookmark = privacyModal?.bookmark;
    let summary = await setupPrivacyPassword(password);
    if (bindPin && platformPinAvailable) {
      try {
        await registerPlatformWebAuthn();
        summary = await getPrivacyClientSummary();
      } catch {
        // Password setup already succeeded even if user cancelled optional PIN bind
      }
    }
    onPrivacyChanged(summary);
    setPrivacyModal(null);
    if (targetBookmark) {
      await applyMaskAndFocus(targetBookmark);
    }
  };

  const handleVerifyPrivacyPassword = async (password: string): Promise<boolean> => {
    if (!privacyModal) {
      return false;
    }
    const ok = await verifyPrivacyPassword(password);
    if (!ok) {
      return false;
    }
    const summary = await unmaskBookmarkUrl(privacyModal.bookmark.canonicalUrl);
    onPrivacyChanged(summary);
    setPrivacyModal(null);
    return true;
  };

  const handleTriggerSystemPin = async (): Promise<{ readonly ok: boolean; readonly error?: string }> => {
    if (!privacyModal) {
      return { ok: false };
    }
    try {
      const ok = await verifyPlatformWebAuthn();
      if (!ok) {
        return { ok: false, error: dict.privacySystemPinFailed };
      }
      const summary = await unmaskBookmarkUrl(privacyModal.bookmark.canonicalUrl);
      onPrivacyChanged(summary);
      setPrivacyModal(null);
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error && err.message ? err.message : dict.privacySystemPinFailed,
      };
    }
  };

  // --- Drag-and-Drop Handlers (ADR-0011) ---

  const startDrag = useCallback((payload: DragPayload) => {
    dragItemRef.current = payload;
    setDragItem(payload);
  }, []);

  const clearDragState = useCallback(() => {
    dragItemRef.current = null;
    setDragItem(null);
    setDropHint(null);
    setTreeDropFolderId(null);
  }, []);

  const handleGridDragOver = (node: BookmarkTreeNode, e: React.DragEvent<HTMLElement>) => {
    const activeDrag = dragItemRef.current;
    if (!activeDrag || activeDrag.id === node.id) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientX - rect.left) / Math.max(1, rect.width);
    const zone = resolveDropZone(ratio, activeDrag.kind, node.kind);
    setDropHint({ targetId: node.id, zone, axis: 'x' });
  };

  const handleGridDrop = async (node: BookmarkTreeNode, e: React.DragEvent<HTMLElement>) => {
    const currentDrag = dragItemRef.current;
    clearDragState();
    if (!currentDrag || currentDrag.id === node.id) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();

    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientX - rect.left) / Math.max(1, rect.width);
    const zone = resolveDropZone(ratio, currentDrag.kind, node.kind);

    if (zone === 'center') {
      if (node.kind === 'folder') {
        const moved = await moveBookmarkNodeIntoFolder(currentDrag.id, node.id);
        if (moved) {
          await onRefresh();
        }
        return;
      }
      if (currentDrag.kind === 'bookmark' && node.kind === 'bookmark') {
        const created = await mergeBookmarksIntoNewFolder(
          currentDrag.id,
          node.id,
          dict.dndNewFolderDefault,
        );
        if (created) {
          await onRefresh();
          setInlineRename({
            kind: 'folder',
            id: created.folderId,
            source: 'grid',
            value: created.title,
          });
        }
        return;
      }
      return;
    }

    const moved = await moveBookmarkNodeRelative(currentDrag.id, node.id, zone);
    if (!moved) {
      return;
    }
    if (preferences.sortMode !== 'native') {
      await onUpdatePreferences({ sortMode: 'native' });
      jobs.pushUndoToast({
        message: dict.dndSwitchedToNativeToast,
        snapshot: null,
      });
    }
    await onRefresh();
  };

  const handleTreeDrop = async (targetFolderId: string, e: React.DragEvent<HTMLElement>) => {
    const currentDrag = dragItemRef.current;
    clearDragState();
    if (!currentDrag || currentDrag.id === targetFolderId) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const moved = await moveBookmarkNodeIntoFolder(currentDrag.id, targetFolderId);
    if (moved) {
      await onRefresh();
    }
  };

  const getCardDropClass = (nodeId: string): string => {
    if (!dropHint || dropHint.targetId !== nodeId) {
      return '';
    }
    if (dropHint.zone === 'center') {
      return 'bsb-drop-center';
    }
    return dropHint.zone === 'before' ? 'bsb-drop-before-x' : 'bsb-drop-after-x';
  };

  const renderFolderTree = (folder: Folder, depth: number, displayTitle?: string) => {
    const subFolders = folder.children.filter((n): n is Folder => n.kind === 'folder');
    const active = selectedFolderId === folder.id && query.trim().length === 0;
    const isDropTarget = treeDropFolderId === folder.id;
    const isRenamingInTree =
      depth > 0 &&
      inlineRename?.kind === 'folder' &&
      inlineRename.id === folder.id &&
      inlineRename.source === 'tree';
    return (
      <div key={folder.id}>
        <div
          role="button"
          tabIndex={0}
          data-active={active ? 'true' : undefined}
          draggable={depth > 0 && !isRenamingInTree}
          onDragStart={(e) => {
            if (depth === 0) {
              return;
            }
            e.stopPropagation();
            e.dataTransfer.setData('text/plain', folder.id);
            e.dataTransfer.effectAllowed = 'move';
            startDrag({ id: folder.id, kind: 'folder', parentId: folder.parentId });
          }}
          onDragOver={(e) => {
            const activeDrag = dragItemRef.current;
            if (!activeDrag || activeDrag.id === folder.id) {
              return;
            }
            e.preventDefault();
            e.stopPropagation();
            e.dataTransfer.dropEffect = 'move';
            setTreeDropFolderId(folder.id);
          }}
          onDragLeave={() => {
            if (treeDropFolderId === folder.id) {
              setTreeDropFolderId(null);
            }
          }}
          onDrop={(e) => {
            handleTreeDrop(folder.id, e).catch(() => undefined);
          }}
          onDragEnd={clearDragState}
          onClick={() => {
            if (isRenamingInTree) {
              return;
            }
            setQuery('');
            setSelectedFolderId(folder.id);
          }}
          onKeyDown={(e) => {
            if (isRenamingInTree) {
              return;
            }
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setQuery('');
              setSelectedFolderId(folder.id);
            }
          }}
          style={{ paddingLeft: `${10 + depth * 14}px` }}
          className={`bsb-tree-item group w-full flex items-center justify-between gap-1.5 pr-2 py-1.5 rounded-lg border border-transparent text-[12.5px] cursor-pointer ${
            isDropTarget ? 'bsb-drop-center' : ''
          }`}
        >
          <span className="flex items-center gap-2 min-w-0 flex-1">
            <FolderIcon size={14} className="shrink-0 text-[var(--bsb-accent)]" />
            {isRenamingInTree && inlineRename ? (
              <input
                ref={renameInputRef}
                type="text"
                value={inlineRename.value}
                onClick={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                onChange={(e) => setInlineRename({ ...inlineRename, value: e.target.value })}
                onBlur={() => {
                  commitInlineRename().catch(() => undefined);
                }}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitInlineRename().catch(() => undefined);
                    return;
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    cancelInlineRename();
                  }
                }}
                style={{
                  backgroundColor: 'var(--bsb-surface-solid)',
                  borderColor: 'var(--bsb-accent)',
                }}
                className="w-full min-w-0 h-5 px-1.5 rounded border text-[12px] font-medium text-[var(--bsb-fg)] outline-none"
              />
            ) : (
              <span className="truncate font-medium">{displayTitle ?? folder.title}</span>
            )}
          </span>
          {!isRenamingInTree ? (
            depth > 0 ? (
              <>
                <span className="text-[11px] text-[var(--bsb-muted)] tabular-nums shrink-0 group-hover:hidden group-focus-within:hidden">
                  {folder.children.length}
                </span>
                <div className="hidden group-hover:flex group-focus-within:flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    title={dict.ctxRenameFolder}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setInlineRename({
                        kind: 'folder',
                        id: folder.id,
                        source: 'tree',
                        value: folder.title,
                      });
                    }}
                    className="bsb-btn p-0.5 rounded text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] hover:bg-[var(--bsb-surface-solid)] cursor-pointer"
                  >
                    <Pencil size={12} />
                  </button>
                  <button
                    type="button"
                    title={dict.ctxDeleteFolder}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setDeleteConfirm({ kind: 'folder', folder });
                    }}
                    className="bsb-btn p-0.5 rounded text-[var(--bsb-muted)] hover:text-[var(--bsb-danger)] hover:bg-[var(--bsb-danger-soft)] cursor-pointer"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </>
            ) : (
              <span className="text-[11px] text-[var(--bsb-muted)] tabular-nums shrink-0">
                {folder.children.length}
              </span>
            )
          ) : null}
        </div>
        {subFolders.map((sub) => renderFolderTree(sub, depth + 1))}
      </div>
    );
  };

  return (
    <div className="flex h-full min-h-0">
      {/* Left Folder Tree Rail */}
      <aside
        style={{ borderColor: 'var(--bsb-border)', backgroundColor: 'var(--bsb-surface-subtle)' }}
        className="bsb-scroll w-[250px] shrink-0 border-r overflow-y-auto p-3 space-y-1"
      >
        {ROOT_SLOTS.map((slot) => {
          const slotRoots = roots[slot];
          const hasMultiple = slotRoots.length > 1;
          return slotRoots.map((root) =>
            renderFolderTree(
              root,
              0,
              getRootDisplayLabel(slot, preferences.locale, root.syncing, hasMultiple),
            ),
          );
        })}
      </aside>

      {/* Main Multi-Column Bookmark Grid */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header
          style={{ borderColor: 'var(--bsb-border)' }}
          className="px-6 py-3.5 border-b flex flex-wrap items-center justify-between gap-3 shrink-0"
        >
          <div
            style={{ backgroundColor: 'var(--bsb-surface-solid)', borderColor: 'var(--bsb-border-strong)' }}
            className="bsb-input flex items-center gap-2 h-9 px-3 rounded-xl border w-full max-w-[380px]"
          >
            <Search size={15} className="text-[var(--bsb-muted)] shrink-0" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={dict.searchPlaceholder}
              className="w-full bg-transparent text-[13px] outline-none placeholder:text-[var(--bsb-muted)]"
            />
            {query.length > 0 ? (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="bsb-btn text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] cursor-pointer"
              >
                <X size={14} />
              </button>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            {isFirefox ? (
              <button
                type="button"
                disabled={fetchingIcons}
                onClick={handleRefreshFirefoxFavicons}
                style={{ borderColor: 'var(--bsb-border-strong)', backgroundColor: 'var(--bsb-surface-solid)' }}
                className="bsb-btn h-8 px-2.5 rounded-lg border text-[12px] inline-flex items-center gap-1.5 cursor-pointer hover:border-[var(--bsb-accent)] disabled:opacity-50"
              >
                <RefreshCw size={13} className={fetchingIcons ? 'animate-spin' : ''} />
                <span>{dict.refreshIcons}</span>
              </button>
            ) : null}

            <div className="flex items-center gap-1">
              {(['recency', 'visits', 'added', 'native'] as const).map((mode: SortMode) => {
                const active = preferences.sortMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onUpdatePreferences({ sortMode: mode })}
                    style={{
                      backgroundColor: active ? 'var(--bsb-accent-soft)' : 'transparent',
                      borderColor: active ? 'var(--bsb-accent)' : 'var(--bsb-border)',
                      color: active ? 'var(--bsb-accent)' : 'var(--bsb-muted)',
                    }}
                    className="bsb-btn h-8 px-2.5 rounded-lg border text-[12px] font-medium cursor-pointer hover:text-[var(--bsb-fg)]"
                  >
                    {getSortLabel(mode, preferences.locale)}
                  </button>
                );
              })}
            </div>
          </div>
        </header>

        <div
          ref={gridScrollRef}
          style={{ scrollbarGutter: 'stable' }}
          className="bsb-scroll flex-1 overflow-y-auto p-6"
        >
          <div
            key={displayedViewKey}
            data-bsb-motion="view"
            data-bsb-state={viewMotionState}
            className="bsb-motion"
          >
            {displayedView.isSearch ? (
              searchResults.length === 0 ? (
                <div className="py-16 text-center text-sm text-[var(--bsb-muted)]">{dict.noSearchResults}</div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
                  {searchResults.map(({ entry }, idx) => {
                    const mask = privacy.masks[entry.bookmark.canonicalUrl];
                    const displayTitle = mask ? mask.aliasTitle : entry.bookmark.title;
                    const isRenamingThis =
                      inlineRename?.kind === 'privacy' && inlineRename.id === entry.bookmark.id;
                    const visits = getTotalVisits(stats[entry.bookmark.canonicalUrl]);
                    const exiting = exitingIds.has(entry.bookmark.id);
                    return (
                      <div
                        key={entry.bookmark.id}
                        data-bsb-motion="card"
                        data-bsb-state={exiting ? 'exiting' : 'entering'}
                        style={getStaggerStyle(idx)}
                        className="bsb-motion bsb-library-card group min-h-[88px] h-full rounded-xl border p-3 flex items-start gap-2.5"
                      >
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={(e) => {
                            if (isRenamingThis) {
                              return;
                            }
                            openBookmark(entry.bookmark, e.ctrlKey || e.metaKey);
                          }}
                          className="flex-1 min-w-0 flex items-start gap-2.5 text-left cursor-pointer"
                        >
                          <div className="mt-0.5">
                            <BookmarkIcon
                              url={entry.bookmark.url}
                              title={displayTitle}
                              cachedFavicons={favicons}
                              isFirefox={isFirefox}
                              size={18}
                              privacyMask={mask}
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            {isRenamingThis && inlineRename ? (
                              <input
                                ref={renameInputRef}
                                type="text"
                                value={inlineRename.value}
                                onClick={(e) => e.stopPropagation()}
                                onMouseDown={(e) => e.stopPropagation()}
                                onChange={(e) => setInlineRename({ ...inlineRename, value: e.target.value })}
                                onBlur={() => {
                                  commitInlineRename().catch(() => undefined);
                                }}
                                onKeyDown={(e) => {
                                  e.stopPropagation();
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    commitInlineRename().catch(() => undefined);
                                    return;
                                  }
                                  if (e.key === 'Escape') {
                                    e.preventDefault();
                                    cancelInlineRename();
                                  }
                                }}
                                style={{
                                  backgroundColor: 'var(--bsb-surface-subtle)',
                                  borderColor: 'var(--bsb-accent)',
                                }}
                                className="w-full h-6 px-1.5 rounded border text-[13px] font-medium text-[var(--bsb-fg)] outline-none"
                              />
                            ) : (
                              <div className="truncate text-[13px] font-medium">{displayTitle}</div>
                            )}
                            <div className="truncate text-[11px] text-[var(--bsb-muted)] mt-0.5">{entry.folderLabel}</div>
                            <div className="flex items-center gap-2 mt-1 text-[11px] text-[var(--bsb-muted)] tabular-nums">
                              <span>{formatDate(entry.bookmark.dateAdded)}</span>
                              {visits > 0 ? (
                                <span className="text-[var(--bsb-accent)] font-medium">{dict.visitsCount(visits)}</span>
                              ) : null}
                            </div>
                          </div>
                        </div>
                        <div className="opacity-0 group-hover:opacity-100 flex items-center gap-0.5 transition-opacity shrink-0">
                          <button
                            type="button"
                            title={mask ? dict.ctxUnmarkPrivacy : dict.ctxMarkPrivacy}
                            onClick={() => {
                              handleTogglePrivacy(entry.bookmark).catch(() => undefined);
                            }}
                            className="bsb-btn p-1 rounded-md text-[var(--bsb-muted)] hover:text-[var(--bsb-accent)] hover:bg-[var(--bsb-accent-soft)] cursor-pointer"
                          >
                            {mask ? <Eye size={13} /> : <EyeOff size={13} />}
                          </button>
                          <button
                            type="button"
                            title={mask ? dict.ctxRenamePrivacy : dict.ctxEdit}
                            onClick={() => {
                              if (mask) {
                                setInlineRename({
                                  kind: 'privacy',
                                  id: entry.bookmark.id,
                                  canonicalUrl: entry.bookmark.canonicalUrl,
                                  value: mask.aliasTitle,
                                });
                                return;
                              }
                              setEditing({
                                id: entry.bookmark.id,
                                title: entry.bookmark.title,
                                url: entry.bookmark.url,
                              });
                            }}
                            className="bsb-btn p-1 rounded-md text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] hover:bg-[var(--bsb-surface-hover)] cursor-pointer"
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            type="button"
                            title={dict.ctxDelete}
                            onClick={() => setDeleteConfirm({ kind: 'bookmark', bookmark: entry.bookmark })}
                            className="bsb-btn p-1 rounded-md text-[var(--bsb-muted)] hover:text-[var(--bsb-danger)] hover:bg-[var(--bsb-danger-soft)] cursor-pointer"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            ) : sortedNodes.length === 0 ? (
              <div className="py-16 text-center text-sm text-[var(--bsb-muted)]">{dict.emptyFolder}</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
                {sortedNodes.map((node: BookmarkTreeNode, idx: number) => {
                  const isDragging = dragItem?.id === node.id;
                  const isRenamingThis = inlineRename?.id === node.id;
                  const dropClass = getCardDropClass(node.id);

                  if (node.kind === 'folder') {
                    const previewItems = sortFolderChildren(
                      node.children,
                      displayedView.sortMode,
                      stats,
                    ).slice(0, 2);
                    const isRenamingGridFolder =
                      isRenamingThis &&
                      inlineRename?.kind === 'folder' &&
                      inlineRename.source !== 'tree';
                    const exitingFolder = exitingIds.has(node.id);

                    return (
                      <div
                        key={node.id}
                        role="button"
                        tabIndex={0}
                        data-bsb-motion="card"
                        data-bsb-state={exitingFolder ? 'exiting' : 'entering'}
                        draggable={!isRenamingGridFolder}
                        onDragStart={(e) => {
                          e.stopPropagation();
                          e.dataTransfer.setData('text/plain', node.id);
                          e.dataTransfer.effectAllowed = 'move';
                          startDrag({ id: node.id, kind: 'folder', parentId: node.parentId });
                        }}
                        onDragOver={(e) => handleGridDragOver(node, e)}
                        onDrop={(e) => {
                          handleGridDrop(node, e).catch(() => undefined);
                        }}
                        onDragEnd={clearDragState}
                        onClick={() => {
                          if (isRenamingGridFolder) {
                            return;
                          }
                          setSelectedFolderId(node.id);
                        }}
                        style={getStaggerStyle(idx)}
                        className={`bsb-motion bsb-library-folder group min-h-[88px] h-full rounded-xl border p-3 flex flex-col justify-between text-left cursor-pointer ${
                          isDragging ? 'bsb-dragging' : ''
                        } ${dropClass}`}
                      >
                        <div className="flex items-center justify-between gap-2 min-w-0 h-6">
                          <span className="flex items-center gap-2 min-w-0 flex-1">
                            <FolderIcon size={16} className="shrink-0 text-[var(--bsb-accent)]" />
                            {isRenamingGridFolder && inlineRename ? (
                              <input
                                ref={renameInputRef}
                                type="text"
                                value={inlineRename.value}
                                onClick={(e) => e.stopPropagation()}
                                onMouseDown={(e) => e.stopPropagation()}
                                onChange={(e) => setInlineRename({ ...inlineRename, value: e.target.value })}
                                onBlur={() => {
                                  commitInlineRename().catch(() => undefined);
                                }}
                                onKeyDown={(e) => {
                                  e.stopPropagation();
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    commitInlineRename().catch(() => undefined);
                                    return;
                                  }
                                  if (e.key === 'Escape') {
                                    e.preventDefault();
                                    cancelInlineRename();
                                  }
                                }}
                                style={{
                                  backgroundColor: 'var(--bsb-surface-solid)',
                                  borderColor: 'var(--bsb-accent)',
                                }}
                                className="w-full min-w-0 h-6 px-1.5 rounded border text-[13px] font-medium text-[var(--bsb-fg)] outline-none"
                              />
                            ) : (
                              <span className="truncate text-[13px] font-medium">{node.title}</span>
                            )}
                          </span>
                          {!isRenamingGridFolder ? (
                            <>
                              <span className="text-[11px] text-[var(--bsb-muted)] tabular-nums shrink-0 group-hover:hidden group-focus-within:hidden">
                                {dict.itemsCount(node.children.length)}
                              </span>
                              <div className="hidden group-hover:flex group-focus-within:flex items-center gap-0.5 shrink-0">
                                <button
                                  type="button"
                                  title={dict.ctxRenameFolder}
                                  onMouseDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setInlineRename({
                                      kind: 'folder',
                                      id: node.id,
                                      source: 'grid',
                                      value: node.title,
                                    });
                                  }}
                                  className="bsb-btn p-1 rounded-md text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] hover:bg-[var(--bsb-surface-solid)] cursor-pointer"
                                >
                                  <Pencil size={13} />
                                </button>
                                <button
                                  type="button"
                                  title={dict.ctxDeleteFolder}
                                  onMouseDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setDeleteConfirm({ kind: 'folder', folder: node });
                                  }}
                                  className="bsb-btn p-1 rounded-md text-[var(--bsb-muted)] hover:text-[var(--bsb-danger)] hover:bg-[var(--bsb-danger-soft)] cursor-pointer"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </>
                          ) : null}
                        </div>

                        {/* Fixed 2-row weakened preview matching current SortMode */}
                        <div className="mt-2 space-y-1 min-h-[34px] flex flex-col justify-start">
                          {previewItems.map((child) => {
                            if (child.kind === 'folder') {
                              return (
                                <div
                                  key={child.id}
                                  className="flex items-center gap-1.5 min-w-0 h-[15px] text-[11px] text-[var(--bsb-muted)] opacity-65"
                                >
                                  <FolderIcon size={11} className="shrink-0 opacity-85" />
                                  <span className="bsb-fade-tail flex-1 min-w-0 leading-[15px]">
                                    {child.title}
                                  </span>
                                </div>
                              );
                            }
                            const childMask = privacy.masks[child.canonicalUrl];
                            const childTitle = childMask ? childMask.aliasTitle : child.title;
                            return (
                              <div
                                key={child.id}
                                className="flex items-center gap-1.5 min-w-0 h-[15px] text-[11px] text-[var(--bsb-muted)] opacity-65"
                              >
                                <span className="opacity-85 inline-flex shrink-0">
                                  <BookmarkIcon
                                    url={child.url}
                                    title={childTitle}
                                    cachedFavicons={favicons}
                                    isFirefox={isFirefox}
                                    size={11}
                                    privacyMask={childMask}
                                  />
                                </span>
                                <span className="bsb-fade-tail flex-1 min-w-0 leading-[15px]">
                                  {childTitle}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  }

                  const mask = privacy.masks[node.canonicalUrl];
                  const displayTitle = mask ? mask.aliasTitle : node.title;
                  const visits = getTotalVisits(stats[node.canonicalUrl]);
                  const exiting = exitingIds.has(node.id);
                  return (
                    <div
                      key={node.id}
                      data-bsb-motion="card"
                      data-bsb-state={exiting ? 'exiting' : 'entering'}
                      draggable={!isRenamingThis}
                      onDragStart={(e) => {
                        e.stopPropagation();
                        e.dataTransfer.setData('text/plain', node.id);
                        e.dataTransfer.effectAllowed = 'move';
                        startDrag({ id: node.id, kind: 'bookmark', parentId: node.parentId });
                      }}
                      onDragOver={(e) => handleGridDragOver(node, e)}
                      onDrop={(e) => {
                        handleGridDrop(node, e).catch(() => undefined);
                      }}
                      onDragEnd={clearDragState}
                      style={getStaggerStyle(idx)}
                      className={`bsb-motion bsb-library-card group min-h-[88px] h-full rounded-xl border p-3 flex items-start gap-2.5 ${
                        isDragging ? 'bsb-dragging' : ''
                      } ${dropClass}`}
                    >
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={(e) => {
                          if (isRenamingThis) {
                            return;
                          }
                          openBookmark(node, e.ctrlKey || e.metaKey);
                        }}
                        className="flex-1 min-w-0 flex items-start gap-2.5 text-left cursor-pointer"
                      >
                        <div className="mt-0.5">
                          <BookmarkIcon
                            url={node.url}
                            title={displayTitle}
                            cachedFavicons={favicons}
                            isFirefox={isFirefox}
                            size={18}
                            privacyMask={mask}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          {isRenamingThis && inlineRename?.kind === 'privacy' ? (
                            <input
                              ref={renameInputRef}
                              type="text"
                              value={inlineRename.value}
                              onClick={(e) => e.stopPropagation()}
                              onMouseDown={(e) => e.stopPropagation()}
                              onChange={(e) => setInlineRename({ ...inlineRename, value: e.target.value })}
                              onBlur={() => {
                                commitInlineRename().catch(() => undefined);
                              }}
                              onKeyDown={(e) => {
                                e.stopPropagation();
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  commitInlineRename().catch(() => undefined);
                                  return;
                                }
                                if (e.key === 'Escape') {
                                  e.preventDefault();
                                  cancelInlineRename();
                                }
                              }}
                              style={{
                                backgroundColor: 'var(--bsb-surface-subtle)',
                                borderColor: 'var(--bsb-accent)',
                              }}
                              className="w-full h-6 px-1.5 rounded border text-[13px] font-medium text-[var(--bsb-fg)] outline-none"
                            />
                          ) : (
                            <div className="truncate text-[13px] font-medium">{displayTitle}</div>
                          )}
                          <div className="truncate text-[11px] font-mono text-[var(--bsb-muted)] mt-0.5">
                            {mask ? (
                              <span className="font-sans opacity-60">{dict.privacyMaskedUrlPlaceholder}</span>
                            ) : (
                              node.url
                            )}
                          </div>
                          <div className="flex items-center gap-2 mt-1 text-[11px] text-[var(--bsb-muted)] tabular-nums">
                            <span>{formatDate(node.dateAdded)}</span>
                            {visits > 0 ? (
                              <span className="text-[var(--bsb-accent)] font-medium">{dict.visitsCount(visits)}</span>
                            ) : null}
                          </div>
                        </div>
                      </div>
                      <div className="opacity-0 group-hover:opacity-100 flex items-center gap-0.5 transition-opacity shrink-0">
                        <button
                          type="button"
                          title={mask ? dict.ctxUnmarkPrivacy : dict.ctxMarkPrivacy}
                          onClick={() => {
                            handleTogglePrivacy(node).catch(() => undefined);
                          }}
                          className="bsb-btn p-1 rounded-md text-[var(--bsb-muted)] hover:text-[var(--bsb-accent)] hover:bg-[var(--bsb-accent-soft)] cursor-pointer"
                        >
                          {mask ? <Eye size={13} /> : <EyeOff size={13} />}
                        </button>
                        <button
                          type="button"
                          title={mask ? dict.ctxRenamePrivacy : dict.ctxEdit}
                          onClick={() => {
                            if (mask) {
                              setInlineRename({
                                kind: 'privacy',
                                id: node.id,
                                canonicalUrl: node.canonicalUrl,
                                value: mask.aliasTitle,
                              });
                              return;
                            }
                            setEditing({ id: node.id, title: node.title, url: node.url });
                          }}
                          className="bsb-btn p-1 rounded-md text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] hover:bg-[var(--bsb-surface-hover)] cursor-pointer"
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          type="button"
                          title={dict.ctxDelete}
                          onClick={() => setDeleteConfirm({ kind: 'bookmark', bookmark: node })}
                          className="bsb-btn p-1 rounded-md text-[var(--bsb-muted)] hover:text-[var(--bsb-danger)] hover:bg-[var(--bsb-danger-soft)] cursor-pointer"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Presence-Animated Edit Modal */}
      {editPresence.mounted && retainedEditing ? (
        <div
          data-bsb-motion="backdrop"
          data-bsb-state={editPresence.state}
          className="bsb-motion fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs"
          onClick={() => setEditing(null)}
        >
          <form
            data-bsb-motion="modal"
            data-bsb-state={editPresence.state}
            onSubmit={handleSaveEdit}
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: 'var(--bsb-surface-solid)',
              borderColor: 'var(--bsb-border-strong)',
              boxShadow: 'var(--bsb-shadow)',
            }}
            className="bsb-motion w-[420px] rounded-2xl border p-5 space-y-3.5"
          >
            <div className="font-semibold text-[15px]">{dict.editBookmarkTitle}</div>
            <label className="block space-y-1 text-[12px]">
              <span className="text-[var(--bsb-muted)]">{dict.fieldTitle}</span>
              <input
                type="text"
                required
                value={retainedEditing.title}
                onChange={(e) => setEditing({ ...retainedEditing, title: e.target.value })}
                style={{ backgroundColor: 'var(--bsb-surface-subtle)', borderColor: 'var(--bsb-border-strong)' }}
                className="bsb-input w-full h-9 px-3 rounded-lg border outline-none"
              />
            </label>
            <label className="block space-y-1 text-[12px]">
              <span className="text-[var(--bsb-muted)]">{dict.fieldUrl}</span>
              <input
                type="url"
                required
                value={retainedEditing.url}
                onChange={(e) => setEditing({ ...retainedEditing, url: e.target.value })}
                style={{ backgroundColor: 'var(--bsb-surface-subtle)', borderColor: 'var(--bsb-border-strong)' }}
                className="bsb-input w-full h-9 px-3 rounded-lg border font-mono text-[12px] outline-none"
              />
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditing(null)}
                style={{ borderColor: 'var(--bsb-border-strong)' }}
                className="bsb-btn px-3.5 py-1.5 rounded-lg border text-[12.5px] text-[var(--bsb-muted)] cursor-pointer"
              >
                {dict.cancel}
              </button>
              <button
                type="submit"
                style={{ backgroundColor: 'var(--bsb-accent)', color: 'var(--bsb-accent-fg)' }}
                className="bsb-btn px-4 py-1.5 rounded-lg text-[12.5px] font-medium cursor-pointer"
              >
                {dict.save}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Privacy Password / System PIN Modal */}
      <PrivacyAuthModal
        open={privacyModal !== null}
        mode={privacyModal?.mode ?? 'verify-unmask'}
        locale={preferences.locale}
        webAuthnBound={privacy.webAuthnBound && platformPinAvailable}
        showBindPinOption={platformPinAvailable}
        onSetupPassword={handleSetupPrivacyPassword}
        onVerifyPassword={handleVerifyPrivacyPassword}
        onTriggerSystemPin={handleTriggerSystemPin}
        onClose={() => setPrivacyModal(null)}
      />

      {/* Delete Confirmation Modal */}
      <DeleteConfirmModal
        target={deleteConfirmTarget}
        locale={preferences.locale}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteConfirm(null)}
      />
    </div>
  );
}
