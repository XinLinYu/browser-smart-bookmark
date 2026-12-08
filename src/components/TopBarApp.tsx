import {
  BookmarkCheck,
  BookmarkPlus,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Folder as FolderIcon,
  LayoutGrid,
  Pencil,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getTotalVisits } from '../domain/stats';
import type {
  Bookmark,
  CanonicalUrl,
  PrivacyClientSummary,
  RootSlot,
  TopBarFolderChildrenResponse,
  TopBarFolderSummary,
  TopBarInitialView,
  TopBarSearchEntry,
  TopBarStripItem,
  UrlStats,
} from '../domain/types';
import { getDict } from '../i18n';
import { sendBackgroundRequest } from '../infra/messaging';
import { BookmarkIcon } from './BookmarkIcon';
import { DeleteConfirmModal, type DeleteConfirmTarget } from './DeleteConfirmModal';
import {
  type DragPayload,
  type DropHintState,
  FolderPanel,
  type FolderTargetMeta,
  type InlineRenameState,
  resolveDropZone,
} from './FolderPanel';
import { PrivacyAuthModal, type PrivacyAuthModalMode } from './PrivacyAuthModal';
import { usePresence, useRetainedValue } from './motion/Presence';
import { attachSmoothHorizontalWheel } from './smooth-wheel';

const PANEL_GRACE_PADDING_PX = 6;
const EXIT_ANIMATION_MS = 140;
const SEARCH_DEBOUNCE_MS = 50;
const DRAG_SPRING_OPEN_MS = 450;

interface TopBarAppProps {
  readonly initialView: TopBarInitialView;
  readonly autoFocusSearch: boolean;
  readonly onRequestClose: () => void;
  readonly onRegisterClose?: (closeFn: (() => void) | null) => void;
}

type ContextMenuState =
  | {
      readonly kind: 'bookmark';
      readonly bookmark: Bookmark;
      readonly x: number;
      readonly y: number;
    }
  | {
      readonly kind: 'folder';
      readonly folder: TopBarFolderSummary;
      readonly source: 'strip' | 'panel';
      readonly x: number;
      readonly y: number;
    };

interface EditModalState {
  readonly bookmark: Bookmark;
  readonly title: string;
  readonly url: string;
}

interface PrivacyModalState {
  readonly mode: PrivacyAuthModalMode;
  readonly bookmark: Bookmark;
}

type DeleteConfirmState =
  | { readonly kind: 'bookmark'; readonly bookmark: Bookmark }
  | { readonly kind: 'folder'; readonly folder: TopBarFolderSummary };

