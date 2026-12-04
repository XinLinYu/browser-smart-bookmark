import {
  Folder as FolderIcon,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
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
  type RootTreeMap,
  type SortMode,
  type UrlStats,
} from '../../domain/types';
import { getDict, getRootDisplayLabel, getSortLabel } from '../../i18n';
import { deleteBookmarksWithSnapshot, findFolderById } from '../../infra/bookmarks-bridge';
import { db } from '../../infra/db';
import { fetchSiteFaviconDataUrl } from '../../infra/favicon';
import { sendBackgroundRequest } from '../../infra/messaging';
import { BookmarkIcon } from '../BookmarkIcon';
import { getStaggerStyle, useAnimatedKey, usePresence, useRetainedValue } from '../motion/Presence';
import { useWorkbenchJobs } from './WorkbenchJobsContext';

interface LibraryViewProps {
  readonly roots: RootTreeMap;
  readonly stats: Record<CanonicalUrl, UrlStats>;
  readonly favicons: Record<string, string>;
  readonly isFirefox: boolean;
  readonly preferences: Preferences;
  readonly initialQuery: string;
  readonly queryVersion?: number;
  readonly onUpdatePreferences: (patch: Partial<Preferences>) => Promise<void>;
  readonly onRefresh: () => Promise<void>;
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
  isFirefox,
  preferences,
  initialQuery,
  queryVersion = 0,
  onUpdatePreferences,
  onRefresh,
}: LibraryViewProps) {
  const dict = getDict(preferences.locale);
  const jobs = useWorkbenchJobs();
  const defaultFolderId =
    roots.toolbar[0]?.id ?? roots.other[0]?.id ?? roots.menu[0]?.id ?? roots.mobile[0]?.id ?? '';
  const [selectedFolderId, setSelectedFolderId] = useState<string>(defaultFolderId);
  const [query, setQuery] = useState(initialQuery);
  const [editing, setEditing] = useState<{ id: string; title: string; url: string } | null>(null);
  const [exitingIds, setExitingIds] = useState<Set<string>>(new Set());
  const [fetchingIcons, setFetchingIcons] = useState(false);

  const editPresence = usePresence(editing !== null, 150);
  const retainedEditing = useRetainedValue(editing, editPresence.mounted);
  const viewKey = query.trim().length > 0 ? 'search' : `folder:${selectedFolderId}:${preferences.sortMode}`;
  const { renderedKey: displayedViewKey, state: viewMotionState } = useAnimatedKey(viewKey, 100);

  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery, queryVersion]);

  useEffect(() => {
    if (!selectedFolderId && defaultFolderId) {
      setSelectedFolderId(defaultFolderId);
    }
  }, [defaultFolderId, selectedFolderId]);

  const flatEntries = useMemo(() => flattenRootTrees(roots), [roots]);
  const selectedFolder = useMemo(
    () => (selectedFolderId ? findFolderById(roots, selectedFolderId) : null),
    [roots, selectedFolderId],
  );

  const sortedNodes = useMemo(() => {
    if (!selectedFolder) {
      return [];
    }
    return sortFolderChildren(selectedFolder.children, preferences.sortMode, stats);
  }, [preferences.sortMode, selectedFolder, stats]);

  const searchResults = useMemo(() => {
    return searchBookmarks(flatEntries, query, stats, 200);
  }, [flatEntries, query, stats]);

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

  const handleRefreshFirefoxFavicons = async () => {
    if (fetchingIcons) {
      return;
    }
    setFetchingIcons(true);
    try {
      const missingOrigins = Array.from(
        new Set(
          flatEntries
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

  const renderFolderTree = (folder: Folder, depth: number, displayTitle?: string) => {
    const subFolders = folder.children.filter((n): n is Folder => n.kind === 'folder');
    const active = selectedFolderId === folder.id && query.trim().length === 0;
    return (
      <div key={folder.id}>
        <button
          type="button"
          data-active={active ? 'true' : undefined}
          onClick={() => {
            setQuery('');
            setSelectedFolderId(folder.id);
          }}
          style={{ paddingLeft: `${10 + depth * 14}px` }}
          className="bsb-tree-item w-full flex items-center justify-between gap-2 pr-2.5 py-1.5 rounded-lg text-[12.5px] cursor-pointer"
        >
          <span className="flex items-center gap-2 min-w-0">
            <FolderIcon size={14} className="shrink-0 text-[var(--bsb-accent)]" />
            <span className="truncate font-medium">{displayTitle ?? folder.title}</span>
          </span>
          <span className="text-[11px] text-[var(--bsb-muted)] tabular-nums shrink-0">{folder.children.length}</span>
        </button>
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

        <div className="bsb-scroll flex-1 overflow-y-auto p-6">
          <div
            key={displayedViewKey}
            data-bsb-motion="view"
            data-bsb-state={viewMotionState}
            className="bsb-motion"
          >
            {query.trim().length > 0 ? (
              searchResults.length === 0 ? (
                <div className="py-16 text-center text-sm text-[var(--bsb-muted)]">{dict.noSearchResults}</div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
                  {searchResults.map(({ entry }, idx) => {
                    const visits = getTotalVisits(stats[entry.bookmark.canonicalUrl]);
                    const exiting = exitingIds.has(entry.bookmark.id);
                    return (
                      <div
                        key={entry.bookmark.id}
                        data-bsb-motion="card"
                        data-bsb-state={exiting ? 'exiting' : 'entering'}
                        style={getStaggerStyle(idx)}
                        className="bsb-motion bsb-library-card group rounded-xl border p-3 flex items-start gap-2.5"
                      >
                        <button
                          type="button"
                          onClick={(e) => openBookmark(entry.bookmark, e.ctrlKey || e.metaKey)}
                          className="flex-1 min-w-0 flex items-start gap-2.5 text-left cursor-pointer"
                        >
                          <div className="mt-0.5">
                            <BookmarkIcon
                              url={entry.bookmark.url}
                              title={entry.bookmark.title}
                              cachedFavicons={favicons}
                              isFirefox={isFirefox}
                              size={18}
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-[13px] font-medium">{entry.bookmark.title}</div>
                            <div className="truncate text-[11px] text-[var(--bsb-muted)] mt-0.5">{entry.folderLabel}</div>
                            <div className="flex items-center gap-2 mt-1 text-[11px] text-[var(--bsb-muted)] tabular-nums">
                              <span>{formatDate(entry.bookmark.dateAdded)}</span>
                              {visits > 0 ? (
                                <span className="text-[var(--bsb-accent)] font-medium">{dict.visitsCount(visits)}</span>
                              ) : null}
                            </div>
                          </div>
                        </button>
                        <div className="opacity-0 group-hover:opacity-100 flex items-center gap-0.5 transition-opacity">
                          <button
                            type="button"
                            onClick={() =>
                              setEditing({
                                id: entry.bookmark.id,
                                title: entry.bookmark.title,
                                url: entry.bookmark.url,
                              })
                            }
                            className="bsb-btn p-1 rounded-md text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] hover:bg-[var(--bsb-surface-hover)] cursor-pointer"
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(entry.bookmark.id)}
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
                  if (node.kind === 'folder') {
                    return (
                      <button
                        key={node.id}
                        type="button"
                        onClick={() => setSelectedFolderId(node.id)}
                        style={getStaggerStyle(idx)}
                        className="bsb-animate-card bsb-library-folder rounded-xl border p-3 flex items-center justify-between gap-2 text-left cursor-pointer"
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <FolderIcon size={17} className="shrink-0 text-[var(--bsb-accent)]" />
                          <span className="truncate text-[13px] font-medium">{node.title}</span>
                        </span>
                        <span className="text-[11.5px] text-[var(--bsb-muted)] tabular-nums shrink-0">
                          {dict.itemsCount(node.children.length)}
                        </span>
                      </button>
                    );
                  }

                  const visits = getTotalVisits(stats[node.canonicalUrl]);
                  const exiting = exitingIds.has(node.id);
                  return (
                    <div
                      key={node.id}
                      data-bsb-motion="card"
                      data-bsb-state={exiting ? 'exiting' : 'entering'}
                      style={getStaggerStyle(idx)}
                      className="bsb-motion bsb-library-card group rounded-xl border p-3 flex items-start gap-2.5"
                    >
                      <button
                        type="button"
                        onClick={(e) => openBookmark(node, e.ctrlKey || e.metaKey)}
                        className="flex-1 min-w-0 flex items-start gap-2.5 text-left cursor-pointer"
                      >
                        <div className="mt-0.5">
                          <BookmarkIcon
                            url={node.url}
                            title={node.title}
                            cachedFavicons={favicons}
                            isFirefox={isFirefox}
                            size={18}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[13px] font-medium">{node.title}</div>
                          <div className="truncate text-[11px] font-mono text-[var(--bsb-muted)] mt-0.5">{node.url}</div>
                          <div className="flex items-center gap-2 mt-1 text-[11px] text-[var(--bsb-muted)] tabular-nums">
                            <span>{formatDate(node.dateAdded)}</span>
                            {visits > 0 ? (
                              <span className="text-[var(--bsb-accent)] font-medium">{dict.visitsCount(visits)}</span>
                            ) : null}
                          </div>
                        </div>
                      </button>
                      <div className="opacity-0 group-hover:opacity-100 flex items-center gap-0.5 transition-opacity">
                        <button
                          type="button"
                          onClick={() => setEditing({ id: node.id, title: node.title, url: node.url })}
                          className="bsb-btn p-1 rounded-md text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] hover:bg-[var(--bsb-surface-hover)] cursor-pointer"
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(node.id)}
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
    </div>
  );
}
