import { ChevronLeft, ChevronRight, Folder as FolderIcon } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sortFolderChildren } from '../domain/sorting';
import { getTotalVisits } from '../domain/stats';
import type {
  Bookmark,
  CanonicalUrl,
  LocaleMode,
  PrivacyMaskEntry,
  RootSlot,
  SortMode,
  TopBarFolderChildrenResponse,
  TopBarFolderSummary,
  TopBarStripItem,
  UrlStats,
} from '../domain/types';
import { getDict, getSortLabel } from '../i18n';
import { BookmarkIcon } from './BookmarkIcon';
import { type PresenceState, usePresence, useRetainedValue } from './motion/Presence';
import { attachSmoothHorizontalWheel } from './smooth-wheel';

export const COLUMN_WIDTH = 240;
const ROW_HEIGHT = 44;
const ROW_GAP = 6;
const MIN_FLIP_WIDTH = 260;
const VIEWPORT_MARGIN = 12;
const PANEL_CHROME_HEIGHT = 44;
const DRAG_SPRING_OPEN_MS = 450;

function formatCompactDate(ts: number): string {
  const date = new Date(ts);
  const yy = String(date.getFullYear()).slice(-2);
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export interface FolderTargetMeta {
  readonly id: string;
  readonly folderIds: readonly string[];
  readonly rootSlot: RootSlot;
  readonly title: string;
}

export interface InlineRenameState {
  readonly kind: 'privacy' | 'folder';
  readonly id: string;
  readonly canonicalUrl?: CanonicalUrl;
  readonly source?: 'grid' | 'tree';
  readonly value: string;
}

export interface DragPayload {
  readonly id: string;
  readonly kind: 'bookmark' | 'folder';
  readonly parentId: string;
}

export interface DropHintState {
  readonly targetId: string;
  readonly zone: 'before' | 'after' | 'center';
  readonly axis: 'x' | 'y';
}

export function resolveDropZone(
  ratio: number,
  dragKind: 'bookmark' | 'folder',
  targetKind: 'bookmark' | 'folder',
): 'before' | 'after' | 'center' {
  const supportsCenter = targetKind === 'folder' || dragKind === 'bookmark';
  if (!supportsCenter) {
    return ratio < 0.5 ? 'before' : 'after';
  }
  if (ratio < 0.25) {
    return 'before';
  }
  if (ratio > 0.75) {
    return 'after';
  }
  return 'center';
}

export interface FolderPanelProps {
  readonly folder: FolderTargetMeta;
  readonly depth: number;
  readonly revision: number;
  readonly anchorRect: { readonly top: number; readonly left: number; readonly right: number; readonly bottom: number };
  readonly topBarBottom: number;
  readonly sortMode: SortMode;
  readonly liveStats: Record<CanonicalUrl, UrlStats>;
  readonly favicons: Record<string, string>;
  readonly privacyMasks: Record<CanonicalUrl, PrivacyMaskEntry>;
  readonly isFirefox: boolean;
  readonly locale: LocaleMode;
  readonly activeKeyboardDepth: number;
  readonly inlineRename: InlineRenameState | null;
  readonly dragItem: DragPayload | null;
  readonly getDragItem: () => DragPayload | null;
  readonly dropHint: DropHintState | null;
  readonly loadFolderChildren: (
    folderIds: readonly string[],
    rootSlot: RootSlot,
  ) => Promise<TopBarFolderChildrenResponse>;
  readonly getCachedFolderChildren: (
    folderIds: readonly string[],
  ) => TopBarFolderChildrenResponse | undefined;
  readonly onFocusDepthChange: (depth: number) => void;
  readonly onOpenBookmark: (bookmark: Bookmark, disposition: 'new-tab' | 'background-tab' | 'current-tab') => void;
  readonly onContextMenuBookmark: (bookmark: Bookmark, clientX: number, clientY: number) => void;
  readonly onContextMenuFolder: (folder: TopBarFolderSummary, clientX: number, clientY: number) => void;
  readonly onChangeInlineRename: (value: string) => void;
  readonly onCommitInlineRename: () => void;
  readonly onCancelInlineRename: () => void;
  readonly onStartDrag: (payload: DragPayload) => void;
  readonly onUpdateDropHint: (hint: DropHintState | null) => void;
  readonly onDropOnNode: (
    targetNode: TopBarStripItem,
    zone: 'before' | 'after' | 'center',
    inFolderPanel: boolean,
  ) => void;
  readonly onEndDrag: () => void;
  readonly onCloseSelf: () => void;
  readonly onPanelMouseEnter?: () => void;
  readonly motionState?: PresenceState;
}

interface ActiveSubfolderState {
  readonly folder: FolderTargetMeta;
  readonly rect: { readonly top: number; readonly left: number; readonly right: number; readonly bottom: number };
}

export function FolderPanel({
  folder,
  depth,
  revision,
  anchorRect,
  topBarBottom,
  sortMode,
  liveStats,
  favicons,
  privacyMasks,
  isFirefox,
  locale,
  activeKeyboardDepth,
  inlineRename,
  dragItem,
  getDragItem,
  dropHint,
  loadFolderChildren,
  getCachedFolderChildren,
  onFocusDepthChange,
  onOpenBookmark,
  onContextMenuBookmark,
  onContextMenuFolder,
  onChangeInlineRename,
  onCommitInlineRename,
  onCancelInlineRename,
  onStartDrag,
  onUpdateDropHint,
  onDropOnNode,
  onEndDrag,
  onCloseSelf,
  onPanelMouseEnter,
  motionState = 'entering',
}: FolderPanelProps) {
  const dict = getDict(locale);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const lastFocusedRenameKeyRef = useRef<string | null>(null);
  const springOpenTimerRef = useRef<number | null>(null);
  const springOpenTargetIdRef = useRef<string | null>(null);
  const prevFolderIdRef = useRef<string>(folder.id);

  const initialCached = getCachedFolderChildren(folder.folderIds);
  const [loadedItems, setLoadedItems] = useState<readonly TopBarStripItem[] | null>(
    () => initialCached?.items ?? null,
  );
  // Freeze sorted order for this panel open session so middle-clicking never shifts items under cursor.
  const [frozenStats, setFrozenStats] = useState<Record<CanonicalUrl, UrlStats>>(() => ({
    ...liveStats,
    ...(initialCached?.stats ?? {}),
  }));
  const [activeSub, setActiveSub] = useState<ActiveSubfolderState | null>(null);
  const subPresence = usePresence(activeSub !== null, 130);
  const retainedSub = useRetainedValue(activeSub, subPresence.mounted);
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);
  const [scrollEdges, setScrollEdges] = useState({ left: false, right: false });
  const [viewport, setViewport] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));

  const folderIdsKey = folder.folderIds.join(',');

  const clearSpringOpenTimer = useCallback(() => {
    if (springOpenTimerRef.current !== null) {
      window.clearTimeout(springOpenTimerRef.current);
      springOpenTimerRef.current = null;
    }
    springOpenTargetIdRef.current = null;
  }, []);

  useEffect(() => {
    return () => clearSpringOpenTimer();
  }, [clearSpringOpenTimer]);

  useEffect(() => {
    if (!dragItem) {
      clearSpringOpenTimer();
    }
  }, [clearSpringOpenTimer, dragItem]);

  useEffect(() => {
    const folderChanged = prevFolderIdRef.current !== folder.id;
    prevFolderIdRef.current = folder.id;
    if (folderChanged) {
      setActiveSub(null);
      setFocusedIndex(-1);
    }

    const cached = getCachedFolderChildren(folder.folderIds);
    if (cached) {
      setLoadedItems(cached.items);
      setFrozenStats((prev) => ({ ...prev, ...cached.stats }));
      return;
    }

    let cancelled = false;
    if (folderChanged) {
      setLoadedItems(null);
    }
    loadFolderChildren(folder.folderIds, folder.rootSlot)
      .then((res) => {
        if (cancelled) {
          return;
        }
        setFrozenStats((prev) => ({ ...prev, ...res.stats }));
        setLoadedItems(res.items);
      })
      .catch(() => {
        if (!cancelled) {
          setLoadedItems([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    folder.folderIds,
    folder.id,
    folder.rootSlot,
    folderIdsKey,
    revision,
    getCachedFolderChildren,
    loadFolderChildren,
  ]);

  const sortedItems = useMemo(
    () => (loadedItems ? sortFolderChildren(loadedItems, sortMode, frozenStats) : []),
    [loadedItems, sortMode, frozenStats],
  );

  // Keep open subfolder flyout in sync if it was deleted, moved, or renamed during a refresh.
  useEffect(() => {
    if (!activeSub || !loadedItems) {
      return;
    }
    const matched = loadedItems.find(
      (item): item is TopBarFolderSummary => item.kind === 'folder' && item.id === activeSub.folder.id,
    );
    if (!matched) {
      setActiveSub(null);
      return;
    }
    if (matched.title !== activeSub.folder.title) {
      setActiveSub((prev) =>
        prev && prev.folder.id === matched.id
          ? { ...prev, folder: { ...prev.folder, title: matched.title } }
          : prev,
      );
    }
  }, [activeSub, loadedItems]);

  // Auto-focus and select text once when inline rename activates for an item inside this panel.
  useEffect(() => {
    if (!inlineRename) {
      lastFocusedRenameKeyRef.current = null;
      return;
    }
    const renameKey = `${inlineRename.kind}:${inlineRename.id}`;
    if (lastFocusedRenameKeyRef.current === renameKey) {
      return;
    }
    const inThisPanel = sortedItems.some((item) => item.id === inlineRename.id);
    if (!inThisPanel) {
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      const input = renameInputRef.current;
      if (input) {
        lastFocusedRenameKeyRef.current = renameKey;
        input.focus({ preventScroll: true });
        input.select();
        input.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [inlineRename?.id, inlineRename?.kind, sortedItems]);

  useEffect(() => {
    const onResize = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const displayCount = loadedItems ? sortedItems.length : 1;
  const availableHeight = Math.max(220, viewport.height - topBarBottom - 20);
  const maxBodyHeight = Math.max(160, availableHeight - PANEL_CHROME_HEIGHT);
  const rowsPerColumn = Math.max(4, Math.floor((maxBodyHeight + ROW_GAP) / (ROW_HEIGHT + ROW_GAP)));
  const totalColumns = Math.max(1, Math.ceil(displayCount / rowsPerColumn));
  const idealWidth = totalColumns * COLUMN_WIDTH + Math.max(0, totalColumns - 1) * ROW_GAP + 24;
  const actualRows = Math.min(rowsPerColumn, Math.max(1, displayCount));
  const bodyHeight = actualRows * ROW_HEIGHT + Math.max(0, actualRows - 1) * ROW_GAP + 18;
  const panelHeight = Math.min(availableHeight, bodyHeight + PANEL_CHROME_HEIGHT);

  const position = useMemo(() => {
    if (depth === 0) {
      const maxWidth = viewport.width - VIEWPORT_MARGIN * 2;
      const width = Math.min(idealWidth, maxWidth);
      const rawLeft = anchorRect.left;
      const clampedLeft = Math.max(VIEWPORT_MARGIN, Math.min(rawLeft, viewport.width - width - VIEWPORT_MARGIN));
      const anchorCenterX = (anchorRect.left + anchorRect.right) / 2;
      const originX = Math.max(24, Math.min(width - 24, anchorCenterX - clampedLeft));
      return {
        top: topBarBottom,
        left: clampedLeft,
        maxWidth,
        width,
        expandLeft: false,
        transformOrigin: `${Math.round(originX)}px top`,
      };
    }

    const rightSpace = viewport.width - anchorRect.right - VIEWPORT_MARGIN - 6;
    const leftSpace = anchorRect.left - VIEWPORT_MARGIN - 6;
    const expandLeft = rightSpace < MIN_FLIP_WIDTH && leftSpace > rightSpace;
    const maxWidth = Math.max(MIN_FLIP_WIDTH, expandLeft ? leftSpace : rightSpace);
    const width = Math.min(idealWidth, maxWidth);
    const left = expandLeft
      ? Math.max(VIEWPORT_MARGIN, anchorRect.left - width - 4)
      : Math.min(anchorRect.right + 4, viewport.width - width - VIEWPORT_MARGIN);

    const maxTop = viewport.height - panelHeight - 16;
    const top = Math.max(topBarBottom, Math.min(anchorRect.top - 4, maxTop));

    return {
      top,
      left,
      maxWidth,
      width,
      expandLeft,
      transformOrigin: expandLeft ? 'right top' : 'left top',
    };
  }, [anchorRect, depth, idealWidth, panelHeight, topBarBottom, viewport]);

  // Track horizontal scroll overflow edges for subtle fade & scroll affordance arrows.
  const updateScrollEdges = useCallback(() => {
    const el = scrollRef.current;
    if (!el) {
      setScrollEdges({ left: false, right: false });
      return;
    }
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const nextLeft = el.scrollLeft > 4;
    const nextRight = maxScroll - el.scrollLeft > 4;
    setScrollEdges((prev) =>
      prev.left === nextLeft && prev.right === nextRight ? prev : { left: nextLeft, right: nextRight },
    );
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) {
      return;
    }
    updateScrollEdges();
    const onScroll = () => updateScrollEdges();
    el.addEventListener('scroll', onScroll, { passive: true });
    const observer = new ResizeObserver(updateScrollEdges);
    observer.observe(el);
    return () => {
      el.removeEventListener('scroll', onScroll);
      observer.disconnect();
    };
  }, [loadedItems, position.width, sortedItems.length, updateScrollEdges]);

  // Non-passive wheel lock + smooth horizontal column scrolling across the entire panel.
  useEffect(() => {
    const panelEl = panelRef.current;
    if (!panelEl) {
      return;
    }
    return attachSmoothHorizontalWheel(panelEl, {
      getScrollElement: () => scrollRef.current,
    });
  }, []);

  // Ensure keyboard-focused item scrolls into horizontal view automatically.
  useEffect(() => {
    if (activeKeyboardDepth !== depth || focusedIndex < 0) {
      return;
    }
    const target = sortedItems[focusedIndex];
    if (!target) {
      return;
    }
    const el = scrollRef.current?.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(target.id)}"]`);
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeKeyboardDepth, depth, focusedIndex, sortedItems]);

  const openSubfolder = useCallback(
    (sub: TopBarFolderSummary, targetEl: HTMLElement) => {
      const domRect = targetEl.getBoundingClientRect();
      setActiveSub({
        folder: {
          id: sub.id,
          folderIds: [sub.id],
          rootSlot: sub.rootSlot,
          title: sub.title,
        },
        rect: {
          top: domRect.top,
          left: domRect.left,
          right: domRect.right,
          bottom: domRect.bottom,
        },
      });
      onFocusDepthChange(depth + 1);
    },
    [depth, onFocusDepthChange],
  );

  const toggleSubfolder = useCallback(
    (sub: TopBarFolderSummary, targetEl: HTMLElement) => {
      if (activeSub && activeSub.folder.id === sub.id) {
        setActiveSub(null);
        onFocusDepthChange(depth);
        return;
      }
      openSubfolder(sub, targetEl);
    },
    [activeSub, depth, onFocusDepthChange, openSubfolder],
  );

  useEffect(() => {
    if (activeKeyboardDepth !== depth || inlineRename !== null) {
      return;
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (sortedItems.length === 0) {
        if (e.key === 'ArrowLeft' || e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onCloseSelf();
        }
        return;
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        setFocusedIndex((prev) => (prev < 0 ? 0 : Math.min(sortedItems.length - 1, prev + 1)));
        return;
      }

      if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setFocusedIndex((prev) => (prev <= 0 ? 0 : prev - 1));
        return;
      }

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        const current = focusedIndex >= 0 ? sortedItems[focusedIndex] : undefined;
        if (current && current.kind === 'folder') {
          const btn = scrollRef.current?.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(current.id)}"]`);
          if (btn) {
            toggleSubfolder(current, btn);
            return;
          }
        }
        setFocusedIndex((prev) => (prev < 0 ? 0 : Math.min(sortedItems.length - 1, prev + rowsPerColumn)));
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        if (focusedIndex >= rowsPerColumn) {
          setFocusedIndex((prev) => prev - rowsPerColumn);
          return;
        }
        onCloseSelf();
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (activeSub) {
          setActiveSub(null);
          onFocusDepthChange(depth);
          return;
        }
        onCloseSelf();
        return;
      }

      if (e.key === 'Enter' && focusedIndex >= 0) {
        const current = sortedItems[focusedIndex];
        if (!current) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        if (current.kind === 'folder') {
          const btn = scrollRef.current?.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(current.id)}"]`);
          if (btn) {
            toggleSubfolder(current, btn);
          }
          return;
        }
        const disposition = e.ctrlKey || e.metaKey || e.shiftKey ? 'background-tab' : 'new-tab';
        onOpenBookmark(current, disposition);
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    activeKeyboardDepth,
    activeSub,
    depth,
    focusedIndex,
    inlineRename,
    onCloseSelf,
    onFocusDepthChange,
    onOpenBookmark,
    rowsPerColumn,
    sortedItems,
    toggleSubfolder,
  ]);

  const handleBookmarkClick = (bookmark: Bookmark, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const disposition = e.ctrlKey || e.metaKey ? 'background-tab' : 'new-tab';
    onOpenBookmark(bookmark, disposition);
  };

  const handleBookmarkAuxClick = (bookmark: Bookmark, e: React.MouseEvent) => {
    if (e.button !== 1) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    onOpenBookmark(bookmark, 'background-tab');
  };

  const scrollByColumn = (direction: -1 | 1) => {
    const el = scrollRef.current;
    if (!el) {
      return;
    }
    el.scrollBy({
      left: direction * (COLUMN_WIDTH + ROW_GAP),
      behavior: 'smooth',
    });
  };

  const handleItemDragOver = (node: TopBarStripItem, e: React.DragEvent<HTMLElement>) => {
    const activeDrag = getDragItem();
    if (!activeDrag || activeDrag.id === node.id) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';

    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientY - rect.top) / Math.max(1, rect.height);
    const zone = resolveDropZone(ratio, activeDrag.kind, node.kind);
    onUpdateDropHint({ targetId: node.id, zone, axis: 'y' });

    if (node.kind === 'folder' && zone === 'center') {
      if (springOpenTargetIdRef.current !== node.id) {
        clearSpringOpenTimer();
        springOpenTargetIdRef.current = node.id;
        const targetEl = e.currentTarget;
        springOpenTimerRef.current = window.setTimeout(() => {
          springOpenTimerRef.current = null;
          openSubfolder(node, targetEl);
        }, DRAG_SPRING_OPEN_MS);
      }
      return;
    }
    if (springOpenTargetIdRef.current === node.id) {
      clearSpringOpenTimer();
    }
  };

  const handleItemDrop = (node: TopBarStripItem, e: React.DragEvent<HTMLElement>) => {
    const activeDrag = getDragItem();
    if (!activeDrag || activeDrag.id === node.id) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    clearSpringOpenTimer();
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientY - rect.top) / Math.max(1, rect.height);
    const zone = resolveDropZone(ratio, activeDrag.kind, node.kind);
    onDropOnNode(node, zone, true);
  };

  const getDropClassName = (nodeId: string): string => {
    if (!dropHint || dropHint.targetId !== nodeId) {
      return '';
    }
    if (dropHint.zone === 'center') {
      return 'bsb-drop-center';
    }
    if (dropHint.zone === 'before') {
      return dropHint.axis === 'y' ? 'bsb-drop-before-y' : 'bsb-drop-before-x';
    }
    return dropHint.axis === 'y' ? 'bsb-drop-after-y' : 'bsb-drop-after-x';
  };

  return (
    <>
      <div
        ref={panelRef}
        role="menu"
        aria-label={folder.title}
        data-bsb-panel="true"
        data-bsb-depth={depth}
        data-bsb-motion={depth === 0 ? 'folder-dropdown' : 'flyout'}
        data-bsb-dir={depth === 0 ? undefined : position.expandLeft ? 'left' : 'right'}
        data-bsb-state={motionState}
        onMouseEnter={onPanelMouseEnter}
        style={{
          position: 'fixed',
          top: position.top,
          left: position.left,
          width: position.width,
          maxWidth: position.maxWidth,
          maxHeight: availableHeight,
          zIndex: 2147483640 + depth * 2,
          backgroundColor: 'var(--bsb-surface)',
          borderColor: 'var(--bsb-border)',
          boxShadow: 'var(--bsb-shadow)',
          backdropFilter: 'blur(18px)',
          transformOrigin: position.transformOrigin,
        }}
        className={`bsb-motion border flex flex-col overflow-hidden select-none ${
          depth === 0 ? 'rounded-b-xl border-t-0' : 'rounded-xl'
        }`}
      >
        <div
          style={{
            borderColor: 'var(--bsb-border)',
            backgroundColor: 'var(--bsb-surface-subtle)',
          }}
          className="flex items-center justify-between gap-3 px-3 py-2 border-b text-[11px] shrink-0"
        >
          <div className="flex items-center gap-1.5 min-w-0 font-semibold text-[var(--bsb-fg)]">
            <FolderIcon size={13} className="shrink-0 text-[var(--bsb-accent)]" />
            <span className="truncate">{folder.title}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0 text-[var(--bsb-muted)] tabular-nums">
            <span>{loadedItems ? dict.itemsCount(sortedItems.length) : '...'}</span>
            <span className="opacity-40">|</span>
            <span>{getSortLabel(sortMode, locale)}</span>
          </div>
        </div>

        {loadedItems === null ? (
          <div className="p-2.5 space-y-1.5">
            <div
              style={{ backgroundColor: 'var(--bsb-surface-subtle)' }}
              className="bsb-shimmer-track h-9 w-full rounded-lg"
            />
          </div>
        ) : sortedItems.length === 0 ? (
          <div
            onDragOver={(e) => {
              if (!getDragItem() || folder.folderIds.length === 0) {
                return;
              }
              e.preventDefault();
              e.stopPropagation();
              e.dataTransfer.dropEffect = 'move';
            }}
            onDrop={(e) => {
              const targetFolderId = folder.folderIds[0];
              if (!getDragItem() || !targetFolderId) {
                return;
              }
              e.preventDefault();
              e.stopPropagation();
              onDropOnNode(
                {
                  kind: 'folder',
                  id: targetFolderId,
                  parentId: '',
                  rootSlot: folder.rootSlot,
                  title: folder.title,
                  dateAdded: 0,
                  index: 0,
                  childCount: 0,
                },
                'center',
                true,
              );
            }}
            className="px-4 py-8 text-center text-xs text-[var(--bsb-muted)]"
          >
            {dict.emptyFolder}
          </div>
        ) : (
          <div className="relative" style={{ height: bodyHeight }}>
            <div
              ref={scrollRef}
              onMouseLeave={() => setFocusedIndex(-1)}
              onDragOver={(e) => {
                if (!getDragItem() || folder.folderIds.length === 0) {
                  return;
                }
                if (e.target !== e.currentTarget) {
                  return;
                }
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                onUpdateDropHint(null);
              }}
              onDrop={(e) => {
                const targetFolderId = folder.folderIds[0];
                if (!getDragItem() || !targetFolderId || e.target !== e.currentTarget) {
                  return;
                }
                e.preventDefault();
                e.stopPropagation();
                onDropOnNode(
                  {
                    kind: 'folder',
                    id: targetFolderId,
                    parentId: '',
                    rootSlot: folder.rootSlot,
                    title: folder.title,
                    dateAdded: 0,
                    index: 0,
                    childCount: sortedItems.length,
                  },
                  'center',
                  true,
                );
              }}
              className="bsb-scroll h-full overflow-x-auto overflow-y-hidden p-2.5"
            >
              <div
                className="grid h-full"
                style={{
                  gap: `${ROW_GAP}px`,
                  gridAutoFlow: 'column',
                  gridTemplateRows: `repeat(${actualRows}, ${ROW_HEIGHT}px)`,
                  gridAutoColumns: `${COLUMN_WIDTH}px`,
                }}
              >
                {sortedItems.map((node: TopBarStripItem, idx: number) => {
                  const isFocused = activeKeyboardDepth === depth && focusedIndex === idx;
                  const isDragging = dragItem?.id === node.id;
                  const isRenamingThis = inlineRename?.id === node.id;
                  const dropClass = getDropClassName(node.id);

                  if (node.kind === 'folder') {
                    const isExpanded = activeSub?.folder.id === node.id;
                    return (
                      <div
                        key={node.id}
                        role="menuitem"
                        tabIndex={-1}
                        data-node-id={node.id}
                        data-focused={isFocused ? 'true' : undefined}
                        data-open={isExpanded ? 'true' : undefined}
                        draggable={!isRenamingThis}
                        onDragStart={(e) => {
                          e.stopPropagation();
                          e.dataTransfer.setData('text/plain', node.id);
                          e.dataTransfer.effectAllowed = 'move';
                          onStartDrag({ id: node.id, kind: 'folder', parentId: node.parentId });
                        }}
                        onDragOver={(e) => handleItemDragOver(node, e)}
                        onDragLeave={() => {
                          if (springOpenTargetIdRef.current === node.id) {
                            clearSpringOpenTimer();
                          }
                        }}
                        onDrop={(e) => handleItemDrop(node, e)}
                        onDragEnd={() => {
                          clearSpringOpenTimer();
                          onEndDrag();
                        }}
                        onMouseEnter={() => {
                          if (!dragItem) {
                            setFocusedIndex(idx);
                            onFocusDepthChange(depth);
                          }
                        }}
                        onClick={(e) => {
                          if (isRenamingThis) {
                            return;
                          }
                          e.stopPropagation();
                          toggleSubfolder(node, e.currentTarget);
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          onContextMenuFolder(node, e.clientX, e.clientY);
                        }}
                        className={`bsb-panel-folder group flex items-center justify-between gap-2 px-2.5 rounded-lg border text-left cursor-pointer ${
                          isDragging ? 'bsb-dragging' : ''
                        } ${dropClass}`}
                      >
                        <span className="flex items-center gap-2 min-w-0 flex-1">
                          <FolderIcon size={15} className="shrink-0 text-[var(--bsb-accent)]" />
                          {isRenamingThis && inlineRename?.kind === 'folder' ? (
                            <input
                              ref={renameInputRef}
                              type="text"
                              value={inlineRename.value}
                              onClick={(e) => e.stopPropagation()}
                              onMouseDown={(e) => e.stopPropagation()}
                              onChange={(e) => onChangeInlineRename(e.target.value)}
                              onBlur={onCommitInlineRename}
                              onKeyDown={(e) => {
                                e.stopPropagation();
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  onCommitInlineRename();
                                  return;
                                }
                                if (e.key === 'Escape') {
                                  e.preventDefault();
                                  onCancelInlineRename();
                                }
                              }}
                              style={{
                                backgroundColor: 'var(--bsb-surface-solid)',
                                borderColor: 'var(--bsb-accent)',
                              }}
                              className="w-full min-w-0 h-6 px-1.5 rounded border text-[12px] font-medium text-[var(--bsb-fg)] outline-none"
                            />
                          ) : (
                            <span className="truncate text-[12.5px] font-medium">{node.title}</span>
                          )}
                        </span>
                        <span className="flex items-center gap-1 shrink-0 text-[11px] text-[var(--bsb-muted)] tabular-nums">
                          <span>{node.childCount}</span>
                          <ChevronRight
                            size={13}
                            className={`transition-transform ${isExpanded ? 'translate-x-0.5 text-[var(--bsb-fg)]' : ''}`}
                          />
                        </span>
                      </div>
                    );
                  }

                  const mask = privacyMasks[node.canonicalUrl];
                  const displayTitle = mask ? mask.aliasTitle : node.title;
                  const visits = getTotalVisits(liveStats[node.canonicalUrl]);
                  return (
                    <div
                      key={node.id}
                      role="menuitem"
                      tabIndex={-1}
                      data-node-id={node.id}
                      data-focused={isFocused ? 'true' : undefined}
                      title={mask ? displayTitle : `${node.title}\n${node.url}`}
                      draggable={!isRenamingThis}
                      onDragStart={(e) => {
                        e.stopPropagation();
                        e.dataTransfer.setData('text/plain', node.id);
                        e.dataTransfer.effectAllowed = 'move';
                        onStartDrag({ id: node.id, kind: 'bookmark', parentId: node.parentId });
                      }}
                      onDragOver={(e) => handleItemDragOver(node, e)}
                      onDrop={(e) => handleItemDrop(node, e)}
                      onDragEnd={onEndDrag}
                      onMouseEnter={() => {
                        if (!dragItem) {
                          setFocusedIndex(idx);
                          onFocusDepthChange(depth);
                        }
                      }}
                      onClick={(e) => {
                        if (isRenamingThis) {
                          return;
                        }
                        handleBookmarkClick(node, e);
                      }}
                      onAuxClick={(e) => {
                        if (isRenamingThis) {
                          return;
                        }
                        handleBookmarkAuxClick(node, e);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onContextMenuBookmark(node, e.clientX, e.clientY);
                      }}
                      className={`bsb-panel-item group flex items-center gap-2 px-2.5 rounded-lg border text-left cursor-pointer ${
                        isDragging ? 'bsb-dragging' : ''
                      } ${dropClass}`}
                    >
                      <BookmarkIcon
                        url={node.url}
                        title={displayTitle}
                        cachedFavicons={favicons}
                        isFirefox={isFirefox}
                        size={16}
                        privacyMask={mask}
                      />
                      <span className="min-w-0 flex-1">
                        {isRenamingThis && inlineRename?.kind === 'privacy' ? (
                          <input
                            ref={renameInputRef}
                            type="text"
                            value={inlineRename.value}
                            onClick={(e) => e.stopPropagation()}
                            onMouseDown={(e) => e.stopPropagation()}
                            onChange={(e) => onChangeInlineRename(e.target.value)}
                            onBlur={onCommitInlineRename}
                            onKeyDown={(e) => {
                              e.stopPropagation();
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                onCommitInlineRename();
                                return;
                              }
                              if (e.key === 'Escape') {
                                e.preventDefault();
                                onCancelInlineRename();
                              }
                            }}
                            style={{
                              backgroundColor: 'var(--bsb-surface-solid)',
                              borderColor: 'var(--bsb-accent)',
                            }}
                            className="w-full min-w-0 h-5 px-1.5 rounded border text-[12px] font-medium text-[var(--bsb-fg)] outline-none"
                          />
                        ) : (
                          <span className="block truncate text-[12.5px] font-medium text-[var(--bsb-fg)] leading-tight">
                            {displayTitle}
                          </span>
                        )}
                        <span className="mt-0.5 flex items-center gap-2 text-[10.5px] text-[var(--bsb-muted)] tabular-nums leading-tight">
                          <span>{formatCompactDate(node.dateAdded)}</span>
                          {visits > 0 ? (
                            <span className="text-[var(--bsb-accent)] font-medium">{dict.visitsCount(visits)}</span>
                          ) : null}
                        </span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {scrollEdges.left ? (
              <div className="bsb-panel-fade-left pointer-events-none absolute inset-y-0 left-0 w-10 flex items-center justify-start pl-1">
                <button
                  type="button"
                  aria-label={dict.panelScrollLeft}
                  onClick={(e) => {
                    e.stopPropagation();
                    scrollByColumn(-1);
                  }}
                  style={{
                    backgroundColor: 'var(--bsb-surface-solid)',
                    borderColor: 'var(--bsb-border-strong)',
                  }}
                  className="bsb-btn pointer-events-auto w-6 h-6 rounded-full border shadow-xs inline-flex items-center justify-center text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] cursor-pointer"
                >
                  <ChevronLeft size={14} />
                </button>
              </div>
            ) : null}

            {scrollEdges.right ? (
              <div className="bsb-panel-fade-right pointer-events-none absolute inset-y-0 right-0 w-10 flex items-center justify-end pr-1">
                <button
                  type="button"
                  aria-label={dict.panelScrollRight}
                  onClick={(e) => {
                    e.stopPropagation();
                    scrollByColumn(1);
                  }}
                  style={{
                    backgroundColor: 'var(--bsb-surface-solid)',
                    borderColor: 'var(--bsb-border-strong)',
                  }}
                  className="bsb-btn pointer-events-auto w-6 h-6 rounded-full border shadow-xs inline-flex items-center justify-center text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] cursor-pointer"
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {subPresence.mounted && retainedSub ? (
        <FolderPanel
          key={retainedSub.folder.id}
          folder={retainedSub.folder}
          depth={depth + 1}
          revision={revision}
          anchorRect={retainedSub.rect}
          topBarBottom={topBarBottom}
          sortMode={sortMode}
          liveStats={liveStats}
          favicons={favicons}
          privacyMasks={privacyMasks}
          isFirefox={isFirefox}
          locale={locale}
          activeKeyboardDepth={activeKeyboardDepth}
          inlineRename={inlineRename}
          dragItem={dragItem}
          getDragItem={getDragItem}
          dropHint={dropHint}
          loadFolderChildren={loadFolderChildren}
          getCachedFolderChildren={getCachedFolderChildren}
          onFocusDepthChange={onFocusDepthChange}
          onOpenBookmark={onOpenBookmark}
          onContextMenuBookmark={onContextMenuBookmark}
          onContextMenuFolder={onContextMenuFolder}
          onChangeInlineRename={onChangeInlineRename}
          onCommitInlineRename={onCommitInlineRename}
          onCancelInlineRename={onCancelInlineRename}
          onStartDrag={onStartDrag}
          onUpdateDropHint={onUpdateDropHint}
          onDropOnNode={onDropOnNode}
          onEndDrag={onEndDrag}
          onCloseSelf={() => {
            setActiveSub(null);
            onFocusDepthChange(depth);
          }}
          onPanelMouseEnter={onPanelMouseEnter}
          motionState={subPresence.state}
        />
      ) : null}
    </>
  );
}