function resolveTheme(mode: TopBarInitialView['preferences']['theme']): 'light' | 'dark' {
  if (mode === 'light' || mode === 'dark') {
    return mode;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function TopBarApp({
  initialView,
  autoFocusSearch,
  onRequestClose,
  onRegisterClose,
}: TopBarAppProps) {
  const [view, setView] = useState<TopBarInitialView>(initialView);
  const [privacy, setPrivacy] = useState<PrivacyClientSummary>(initialView.privacy);
  const [statsMap, setStatsMap] = useState<Record<CanonicalUrl, UrlStats>>({});
  const [faviconsMap, setFaviconsMap] = useState<Record<string, string>>(initialView.favicons);
  const [searchExpanded, setSearchExpanded] = useState(
    autoFocusSearch || initialView.preferences.searchBarMode === 'input',
  );
  const [searchFocused, setSearchFocused] = useState(autoFocusSearch);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMatches, setSearchMatches] = useState<readonly TopBarSearchEntry[]>([]);
  const [folderRevision, setFolderRevision] = useState(0);
  const [activeFolder, setActiveFolder] = useState<{
    folder: FolderTargetMeta;
    rect: { top: number; left: number; right: number; bottom: number };
  } | null>(null);
  const [activeKeyboardDepth, setActiveKeyboardDepth] = useState(-1);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [editModal, setEditModal] = useState<EditModalState | null>(null);
  const [privacyModal, setPrivacyModal] = useState<PrivacyModalState | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<DeleteConfirmState | null>(null);
  const [inlineRename, setInlineRename] = useState<InlineRenameState | null>(null);
  const [dragItem, setDragItem] = useState<DragPayload | null>(null);
  const [dropHint, setDropHint] = useState<DropHintState | null>(null);
  const [toastNotice, setToastNotice] = useState<string | null>(null);
  const [justBookmarked, setJustBookmarked] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [topBarBottom, setTopBarBottom] = useState(53);

  const folderPresence = usePresence(Boolean(activeFolder && searchQuery.trim().length === 0), 130);
  const retainedFolder = useRetainedValue(activeFolder, folderPresence.mounted);
  const searchPresence = usePresence(searchQuery.trim().length > 0, 140);
  const ctxPresence = usePresence(contextMenu !== null, 130);
  const retainedCtx = useRetainedValue(contextMenu, ctxPresence.mounted);
  const editPresence = usePresence(editModal !== null, 150);
  const retainedEdit = useRetainedValue(editModal, editPresence.mounted);
  const toastPresence = usePresence(toastNotice !== null, 140);
  const retainedToast = useRetainedValue(toastNotice, toastPresence.mounted);

  const rootContainerRef = useRef<HTMLDivElement | null>(null);
  const topBarRef = useRef<HTMLDivElement | null>(null);
  const searchSlotRef = useRef<HTMLDivElement | null>(null);
  const stripScrollRef = useRef<HTMLDivElement | null>(null);
  const searchPanelRef = useRef<HTMLDivElement | null>(null);
  const searchScrollRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const stripRenameInputRef = useRef<HTMLInputElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const springOpenTimerRef = useRef<number | null>(null);
  const springOpenTargetIdRef = useRef<string | null>(null);
  const renameCommittingRef = useRef(false);
  const lastFocusedRenameKeyRef = useRef<string | null>(null);
  const dragItemRef = useRef<DragPayload | null>(null);
  const dismissSourceRef = useRef<'hover' | 'explicit' | null>(null);
  const folderCacheRef = useRef<Map<string, TopBarFolderChildrenResponse>>(new Map());
  const folderInflightRef = useRef<Map<string, Promise<TopBarFolderChildrenResponse>>>(new Map());
  const searchSeqRef = useRef(0);

  const prefs = view.preferences;
  const dict = getDict(prefs.locale);
  const resolvedTheme = resolveTheme(prefs.theme);
  const privacyMasks = privacy.masks;

  const pushNotice = useCallback((message: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToastNotice(message);
    toastTimerRef.current = window.setTimeout(() => {
      setToastNotice(null);
      toastTimerRef.current = null;
    }, 2600);
  }, []);

  const clearSpringOpenTimer = useCallback(() => {
    if (springOpenTimerRef.current !== null) {
      window.clearTimeout(springOpenTimerRef.current);
      springOpenTimerRef.current = null;
    }
    springOpenTargetIdRef.current = null;
  }, []);

  const getCachedFolderChildren = useCallback((folderIds: readonly string[]) => {
    return folderCacheRef.current.get(folderIds.join(','));
  }, []);

  const loadFolderChildren = useCallback(
    async (folderIds: readonly string[], rootSlot: RootSlot): Promise<TopBarFolderChildrenResponse> => {
      const key = folderIds.join(',');
      const cached = folderCacheRef.current.get(key);
      if (cached) {
        return cached;
      }
      const pending = folderInflightRef.current.get(key);
      if (pending) {
        return pending;
      }
      const req = sendBackgroundRequest({
        type: 'GET_TOPBAR_FOLDER_CHILDREN',
        folderIds,
        rootSlot,
      })
        .then((res) => {
          folderCacheRef.current.set(key, res);
          if (Object.keys(res.stats).length > 0) {
            setStatsMap((prev) => ({ ...prev, ...res.stats }));
          }
          if (Object.keys(res.favicons).length > 0) {
            setFaviconsMap((prev) => ({ ...prev, ...res.favicons }));
          }
          return res;
        })
        .finally(() => {
          folderInflightRef.current.delete(key);
        });
      folderInflightRef.current.set(key, req);
      return req;
    },
    [],
  );

  const refreshView = useCallback(async () => {
    folderCacheRef.current.clear();
    folderInflightRef.current.clear();
    const fresh = await sendBackgroundRequest({
      type: 'GET_TOPBAR_INITIAL_VIEW',
      pageUrl: window.location.href,
    });
    setView(fresh);
    setPrivacy(fresh.privacy);
    if (Object.keys(fresh.favicons).length > 0) {
      setFaviconsMap((prev) => ({ ...prev, ...fresh.favicons }));
    }
    setFolderRevision((n) => n + 1);
  }, []);

  useLayoutEffect(() => {
    const bar = topBarRef.current;
    if (!bar) {
      return;
    }
    const syncHeight = () => {
      const bottom = Math.round(bar.getBoundingClientRect().bottom);
      if (bottom > 0) {
        setTopBarBottom(bottom);
      }
    };
    syncHeight();
    const observer = new ResizeObserver(syncHeight);
    observer.observe(bar);
    window.addEventListener('resize', syncHeight);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', syncHeight);
    };
  }, [prefs.topBarRowMode, searchExpanded]);

  useEffect(() => {
    if (autoFocusSearch) {
      setSearchExpanded(true);
      setSearchFocused(true);
      requestAnimationFrame(() => searchInputRef.current?.focus({ preventScroll: true }));
    }
  }, [autoFocusSearch]);

  // Auto-focus and select inline rename input once when target lives on the top strip or search panel.
  useEffect(() => {
    if (!inlineRename) {
      lastFocusedRenameKeyRef.current = null;
      return;
    }
    const renameKey = `${inlineRename.kind}:${inlineRename.id}`;
    if (lastFocusedRenameKeyRef.current === renameKey) {
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      const input = stripRenameInputRef.current;
      if (input) {
        lastFocusedRenameKeyRef.current = renameKey;
        input.focus({ preventScroll: true });
        input.select();
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [inlineRename?.id, inlineRename?.kind, view.toolbarItems, searchMatches]);

  // On-demand Background RPC search (PERF-03 + PERF-04: no full tree or pinyin-pro in content script).
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length === 0) {
      setSearchMatches([]);
      return;
    }
    const seq = searchSeqRef.current + 1;
    searchSeqRef.current = seq;

    const timer = window.setTimeout(() => {
      sendBackgroundRequest({
        type: 'SEARCH_TOPBAR_BOOKMARKS',
        query: trimmed,
        limit: 120,
      })
        .then((res) => {
          if (searchSeqRef.current !== seq) {
            return;
          }
          setSearchMatches(res.matches);
          if (Object.keys(res.stats).length > 0) {
            setStatsMap((prev) => ({ ...prev, ...res.stats }));
          }
          if (Object.keys(res.favicons).length > 0) {
            setFaviconsMap((prev) => ({ ...prev, ...res.favicons }));
          }
        })
        .catch(() => undefined);
    }, SEARCH_DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [folderRevision, searchQuery]);

  const isDismissLocked = Boolean(
    contextMenu ||
      editModal ||
      privacyModal ||
      deleteConfirm ||
      inlineRename ||
      dragItem ||
      searchFocused ||
      searchQuery.trim().length > 0,
  );

  const cancelHoverDismiss = useCallback(() => {
    if (dismissSourceRef.current !== 'hover' || closeTimerRef.current === null) {
      return;
    }
    window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = null;
    dismissSourceRef.current = null;
    setIsClosing(false);
  }, []);

  const requestAnimatedClose = useCallback(
    (source: 'hover' | 'explicit' = 'explicit') => {
      if (closeTimerRef.current !== null) {
        if (source === 'explicit') {
          dismissSourceRef.current = 'explicit';
        }
        return;
      }
      const reduced =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduced) {
        onRequestClose();
        return;
      }
      dismissSourceRef.current = source;
      setIsClosing(true);
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        dismissSourceRef.current = null;
        onRequestClose();
      }, EXIT_ANIMATION_MS);
    },
    [onRequestClose],
  );

  useEffect(() => {
    onRegisterClose?.(() => requestAnimatedClose('explicit'));
    return () => onRegisterClose?.(null);
  }, [onRegisterClose, requestAnimatedClose]);

  useEffect(
    () => () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      clearSpringOpenTimer();
    },
    [clearSpringOpenTimer],
  );

  // Zero-delay exit on leaving TopBar/open panels + immediate click-outside dismissal.
  useEffect(() => {
    const isInsideSafeRegion = (clientX: number, clientY: number): boolean => {
      const bar = topBarRef.current;
      if (bar && clientY <= bar.getBoundingClientRect().bottom) {
        return true;
      }
      const root = rootContainerRef.current;
      if (!root) {
        return false;
      }
      const panels = root.querySelectorAll<HTMLElement>(
        '[data-bsb-panel="true"]:not([data-bsb-state="exiting"])',
      );
      for (const panel of panels) {
        const r = panel.getBoundingClientRect();
        if (
          clientX >= r.left - PANEL_GRACE_PADDING_PX &&
          clientX <= r.right + PANEL_GRACE_PADDING_PX &&
          clientY >= r.top - PANEL_GRACE_PADDING_PX &&
          clientY <= r.bottom + PANEL_GRACE_PADDING_PX
        ) {
          return true;
        }
      }
      return false;
    };

    const onWindowMouseMove = (e: MouseEvent) => {
      if (isDismissLocked) {
        cancelHoverDismiss();
        return;
      }
      if (isInsideSafeRegion(e.clientX, e.clientY)) {
        cancelHoverDismiss();
        return;
      }
      requestAnimatedClose('hover');
    };

    const onDocumentMouseLeave = () => {
      if (isDismissLocked) {
        return;
      }
      requestAnimatedClose('hover');
    };

    const onOutsidePointerDown = (e: PointerEvent) => {
      const root = rootContainerRef.current;
      if (!root) {
        return;
      }
      if (e.composedPath().includes(root)) {
        return;
      }
      requestAnimatedClose('explicit');
    };

    window.addEventListener('mousemove', onWindowMouseMove, { passive: true });
    document.addEventListener('mouseleave', onDocumentMouseLeave);
    window.addEventListener('pointerdown', onOutsidePointerDown, true);
    return () => {
      window.removeEventListener('mousemove', onWindowMouseMove);
      document.removeEventListener('mouseleave', onDocumentMouseLeave);
      window.removeEventListener('pointerdown', onOutsidePointerDown, true);
    };
  }, [cancelHoverDismiss, isDismissLocked, requestAnimatedClose]);

  // Non-passive wheel capture across the entire TopBar + smooth horizontal strip scroll.
  useEffect(() => {
    const barEl = topBarRef.current;
    if (!barEl) {
      return;
    }
    return attachSmoothHorizontalWheel(barEl, {
      getScrollElement: () => stripScrollRef.current,
      canScrollHorizontally: () => prefs.topBarRowMode === 'single',
    });
  }, [prefs.topBarRowMode]);

  // Non-passive wheel trap for the search results panel so boundaries never scroll the host page.
  const hasSearchQuery = searchQuery.trim().length > 0;
  useEffect(() => {
    const panelEl = searchPanelRef.current;
    if (!hasSearchQuery || !panelEl) {
      return;
    }
    const onSearchWheel = (e: WheelEvent) => {
      e.stopPropagation();
      const scroller = searchScrollRef.current;
      if (!scroller || !scroller.contains(e.target as Node | null)) {
        e.preventDefault();
        return;
      }
      const maxScrollTop = scroller.scrollHeight - scroller.clientHeight;
      if (maxScrollTop <= 0) {
        e.preventDefault();
        return;
      }
      const atTop = scroller.scrollTop <= 0 && e.deltaY < 0;
      const atBottom = scroller.scrollTop >= maxScrollTop - 1 && e.deltaY > 0;
      if (atTop || atBottom) {
        e.preventDefault();
      }
    };
    panelEl.addEventListener('wheel', onSearchWheel, { passive: false });
    return () => panelEl.removeEventListener('wheel', onSearchWheel);
  }, [hasSearchQuery]);

  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') {
        return;
      }
      if (privacyModal) {
        e.preventDefault();
        setPrivacyModal(null);
        return;
      }
      if (editModal) {
        e.preventDefault();
        setEditModal(null);
        return;
      }
      if (inlineRename) {
        e.preventDefault();
        setInlineRename(null);
        return;
      }
      if (contextMenu) {
        e.preventDefault();
        setContextMenu(null);
        return;
      }
      if (searchQuery.length > 0) {
        e.preventDefault();
        setSearchQuery('');
        return;
      }
      if (prefs.searchBarMode === 'icon' && searchExpanded) {
        e.preventDefault();
        setSearchExpanded(false);
        setSearchFocused(false);
        searchInputRef.current?.blur();
        return;
      }
      if (activeFolder && activeKeyboardDepth >= 0) {
        return;
      }
      if (activeFolder) {
        e.preventDefault();
        setActiveFolder(null);
        return;
      }
      e.preventDefault();
      requestAnimatedClose('explicit');
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, [
    activeFolder,
    activeKeyboardDepth,
    contextMenu,
    editModal,
    inlineRename,
    prefs.searchBarMode,
    privacyModal,
    requestAnimatedClose,
    searchExpanded,
    searchQuery,
  ]);

  const handleOpenBookmark = useCallback(
    async (bookmark: Bookmark, disposition: 'new-tab' | 'background-tab' | 'current-tab') => {
      const { stats } = await sendBackgroundRequest({
        type: 'OPEN_BOOKMARK',
        url: bookmark.url,
        disposition,
      });
      setStatsMap((prev) => ({
        ...prev,
        [stats.canonicalUrl]: stats,
      }));
      if (disposition !== 'background-tab') {
        requestAnimatedClose('explicit');
      }
    },
    [requestAnimatedClose],
  );

  const handleBookmarkCurrentPage = async () => {
    await sendBackgroundRequest({
      type: 'BOOKMARK_CURRENT_PAGE',
      title: document.title || window.location.href,
      url: window.location.href,
    });
    setJustBookmarked(true);
    await refreshView();
    window.setTimeout(() => setJustBookmarked(false), 1800);
  };

  const blurEmptySearch = () => {
    if (searchQuery.trim().length > 0 || !searchFocused) {
      return;
    }
    setSearchFocused(false);
    searchInputRef.current?.blur();
  };

  const openTopFolder = useCallback(
    (folder: FolderTargetMeta, el: HTMLElement) => {
      cancelHoverDismiss();
      blurEmptySearch();
      setContextMenu(null);
      const rect = el.getBoundingClientRect();
      setActiveFolder({
        folder,
        rect: { top: rect.top, left: rect.left, right: rect.right, bottom: rect.bottom },
      });
      setActiveKeyboardDepth(0);
    },
    [cancelHoverDismiss],
  );

  const handleTopBarMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!activeFolder || dragItem || inlineRename || contextMenu) {
      return;
    }
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-bsb-folder-trigger="true"]')) {
      return;
    }
    const trigger = activeFolder.rect;
    if (e.clientY >= trigger.bottom) {
      const panelEl = rootContainerRef.current?.querySelector<HTMLElement>(
        '[data-bsb-panel="true"][data-bsb-depth="0"]:not([data-bsb-state="exiting"])',
      );
      const panelRect = panelEl?.getBoundingClientRect();
      const minX = panelRect ? Math.min(trigger.left, panelRect.left) : trigger.left;
      const maxX = panelRect ? Math.max(trigger.right, panelRect.right) : trigger.right;
      if (e.clientX >= minX && e.clientX <= maxX) {
        return;
      }
    }
    if (e.clientY < trigger.top && e.clientX >= trigger.left && e.clientX <= trigger.right) {
      return;
    }
    setActiveFolder(null);
  };

  const handleTopBarMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (prefs.searchBarMode !== 'icon' || !searchExpanded || searchQuery.trim().length > 0) {
      return;
    }
    const target = e.target as HTMLElement | null;
    if (!target || searchSlotRef.current?.contains(target)) {
      return;
    }
    if (stripScrollRef.current?.contains(target) && target !== stripScrollRef.current) {
      return;
    }
    setSearchExpanded(false);
    setSearchFocused(false);
    searchInputRef.current?.blur();
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editModal) {
      return;
    }
    await sendBackgroundRequest({
      type: 'UPDATE_BOOKMARK',
      id: editModal.bookmark.id,
      title: editModal.title,
      url: editModal.url,
    });
    setEditModal(null);
    await refreshView();
  };

  const handleConfirmDelete = useCallback(async () => {
    if (!deleteConfirm) {
      return;
    }
    if (deleteConfirm.kind === 'folder') {
      const targetFolder = deleteConfirm.folder;
      const res = await sendBackgroundRequest({
        type: 'DELETE_BOOKMARK_FOLDER',
        folderId: targetFolder.id,
      });
      if (activeFolder?.folder.id === targetFolder.id) {
        setActiveFolder(null);
      }
      setDeleteConfirm(null);
      if (res.deleted) {
        await refreshView();
        pushNotice(dict.folderDeletedNotice(targetFolder.title));
      }
      return;
    }
    await sendBackgroundRequest({ type: 'DELETE_BOOKMARK', id: deleteConfirm.bookmark.id });
    setDeleteConfirm(null);
    await refreshView();
  }, [activeFolder?.folder.id, deleteConfirm, dict, pushNotice, refreshView]);

  // --- Inline Rename (Privacy Alias & Newly Merged Folder) ---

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
        const nextSummary = await sendBackgroundRequest({
          type: 'RENAME_PRIVACY_MASK',
          canonicalUrl: current.canonicalUrl,
          aliasTitle: trimmed,
        });
        setPrivacy(nextSummary);
        setFolderRevision((n) => n + 1);
        return;
      }
      if (current.kind === 'folder') {
        await sendBackgroundRequest({
          type: 'RENAME_BOOKMARK_FOLDER',
          folderId: current.id,
          title: trimmed,
        });
        setActiveFolder((prev) =>
          prev && prev.folder.id === current.id
            ? { ...prev, folder: { ...prev.folder, title: trimmed } }
            : prev,
        );
        await refreshView();
      }
    } finally {
      renameCommittingRef.current = false;
    }
  }, [inlineRename, refreshView]);

  const cancelInlineRename = useCallback(() => {
    setInlineRename(null);
  }, []);

  // --- Privacy Mask Actions ---

  const applyMaskAndFocus = useCallback(async (bookmark: Bookmark) => {
    const res = await sendBackgroundRequest({
      type: 'MASK_BOOKMARK',
      canonicalUrl: bookmark.canonicalUrl,
    });
    setPrivacy(res.summary);
    setInlineRename({
      kind: 'privacy',
      id: bookmark.id,
      canonicalUrl: bookmark.canonicalUrl,
      value: res.entry.aliasTitle,
    });
  }, []);

  const handleMarkPrivacyClick = async (bookmark: Bookmark) => {
    setContextMenu(null);
    if (!privacy.configured) {
      setPrivacyModal({ mode: 'setup', bookmark });
      return;
    }
    await applyMaskAndFocus(bookmark);
  };

  const handleUnmarkPrivacyClick = async (bookmark: Bookmark) => {
    setContextMenu(null);
    const graceActive = privacy.authPolicy === 'grace-2m' && privacy.graceUntil > Date.now();
    if (graceActive) {
      const res = await sendBackgroundRequest({
        type: 'UNMASK_BOOKMARK',
        canonicalUrl: bookmark.canonicalUrl,
      });
      setPrivacy(res.summary);
      if (res.ok) {
        return;
      }
    }
    setPrivacyModal({ mode: 'verify-unmask', bookmark });
  };

  const handleEditBookmarkClick = (bookmark: Bookmark) => {
    setContextMenu(null);
    const masked = Boolean(privacyMasks[bookmark.canonicalUrl]);
    const graceActive = privacy.authPolicy === 'grace-2m' && privacy.graceUntil > Date.now();
    if (masked && !graceActive) {
      setPrivacyModal({ mode: 'verify-edit', bookmark });
      return;
    }
    setEditModal({
      bookmark,
      title: bookmark.title,
      url: bookmark.url,
    });
  };

  const handleSetupPrivacyPassword = async (password: string, bindPin: boolean) => {
    const targetBookmark = privacyModal?.bookmark;
    const summary = await sendBackgroundRequest({
      type: 'SETUP_PRIVACY_PASSWORD',
      password,
    });
    setPrivacy(summary);
    if (bindPin) {
      const pinRes = await sendBackgroundRequest({
        type: 'START_PRIVACY_WEBAUTHN_POPUP',
        mode: 'register',
      });
      setPrivacy(pinRes.summary);
    }
    setPrivacyModal(null);
    if (targetBookmark) {
      await applyMaskAndFocus(targetBookmark);
    }
  };

  const handleVerifyPrivacyPassword = async (password: string): Promise<boolean> => {
    if (!privacyModal) {
      return false;
    }
    const { mode, bookmark } = privacyModal;
    if (mode === 'verify-unmask') {
      const res = await sendBackgroundRequest({
        type: 'UNMASK_BOOKMARK',
        canonicalUrl: bookmark.canonicalUrl,
        password,
      });
      setPrivacy(res.summary);
      if (!res.ok) {
        return false;
      }
      setPrivacyModal(null);
      return true;
    }

    const verifyRes = await sendBackgroundRequest({
      type: 'VERIFY_PRIVACY_PASSWORD',
      password,
    });
    setPrivacy(verifyRes.summary);
    if (!verifyRes.ok) {
      return false;
    }
    setPrivacyModal(null);
    setEditModal({
      bookmark,
      title: bookmark.title,
      url: bookmark.url,
    });
    return true;
  };

  const handleTriggerSystemPin = async (): Promise<{ readonly ok: boolean; readonly error?: string }> => {
    if (!privacyModal) {
      return { ok: false };
    }
    const { mode, bookmark } = privacyModal;
    const res = await sendBackgroundRequest({
      type: 'START_PRIVACY_WEBAUTHN_POPUP',
      mode: 'verify',
    });
    setPrivacy(res.summary);
    if (!res.ok) {
      return {
        ok: false,
        error: res.cancelled ? dict.privacySystemPinFailed : res.error || dict.privacySystemPinFailed,
      };
    }
    if (mode === 'verify-unmask') {
      const unmaskRes = await sendBackgroundRequest({
        type: 'UNMASK_BOOKMARK',
        canonicalUrl: bookmark.canonicalUrl,
        authToken: res.authToken,
      });
      setPrivacy(unmaskRes.summary);
      if (!unmaskRes.ok) {
        return { ok: false, error: dict.privacySystemPinFailed };
      }
      setPrivacyModal(null);
      return { ok: true };
    }

    setPrivacyModal(null);
    setEditModal({
      bookmark,
      title: bookmark.title,
      url: bookmark.url,
    });
    return { ok: true };
  };

  // --- Drag-and-Drop Handlers (ADR-0011) ---

  const getDragItem = useCallback(() => dragItemRef.current, []);

  const handleStartDrag = useCallback(
    (payload: DragPayload) => {
      cancelHoverDismiss();
      setContextMenu(null);
      dragItemRef.current = payload;
      setDragItem(payload);
    },
    [cancelHoverDismiss],
  );

  const handleEndDrag = useCallback(() => {
    clearSpringOpenTimer();
    dragItemRef.current = null;
    setDragItem(null);
    setDropHint(null);
  }, [clearSpringOpenTimer]);

  const handleDropOnNode = useCallback(
    async (
      targetNode: TopBarStripItem,
      zone: 'before' | 'after' | 'center',
      inFolderPanel: boolean,
    ) => {
      const currentDrag = dragItemRef.current;
      clearSpringOpenTimer();
      dragItemRef.current = null;
      setDragItem(null);
      setDropHint(null);

      if (!currentDrag || currentDrag.id === targetNode.id) {
        return;
      }

      if (zone === 'center') {
        if (targetNode.kind === 'folder') {
          const res = await sendBackgroundRequest({
            type: 'MOVE_BOOKMARK_INTO_FOLDER',
            draggedId: currentDrag.id,
            targetFolderId: targetNode.id,
          });
          if (res.moved) {
            await refreshView();
          }
          return;
        }
        if (currentDrag.kind === 'bookmark' && targetNode.kind === 'bookmark') {
          const created = await sendBackgroundRequest({
            type: 'MERGE_BOOKMARKS_TO_FOLDER',
            draggedId: currentDrag.id,
            targetId: targetNode.id,
            defaultTitle: dict.dndNewFolderDefault,
          });
          if (created) {
            await refreshView();
            setInlineRename({
              kind: 'folder',
              id: created.folderId,
              value: created.title,
            });
          }
          return;
        }
        return;
      }

      const res = await sendBackgroundRequest({
        type: 'MOVE_BOOKMARK_RELATIVE',
        draggedId: currentDrag.id,
        targetId: targetNode.id,
        position: zone,
      });

      if (!res.moved) {
        return;
      }

      if (inFolderPanel && prefs.sortMode !== 'native') {
        const updatedPrefs = await sendBackgroundRequest({
          type: 'UPDATE_PREFERENCES',
          patch: { sortMode: 'native' },
        });
        setView((prev) => ({ ...prev, preferences: updatedPrefs }));
        pushNotice(dict.dndSwitchedToNativeToast);
      }

      await refreshView();
    },
    [
      clearSpringOpenTimer,
      dict.dndNewFolderDefault,
      dict.dndSwitchedToNativeToast,
      dragItem,
      prefs.sortMode,
      pushNotice,
      refreshView,
    ],
  );

  const handleStripDragOver = (node: TopBarStripItem, e: React.DragEvent<HTMLElement>) => {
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

    if (node.kind === 'folder' && zone === 'center') {
      if (springOpenTargetIdRef.current !== node.id) {
        clearSpringOpenTimer();
        springOpenTargetIdRef.current = node.id;
        const el = e.currentTarget;
        const targetMeta: FolderTargetMeta = {
          id: node.id,
          folderIds: [node.id],
          rootSlot: node.rootSlot,
          title: node.title,
        };
        springOpenTimerRef.current = window.setTimeout(() => {
          springOpenTimerRef.current = null;
          openTopFolder(targetMeta, el);
        }, DRAG_SPRING_OPEN_MS);
      }
      return;
    }
    if (springOpenTargetIdRef.current === node.id) {
      clearSpringOpenTimer();
    }
  };

  const handleStripDrop = (node: TopBarStripItem, e: React.DragEvent<HTMLElement>) => {
    const activeDrag = dragItemRef.current;
    if (!activeDrag || activeDrag.id === node.id) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientX - rect.left) / Math.max(1, rect.width);
    const zone = resolveDropZone(ratio, activeDrag.kind, node.kind);
    handleDropOnNode(node, zone, false).catch(() => undefined);
  };

  const getStripDropClass = (targetId: string): string => {
    if (!dropHint || dropHint.targetId !== targetId) {
      return '';
    }
    if (dropHint.zone === 'center') {
      return 'bsb-drop-center';
    }
    return dropHint.zone === 'before' ? 'bsb-drop-before-x' : 'bsb-drop-after-x';
  };

  const showSearchInput = prefs.searchBarMode === 'input' || searchExpanded;
  const ctxMask =
    retainedCtx?.kind === 'bookmark' ? privacyMasks[retainedCtx.bookmark.canonicalUrl] : undefined;
  const deleteConfirmTarget: DeleteConfirmTarget | null = (() => {
    if (!deleteConfirm) {
      return null;
    }
    if (deleteConfirm.kind === 'folder') {
      return {
        kind: 'folder',
        title: deleteConfirm.folder.title,
      };
    }
    const mask = privacyMasks[deleteConfirm.bookmark.canonicalUrl];
    return {
      kind: 'bookmark',
      title: mask ? mask.aliasTitle : deleteConfirm.bookmark.title,
      ...(mask ? {} : { subtitle: deleteConfirm.bookmark.url }),
    };
  })();

  return (
    <div
      ref={rootContainerRef}
      data-bsb-theme={resolvedTheme}
      data-bsb-closing={isClosing ? 'true' : undefined}
      className="bsb-root fixed inset-0 pointer-events-none"
      style={{ zIndex: 2147483638 }}
      onClick={() => setContextMenu(null)}
    >
      {/* Main TopBar Strip (~53px visible height for comfortable horizontal sweep) */}
      <div
        ref={topBarRef}
        onMouseEnter={cancelHoverDismiss}
        onMouseMove={handleTopBarMouseMove}
        onMouseDown={handleTopBarMouseDown}
        style={{
          backgroundColor: 'var(--bsb-surface)',
          borderColor: 'var(--bsb-border)',
          boxShadow: 'var(--bsb-shadow)',
          backdropFilter: 'blur(18px)',
        }}
        className="bsb-animate-topbar pointer-events-auto fixed top-0 left-0 right-0 border-b px-3.5 py-2.5 flex items-start gap-2 select-none"
      >
        {/* Left Search Slot */}
        <div
          ref={searchSlotRef}
          onMouseEnter={() => {
            if (!dragItem) {
              setActiveFolder(null);
            }
          }}
          className="shrink-0 flex items-center"
        >
          <div data-expanded={showSearchInput ? 'true' : 'false'} className="bsb-search-shell">
            <button
              type="button"
              aria-label={dict.searchPlaceholder}
              aria-expanded={showSearchInput}
              onClick={() => {
                setActiveFolder(null);
                if (!showSearchInput) {
                  setSearchExpanded(true);
                  setSearchFocused(true);
                }
                requestAnimationFrame(() => searchInputRef.current?.focus({ preventScroll: true }));
              }}
              className={`w-[30px] h-[30px] shrink-0 inline-flex items-center justify-center cursor-pointer ${
                showSearchInput ? 'text-[var(--bsb-muted)]' : 'text-current'
              }`}
            >
              <Search size={15} />
            </button>
            <div aria-hidden={!showSearchInput} className="bsb-search-field">
              <input
                ref={searchInputRef}
                type="text"
                tabIndex={showSearchInput ? 0 : -1}
                value={searchQuery}
                onFocus={() => {
                  setSearchFocused(true);
                  cancelHoverDismiss();
                }}
                onBlur={() => setSearchFocused(false)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (e.target.value.trim().length > 0) {
                    setActiveFolder(null);
                  }
                }}
                placeholder={dict.searchPlaceholder}
                className="w-full min-w-0 bg-transparent text-[12.5px] text-[var(--bsb-fg)] placeholder:text-[var(--bsb-muted)] outline-none"
              />
              {searchQuery.length > 0 || prefs.searchBarMode === 'icon' ? (
                <button
                  type="button"
                  tabIndex={showSearchInput ? 0 : -1}
                  aria-label={dict.clearSearch}
                  onClick={() => {
                    setSearchQuery('');
                    if (prefs.searchBarMode === 'icon') {
                      setSearchExpanded(false);
                      setSearchFocused(false);
                      searchInputRef.current?.blur();
                    }
                  }}
                  className="shrink-0 text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] cursor-pointer"
                >
                  <X size={13} />
                </button>
              ) : null}
            </div>
          </div>
        </div>

        <div style={{ backgroundColor: 'var(--bsb-border)' }} className="w-px h-5 shrink-0 mt-1.5" />

        {/* Toolbar Native-Order Strip */}
        <div
          ref={stripScrollRef}
          onDragOver={(e) => {
            const toolbarParentId = view.toolbarItems[0]?.parentId;
            if (!dragItemRef.current || !toolbarParentId || e.target !== e.currentTarget) {
              return;
            }
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            setDropHint(null);
          }}
          onDrop={(e) => {
            const toolbarParentId = view.toolbarItems[0]?.parentId;
            if (!dragItemRef.current || !toolbarParentId || e.target !== e.currentTarget) {
              return;
            }
            e.preventDefault();
            e.stopPropagation();
            handleDropOnNode(
              {
                kind: 'folder',
                id: toolbarParentId,
                parentId: '',
                rootSlot: 'toolbar',
                title: dict.rootToolbar,
                dateAdded: 0,
                index: 0,
                childCount: view.toolbarItems.length,
              },
              'center',
              false,
            ).catch(() => undefined);
          }}
          className={`bsb-scroll flex-1 min-w-0 flex items-center gap-1 ${
            prefs.topBarRowMode === 'wrap' ? 'flex-wrap' : 'flex-nowrap overflow-x-auto overflow-y-hidden'
          }`}
        >
          {view.toolbarItems.map((node: TopBarStripItem) => {
            const isDragging = dragItem?.id === node.id;
            const isRenamingThis = inlineRename?.id === node.id;
            const dropClass = getStripDropClass(node.id);

            if (node.kind === 'folder') {
              const isOpen = activeFolder?.folder.id === node.id;
              const targetMeta: FolderTargetMeta = {
                id: node.id,
                folderIds: [node.id],
                rootSlot: node.rootSlot,
                title: node.title,
              };
              return (
                <div
                  key={node.id}
                  role="button"
                  tabIndex={0}
                  data-bsb-folder-trigger="true"
                  data-open={isOpen ? 'true' : undefined}
                  draggable={!isRenamingThis}
                  onDragStart={(e) => {
                    e.stopPropagation();
                    e.dataTransfer.setData('text/plain', node.id);
                    e.dataTransfer.effectAllowed = 'move';
                    handleStartDrag({ id: node.id, kind: 'folder', parentId: node.parentId });
                  }}
                  onDragOver={(e) => handleStripDragOver(node, e)}
                  onDragLeave={() => {
                    if (springOpenTargetIdRef.current === node.id) {
                      clearSpringOpenTimer();
                    }
                  }}
                  onDrop={(e) => handleStripDrop(node, e)}
                  onDragEnd={handleEndDrag}
                  onMouseEnter={(e) => {
                    if (!dragItem && !inlineRename && !contextMenu) {
                      openTopFolder(targetMeta, e.currentTarget);
                    }
                  }}
                  onClick={(e) => {
                    if (isRenamingThis) {
                      return;
                    }
                    openTopFolder(targetMeta, e.currentTarget);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setContextMenu({
                      kind: 'folder',
                      folder: node,
                      source: 'strip',
                      x: e.clientX,
                      y: e.clientY,
                    });
                  }}
                  className={`bsb-topbar-item shrink-0 h-8 inline-flex items-center gap-1.5 px-2.5 rounded-lg border text-[12.5px] font-medium cursor-pointer ${
                    isDragging ? 'bsb-dragging' : ''
                  } ${dropClass}`}
                >
                  <FolderIcon size={14} className="shrink-0 text-[var(--bsb-accent)]" />
                  {isRenamingThis && inlineRename?.kind === 'folder' ? (
                    <input
                      ref={stripRenameInputRef}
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
                      className="w-[128px] h-6 px-1.5 rounded border text-[12px] font-medium text-[var(--bsb-fg)] outline-none"
                    />
                  ) : (
                    <span className="max-w-[152px] truncate">{node.title}</span>
                  )}
                </div>
              );
            }

            const mask = privacyMasks[node.canonicalUrl];
            const displayTitle = mask ? mask.aliasTitle : node.title;
            return (
              <div
                key={node.id}
                role="button"
                tabIndex={0}
                title={mask ? displayTitle : `${node.title}\n${node.url}`}
                draggable={!isRenamingThis}
                onDragStart={(e) => {
                  e.stopPropagation();
                  e.dataTransfer.setData('text/plain', node.id);
                  e.dataTransfer.effectAllowed = 'move';
                  handleStartDrag({ id: node.id, kind: 'bookmark', parentId: node.parentId });
                }}
                onDragOver={(e) => handleStripDragOver(node, e)}
                onDrop={(e) => handleStripDrop(node, e)}
                onDragEnd={handleEndDrag}
                onMouseEnter={() => {
                  if (!dragItem && !inlineRename && !contextMenu) {
                    setActiveFolder(null);
                    blurEmptySearch();
                  }
                }}
                onClick={(e) => {
                  if (isRenamingThis) {
                    return;
                  }
                  e.preventDefault();
                  handleOpenBookmark(node, e.ctrlKey || e.metaKey ? 'background-tab' : 'new-tab');
                }}
                onAuxClick={(e) => {
                  if (isRenamingThis || e.button !== 1) {
                    return;
                  }
                  e.preventDefault();
                  handleOpenBookmark(node, 'background-tab');
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setContextMenu({ kind: 'bookmark', bookmark: node, x: e.clientX, y: e.clientY });
                }}
                className={`bsb-topbar-item shrink-0 h-8 inline-flex items-center gap-1.5 px-2.5 rounded-lg border text-[12.5px] cursor-pointer ${
                  isDragging ? 'bsb-dragging' : ''
                } ${dropClass}`}
              >
                <BookmarkIcon
                  url={node.url}
                  title={displayTitle}
                  cachedFavicons={faviconsMap}
                  isFirefox={view.isFirefox}
                  size={15}
                  privacyMask={mask}
                />
                {isRenamingThis && inlineRename?.kind === 'privacy' ? (
                  <input
                    ref={stripRenameInputRef}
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
                    className="w-[128px] h-6 px-1.5 rounded border text-[12px] font-medium text-[var(--bsb-fg)] outline-none"
                  />
                ) : (
                  <span className="max-w-[144px] truncate">{displayTitle}</span>
                )}
              </div>
            );
          })}
        </div>

        {/* Trailing Non-Empty RootSlots + Actions */}
        <div className="shrink-0 flex items-center gap-1">
          {view.trailingRoots.length > 0 ? (
            <>
              <div style={{ backgroundColor: 'var(--bsb-border)' }} className="w-px h-5 mx-0.5" />
              {view.trailingRoots.map((root) => {
                const targetId = `slot:${root.slot}`;
                const primaryFolderId = root.folderIds[0];
                const isOpen = activeFolder?.folder.id === targetId;
                const targetMeta: FolderTargetMeta = {
                  id: targetId,
                  folderIds: root.folderIds,
                  rootSlot: root.slot,
                  title: root.title,
                };
                const isDropTarget = dropHint?.targetId === targetId && dropHint.zone === 'center';
                return (
                  <button
                    key={root.slot}
                    type="button"
                    data-bsb-folder-trigger="true"
                    data-open={isOpen ? 'true' : undefined}
                    onDragOver={(e) => {
                      if (!dragItemRef.current || !primaryFolderId) {
                        return;
                      }
                      e.preventDefault();
                      e.stopPropagation();
                      e.dataTransfer.dropEffect = 'move';
                      setDropHint({ targetId, zone: 'center', axis: 'x' });
                      if (springOpenTargetIdRef.current !== targetId) {
                        clearSpringOpenTimer();
                        springOpenTargetIdRef.current = targetId;
                        const el = e.currentTarget;
                        springOpenTimerRef.current = window.setTimeout(() => {
                          springOpenTimerRef.current = null;
                          openTopFolder(targetMeta, el);
                        }, DRAG_SPRING_OPEN_MS);
                      }
                    }}
                    onDragLeave={() => {
                      if (springOpenTargetIdRef.current === targetId) {
                        clearSpringOpenTimer();
                      }
                    }}
                    onDrop={(e) => {
                      if (!dragItemRef.current || !primaryFolderId) {
                        return;
                      }
                      e.preventDefault();
                      e.stopPropagation();
                      handleDropOnNode(
                        {
                          kind: 'folder',
                          id: primaryFolderId,
                          parentId: '',
                          rootSlot: root.slot,
                          title: root.title,
                          dateAdded: 0,
                          index: 0,
                          childCount: root.itemCount,
                        },
                        'center',
                        false,
                      ).catch(() => undefined);
                    }}
                    onMouseEnter={(e) => {
                      if (!dragItem && !inlineRename && !contextMenu) {
                        openTopFolder(targetMeta, e.currentTarget);
                      }
                    }}
                    onClick={(e) => openTopFolder(targetMeta, e.currentTarget)}
                    className={`bsb-topbar-root h-8 inline-flex items-center gap-1.5 px-2.5 rounded-lg border text-[12px] font-medium cursor-pointer ${
                      isDropTarget ? 'bsb-drop-center' : ''
                    }`}
                  >
                    <FolderIcon size={13} />
                    <span>{root.title}</span>
                  </button>
                );
              })}
            </>
          ) : null}

          <div style={{ backgroundColor: 'var(--bsb-border)' }} className="w-px h-5 mx-0.5" />

          <button
            type="button"
            onMouseEnter={() => {
              if (!dragItem) {
                setActiveFolder(null);
              }
            }}
            onClick={handleBookmarkCurrentPage}
            title={dict.bookmarkCurrentPage}
            data-saved={view.currentPageSaved || justBookmarked ? 'true' : undefined}
            className="bsb-topbar-action h-8 inline-flex items-center gap-1.5 px-2.5 rounded-lg text-[12px] font-medium cursor-pointer"
          >
            {view.currentPageSaved || justBookmarked ? <BookmarkCheck size={14} /> : <BookmarkPlus size={14} />}
            <span className="hidden sm:inline">
              {justBookmarked || view.currentPageSaved ? dict.bookmarked : dict.bookmarkCurrentPage}
            </span>
          </button>

          <button
            type="button"
            onMouseEnter={() => {
              if (!dragItem) {
                setActiveFolder(null);
              }
            }}
            onClick={() => {
              sendBackgroundRequest({ type: 'OPEN_WORKBENCH', hash: 'library' }).catch(() => undefined);
              requestAnimatedClose('explicit');
            }}
            title={dict.openWorkbench}
            className="bsb-topbar-action h-8 w-8 inline-flex items-center justify-center rounded-lg cursor-pointer"
          >
            <LayoutGrid size={15} />
          </button>
        </div>
      </div>

      {/* Transient TopBar Feedback Toast (e.g. switched to Native Order after manual reorder) */}
      {toastPresence.mounted && retainedToast ? (
        <div
          data-bsb-motion="banner"
          data-bsb-state={toastPresence.state}
          style={{
            top: topBarBottom + 10,
            zIndex: 2147483646,
            backgroundColor: 'var(--bsb-surface-solid)',
            borderColor: 'var(--bsb-border-strong)',
            boxShadow: 'var(--bsb-shadow)',
          }}
          className="bsb-motion pointer-events-none fixed left-1/2 -translate-x-1/2 px-3.5 py-1.5 rounded-full border text-[12px] font-medium text-[var(--bsb-fg)] whitespace-nowrap"
        >
          {retainedToast}
        </div>
      ) : null}

      {/* Multi-column Folder Panel + Recursive Click-to-Toggle SubfolderFlyouts */}
      {folderPresence.mounted && retainedFolder ? (
        <div className="pointer-events-auto" onMouseEnter={cancelHoverDismiss}>
          <FolderPanel
            key={retainedFolder.folder.id}
            folder={retainedFolder.folder}
            depth={0}
            revision={folderRevision}
            anchorRect={retainedFolder.rect}
            topBarBottom={topBarBottom}
            sortMode={prefs.sortMode}
            liveStats={statsMap}
            favicons={faviconsMap}
            privacyMasks={privacyMasks}
            isFirefox={view.isFirefox}
            locale={prefs.locale}
            activeKeyboardDepth={activeKeyboardDepth}
            inlineRename={inlineRename}
            dragItem={dragItem}
            getDragItem={getDragItem}
            dropHint={dropHint}
            loadFolderChildren={loadFolderChildren}
            getCachedFolderChildren={getCachedFolderChildren}
            onFocusDepthChange={setActiveKeyboardDepth}
            onOpenBookmark={handleOpenBookmark}
            onContextMenuBookmark={(bookmark, x, y) =>
              setContextMenu({ kind: 'bookmark', bookmark, x, y })
            }
            onContextMenuFolder={(folder, x, y) =>
              setContextMenu({ kind: 'folder', folder, source: 'panel', x, y })
            }
            onChangeInlineRename={(value) => {
              setInlineRename((prev) => (prev ? { ...prev, value } : null));
            }}
            onCommitInlineRename={() => {
              commitInlineRename().catch(() => undefined);
            }}
            onCancelInlineRename={cancelInlineRename}
            onStartDrag={handleStartDrag}
            onUpdateDropHint={setDropHint}
            onDropOnNode={(node, zone, inPanel) => {
              handleDropOnNode(node, zone, inPanel).catch(() => undefined);
            }}
            onEndDrag={handleEndDrag}
            onCloseSelf={() => {
              setActiveFolder(null);
              setActiveKeyboardDepth(-1);
            }}
            onPanelMouseEnter={cancelHoverDismiss}
            motionState={folderPresence.state}
          />
        </div>
      ) : null}

      {/* Live Multi-column Search Results Panel */}
      {searchPresence.mounted ? (
        <div
          ref={searchPanelRef}
          data-bsb-panel="true"
          data-bsb-motion="dropdown"
          data-bsb-state={searchPresence.state}
          onMouseEnter={cancelHoverDismiss}
          style={{
            top: topBarBottom,
            left: 12,
            right: 12,
            maxHeight: Math.max(240, window.innerHeight - topBarBottom - 20),
            backgroundColor: 'var(--bsb-surface)',
            borderColor: 'var(--bsb-border)',
            boxShadow: 'var(--bsb-shadow)',
            backdropFilter: 'blur(18px)',
            zIndex: 2147483641,
          }}
          className="bsb-motion pointer-events-auto fixed rounded-b-xl border border-t-0 flex flex-col overflow-hidden"
        >
          <div
            style={{
              backgroundColor: 'var(--bsb-surface-subtle)',
              borderColor: 'var(--bsb-border)',
            }}
            className="flex items-center justify-between px-3 py-2 border-b text-[11.5px] text-[var(--bsb-muted)]"
          >
            <span className="tabular-nums">{dict.itemsCount(searchMatches.length)}</span>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="bsb-btn hover:text-[var(--bsb-fg)] cursor-pointer"
            >
              {dict.clearSearch}
            </button>
          </div>
          {searchMatches.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--bsb-muted)]">{dict.noSearchResults}</div>
          ) : (
            <div
              ref={searchScrollRef}
              className="bsb-scroll overflow-y-auto p-2.5 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-1.5"
            >
              {searchMatches.map((entry) => {
                const mask = privacyMasks[entry.bookmark.canonicalUrl];
                const displayTitle = mask ? mask.aliasTitle : entry.bookmark.title;
                const isRenamingThis =
                  inlineRename?.kind === 'privacy' && inlineRename.id === entry.bookmark.id;
                const visits = getTotalVisits(statsMap[entry.bookmark.canonicalUrl]);
                return (
                  <div
                    key={entry.bookmark.id}
                    role="button"
                    tabIndex={0}
                    title={mask ? displayTitle : `${entry.bookmark.title}\n${entry.bookmark.url}`}
                    onClick={(e) => {
                      if (isRenamingThis) {
                        return;
                      }
                      e.preventDefault();
                      handleOpenBookmark(entry.bookmark, e.ctrlKey || e.metaKey ? 'background-tab' : 'new-tab');
                    }}
                    onAuxClick={(e) => {
                      if (isRenamingThis || e.button !== 1) {
                        return;
                      }
                      e.preventDefault();
                      handleOpenBookmark(entry.bookmark, 'background-tab');
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setContextMenu({ kind: 'bookmark', bookmark: entry.bookmark, x: e.clientX, y: e.clientY });
                    }}
                    className="bsb-panel-item flex items-center gap-2 px-2.5 py-2 rounded-lg border text-left cursor-pointer"
                  >
                    <BookmarkIcon
                      url={entry.bookmark.url}
                      title={displayTitle}
                      cachedFavicons={faviconsMap}
                      isFirefox={view.isFirefox}
                      size={16}
                      privacyMask={mask}
                    />
                    <span className="min-w-0 flex-1">
                      {isRenamingThis && inlineRename ? (
                        <input
                          ref={stripRenameInputRef}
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
                        <span className="block truncate text-[12.5px] font-medium text-[var(--bsb-fg)]">
                          {displayTitle}
                        </span>
                      )}
                      <span className="mt-0.5 flex items-center gap-2 text-[10.5px] text-[var(--bsb-muted)]">
                        <span className="truncate">{entry.folderLabel}</span>
                        {visits > 0 ? (
                          <span className="shrink-0 text-[var(--bsb-accent)] tabular-nums">
                            {dict.visitsCount(visits)}
                          </span>
                        ) : null}
                      </span>
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {/* Lightweight Context Menu */}
      {ctxPresence.mounted && retainedCtx ? (
        <div
          data-bsb-motion="popover"
          data-bsb-state={ctxPresence.state}
          onMouseEnter={cancelHoverDismiss}
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'fixed',
            top: Math.min(
              retainedCtx.y,
              window.innerHeight - (retainedCtx.kind === 'folder' ? 160 : 280),
            ),
            left: Math.min(retainedCtx.x, window.innerWidth - 216),
            zIndex: 2147483647,
            backgroundColor: 'var(--bsb-surface-solid)',
            borderColor: 'var(--bsb-border-strong)',
            boxShadow: 'var(--bsb-shadow)',
          }}
          className="bsb-motion pointer-events-auto w-[208px] rounded-xl border p-1.5 text-[12px] text-[var(--bsb-fg)] space-y-0.5"
        >
          {retainedCtx.kind === 'folder' ? (
            <>
              <button
                type="button"
                onClick={async () => {
                  const targetFolder = retainedCtx.folder;
                  setContextMenu(null);
                  await sendBackgroundRequest({
                    type: 'BOOKMARK_CURRENT_PAGE',
                    title: document.title || window.location.href,
                    url: window.location.href,
                    parentId: targetFolder.id,
                  });
                  await refreshView();
                  pushNotice(dict.bookmarked);
                }}
                className="bsb-panel-item w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg border cursor-pointer text-left"
              >
                <BookmarkPlus size={13} className="text-[var(--bsb-muted)]" />
                <span>{dict.ctxBookmarkPageHere}</span>
              </button>

              <div style={{ backgroundColor: 'var(--bsb-border)' }} className="h-px my-1" />

              <button
                type="button"
                onClick={() => {
                  const targetFolder = retainedCtx.folder;
                  const fromStrip = retainedCtx.source === 'strip';
                  setContextMenu(null);
                  if (fromStrip && activeFolder?.folder.id === targetFolder.id) {
                    setActiveFolder(null);
                  }
                  setInlineRename({
                    kind: 'folder',
                    id: targetFolder.id,
                    value: targetFolder.title,
                  });
                }}
                className="bsb-panel-item w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg border cursor-pointer text-left"
              >
                <Pencil size={13} className="text-[var(--bsb-muted)]" />
                <span>{dict.ctxRenameFolder}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const targetFolder = retainedCtx.folder;
                  setContextMenu(null);
                  setDeleteConfirm({ kind: 'folder', folder: targetFolder });
                }}
                style={{ color: 'var(--bsb-danger)' }}
                className="bsb-btn w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--bsb-danger-soft)] cursor-pointer text-left"
              >
                <Trash2 size={13} />
                <span>{dict.ctxDeleteFolder}</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  handleOpenBookmark(retainedCtx.bookmark, 'current-tab');
                  setContextMenu(null);
                }}
                className="bsb-panel-item w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg border cursor-pointer text-left"
              >
                <ExternalLink size={13} className="text-[var(--bsb-muted)]" />
                <span>{dict.ctxOpenCurrent}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  handleOpenBookmark(retainedCtx.bookmark, 'background-tab');
                  setContextMenu(null);
                }}
                className="bsb-panel-item w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg border cursor-pointer text-left"
              >
                <ExternalLink size={13} className="text-[var(--bsb-muted)]" />
                <span>{dict.ctxOpenBackground}</span>
              </button>
              {!ctxMask ? (
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(retainedCtx.bookmark.url).catch(() => undefined);
                    setContextMenu(null);
                  }}
                  className="bsb-panel-item w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg border cursor-pointer text-left"
                >
                  <Copy size={13} className="text-[var(--bsb-muted)]" />
                  <span>{dict.ctxCopyUrl}</span>
                </button>
              ) : null}

              <div style={{ backgroundColor: 'var(--bsb-border)' }} className="h-px my-1" />

              {ctxMask ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setContextMenu(null);
                      setInlineRename({
                        kind: 'privacy',
                        id: retainedCtx.bookmark.id,
                        canonicalUrl: retainedCtx.bookmark.canonicalUrl,
                        value: ctxMask.aliasTitle,
                      });
                    }}
                    className="bsb-panel-item w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg border cursor-pointer text-left"
                  >
                    <Pencil size={13} className="text-[var(--bsb-muted)]" />
                    <span>{dict.ctxRenamePrivacy}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleUnmarkPrivacyClick(retainedCtx.bookmark).catch(() => undefined);
                    }}
                    className="bsb-panel-item w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg border cursor-pointer text-left"
                  >
                    <Eye size={13} className="text-[var(--bsb-accent)]" />
                    <span>{dict.ctxUnmarkPrivacy}</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    handleMarkPrivacyClick(retainedCtx.bookmark).catch(() => undefined);
                  }}
                  className="bsb-panel-item w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg border cursor-pointer text-left"
                >
                  <EyeOff size={13} className="text-[var(--bsb-accent)]" />
                  <span>{dict.ctxMarkPrivacy}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => handleEditBookmarkClick(retainedCtx.bookmark)}
                className="bsb-panel-item w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg border cursor-pointer text-left"
              >
                <Pencil size={13} className="text-[var(--bsb-muted)]" />
                <span>{dict.ctxEdit}</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  await sendBackgroundRequest({
                    type: 'RESET_URL_STATS',
                    canonicalUrl: retainedCtx.bookmark.canonicalUrl,
                  });
                  setStatsMap((prev) => {
                    const next = { ...prev };
                    delete next[retainedCtx.bookmark.canonicalUrl];
                    return next;
                  });
                  setContextMenu(null);
                  await refreshView();
                }}
                className="bsb-panel-item w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg border cursor-pointer text-left"
              >
                <RotateCcw size={13} className="text-[var(--bsb-muted)]" />
                <span>{dict.ctxResetStats}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const targetBookmark = retainedCtx.bookmark;
                  setContextMenu(null);
                  setDeleteConfirm({ kind: 'bookmark', bookmark: targetBookmark });
                }}
                style={{ color: 'var(--bsb-danger)' }}
                className="bsb-btn w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--bsb-danger-soft)] cursor-pointer text-left"
              >
                <Trash2 size={13} />
                <span>{dict.ctxDelete}</span>
              </button>
            </>
          )}
        </div>
      ) : null}

      {/* Inline Edit Dialog */}
      {editPresence.mounted && retainedEdit ? (
        <div
          data-bsb-motion="backdrop"
          data-bsb-state={editPresence.state}
          onMouseEnter={cancelHoverDismiss}
          className="bsb-motion pointer-events-auto fixed inset-0 flex items-center justify-center bg-black/35 backdrop-blur-xs"
          style={{ zIndex: 2147483647 }}
          onClick={() => setEditModal(null)}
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
            className="bsb-motion w-[380px] rounded-2xl border p-4 space-y-3 text-[12.5px]"
          >
            <div className="font-semibold text-[14px]">{dict.editBookmarkTitle}</div>
            <label className="block space-y-1">
              <span className="text-[11.5px] text-[var(--bsb-muted)]">{dict.fieldTitle}</span>
              <input
                type="text"
                required
                value={retainedEdit.title}
                onChange={(e) => setEditModal({ ...retainedEdit, title: e.target.value })}
                style={{
                  backgroundColor: 'var(--bsb-surface-subtle)',
                  borderColor: 'var(--bsb-border-strong)',
                }}
                className="bsb-input w-full h-9 px-3 rounded-lg border text-[var(--bsb-fg)] outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11.5px] text-[var(--bsb-muted)]">{dict.fieldUrl}</span>
              <input
                type="url"
                required
                value={retainedEdit.url}
                onChange={(e) => setEditModal({ ...retainedEdit, url: e.target.value })}
                style={{
                  backgroundColor: 'var(--bsb-surface-subtle)',
                  borderColor: 'var(--bsb-border-strong)',
                }}
                className="bsb-input w-full h-9 px-3 rounded-lg border text-[var(--bsb-fg)] font-mono text-[11.5px] outline-none"
              />
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditModal(null)}
                style={{ borderColor: 'var(--bsb-border-strong)' }}
                className="bsb-btn px-3 py-1.5 rounded-lg border text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] cursor-pointer"
              >
                {dict.cancel}
              </button>
              <button
                type="submit"
                style={{
                  backgroundColor: 'var(--bsb-accent)',
                  color: 'var(--bsb-accent-fg)',
                }}
                className="bsb-btn px-3.5 py-1.5 rounded-lg font-medium cursor-pointer"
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
        locale={prefs.locale}
        webAuthnBound={privacy.webAuthnBound}
        showBindPinOption={!view.isFirefox}
        onSetupPassword={handleSetupPrivacyPassword}
        onVerifyPassword={handleVerifyPrivacyPassword}
        onTriggerSystemPin={handleTriggerSystemPin}
        onClose={() => setPrivacyModal(null)}
        onMouseEnter={cancelHoverDismiss}
      />

      {/* Delete Confirmation Modal */}
      <DeleteConfirmModal
        target={deleteConfirmTarget}
        locale={prefs.locale}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteConfirm(null)}
        onMouseEnter={cancelHoverDismiss}
      />
    </div>
  );
}
