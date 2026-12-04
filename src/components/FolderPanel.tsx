import { ChevronRight, Folder as FolderIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { sortFolderChildren } from '../domain/sorting';
import { getTotalVisits } from '../domain/stats';
import type {
  Bookmark,
  CanonicalUrl,
  LocaleMode,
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

export interface FolderPanelProps {
  readonly folder: FolderTargetMeta;
  readonly depth: number;
  readonly anchorRect: { readonly top: number; readonly left: number; readonly right: number; readonly bottom: number };
  readonly topBarBottom: number;
  readonly sortMode: SortMode;
  readonly liveStats: Record<CanonicalUrl, UrlStats>;
  readonly favicons: Record<string, string>;
  readonly isFirefox: boolean;
  readonly locale: LocaleMode;
  readonly activeKeyboardDepth: number;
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
  anchorRect,
  topBarBottom,
  sortMode,
  liveStats,
  favicons,
  isFirefox,
  locale,
  activeKeyboardDepth,
  loadFolderChildren,
  getCachedFolderChildren,
  onFocusDepthChange,
  onOpenBookmark,
  onContextMenuBookmark,
  onCloseSelf,
  onPanelMouseEnter,
  motionState = 'entering',
}: FolderPanelProps) {
  const dict = getDict(locale);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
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
  const [viewport, setViewport] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));

  const folderIdsKey = folder.folderIds.join(',');

  useEffect(() => {
    setActiveSub(null);
    setFocusedIndex(-1);

    const cached = getCachedFolderChildren(folder.folderIds);
    if (cached) {
      setLoadedItems(cached.items);
      setFrozenStats((prev) => ({ ...prev, ...cached.stats }));
      return;
    }

    let cancelled = false;
    setLoadedItems(null);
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
  }, [folder.folderIds, folder.id, folder.rootSlot, folderIdsKey, getCachedFolderChildren, loadFolderChildren]);

  const sortedItems = useMemo(
    () => (loadedItems ? sortFolderChildren(loadedItems, sortMode, frozenStats) : []),
    [loadedItems, sortMode, frozenStats],
  );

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

  const toggleSubfolder = (sub: TopBarFolderSummary, targetEl: HTMLElement) => {
    if (activeSub && activeSub.folder.id === sub.id) {
      setActiveSub(null);
      onFocusDepthChange(depth);
      return;
    }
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
  };

  useEffect(() => {
    if (activeKeyboardDepth !== depth) {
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
  }, [activeKeyboardDepth, activeSub, depth, focusedIndex, onCloseSelf, onFocusDepthChange, onOpenBookmark, rowsPerColumn, sortedItems]);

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
          <div className="px-4 py-8 text-center text-xs text-[var(--bsb-muted)]">{dict.emptyFolder}</div>
        ) : (
          <div
            ref={scrollRef}
            onMouseLeave={() => setFocusedIndex(-1)}
            className="bsb-scroll overflow-x-auto overflow-y-hidden p-2.5"
            style={{ height: bodyHeight }}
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

                if (node.kind === 'folder') {
                  const isExpanded = activeSub?.folder.id === node.id;
                  return (
                    <button
                      key={node.id}
                      type="button"
                      data-node-id={node.id}
                      data-focused={isFocused ? 'true' : undefined}
                      data-open={isExpanded ? 'true' : undefined}
                      onMouseEnter={() => {
                        setFocusedIndex(idx);
                        onFocusDepthChange(depth);
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSubfolder(node, e.currentTarget);
                      }}
                      className="bsb-panel-folder group flex items-center justify-between gap-2 px-2.5 rounded-lg border text-left cursor-pointer"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <FolderIcon size={15} className="shrink-0 text-[var(--bsb-accent)]" />
                        <span className="truncate text-[12.5px] font-medium">{node.title}</span>
                      </span>
                      <span className="flex items-center gap-1 shrink-0 text-[11px] text-[var(--bsb-muted)] tabular-nums">
                        <span>{node.childCount}</span>
                        <ChevronRight
                          size={13}
                          className={`transition-transform ${isExpanded ? 'translate-x-0.5 text-[var(--bsb-fg)]' : ''}`}
                        />
                      </span>
                    </button>
                  );
                }

                const visits = getTotalVisits(liveStats[node.canonicalUrl]);
                return (
                  <button
                    key={node.id}
                    type="button"
                    data-node-id={node.id}
                    data-focused={isFocused ? 'true' : undefined}
                    title={`${node.title}\n${node.url}`}
                    onMouseEnter={() => {
                      setFocusedIndex(idx);
                      onFocusDepthChange(depth);
                    }}
                    onClick={(e) => handleBookmarkClick(node, e)}
                    onAuxClick={(e) => handleBookmarkAuxClick(node, e)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      onContextMenuBookmark(node, e.clientX, e.clientY);
                    }}
                    className="bsb-panel-item group flex items-center gap-2 px-2.5 rounded-lg border text-left cursor-pointer"
                  >
                    <BookmarkIcon
                      url={node.url}
                      title={node.title}
                      cachedFavicons={favicons}
                      isFirefox={isFirefox}
                      size={16}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] font-medium text-[var(--bsb-fg)] leading-tight">
                        {node.title}
                      </span>
                      <span className="mt-0.5 flex items-center gap-2 text-[10.5px] text-[var(--bsb-muted)] tabular-nums leading-tight">
                        <span>{formatCompactDate(node.dateAdded)}</span>
                        {visits > 0 ? (
                          <span className="text-[var(--bsb-accent)] font-medium">{dict.visitsCount(visits)}</span>
                        ) : null}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {subPresence.mounted && retainedSub ? (
        <FolderPanel
          key={retainedSub.folder.id}
          folder={retainedSub.folder}
          depth={depth + 1}
          anchorRect={retainedSub.rect}
          topBarBottom={topBarBottom}
          sortMode={sortMode}
          liveStats={liveStats}
          favicons={favicons}
          isFirefox={isFirefox}
          locale={locale}
          activeKeyboardDepth={activeKeyboardDepth}
          loadFolderChildren={loadFolderChildren}
          getCachedFolderChildren={getCachedFolderChildren}
          onFocusDepthChange={onFocusDepthChange}
          onOpenBookmark={onOpenBookmark}
          onContextMenuBookmark={onContextMenuBookmark}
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
