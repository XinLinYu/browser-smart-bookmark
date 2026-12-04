import { browser, type Browser } from 'wxt/browser';
import { extractOrigin, toCanonicalUrl } from '../src/domain/canonical-url';
import { flattenRootTrees } from '../src/domain/dedup';
import { searchBookmarks } from '../src/domain/search';
import { recordVisit } from '../src/domain/stats';
import type {
  CanonicalUrl,
  TopBarFolderChildrenResponse,
  TopBarInitialView,
  TopBarSearchResponse,
  UrlStats,
} from '../src/domain/types';
import {
  createBookmarkInFolder,
  deleteBookmarksWithSnapshot,
  deleteFolderWithSnapshot,
  findFolderById,
  initBookmarkUrlIndexSync,
  loadRootTrees,
  loadTopBarFolderItems,
  loadTopBarInitialData,
  mergeBookmarksIntoNewFolder,
  moveBookmarkNodeIntoFolder,
  moveBookmarkNodeRelative,
  recordBookmarkUrlIndexRemove,
  recordBookmarkUrlIndexUpsert,
  renameBookmarkFolder,
  scheduleBookmarkUrlIndexRebuild,
} from '../src/infra/bookmarks-bridge';
import {
  db,
  getAllUrlStatsMap,
  getCachedFaviconsSubset,
  getUrlStatsSubset,
} from '../src/infra/db';
import { isFirefoxRuntime } from '../src/infra/favicon';
import type { BackgroundRequest, ContentScriptEvent } from '../src/infra/messaging';
import {
  getPrivacyClientSummary,
  getPrivacyMasks,
  isPrivacyGraceCurrentlyActive,
  maskBookmarkUrl,
  renamePrivacyMaskAlias,
  setupPrivacyPassword,
  unmaskBookmarkUrl,
  verifyPrivacyPassword,
} from '../src/infra/privacy';
import {
  getOrCreateClientId,
  getPreferences,
  getSiteBlocklist,
  toggleBlockedDomain,
  updatePreferences,
} from '../src/infra/storage';

const RESTRICTED_STORE_HOSTS = new Set([
  'chrome.google.com',
  'chromewebstore.google.com',
  'microsoftedge.microsoft.com',
  'addons.mozilla.org',
]);

const AUTH_TOKEN_TTL_MS = 60_000;
const validPrivacyAuthTokens = new Map<string, number>();

function mintPrivacyAuthToken(): string {
  const now = Date.now();
  for (const [tok, exp] of validPrivacyAuthTokens) {
    if (exp <= now) {
      validPrivacyAuthTokens.delete(tok);
    }
  }
  const token = crypto.randomUUID();
  validPrivacyAuthTokens.set(token, now + AUTH_TOKEN_TTL_MS);
  return token;
}

function consumePrivacyAuthToken(token: string | undefined): boolean {
  if (!token) {
    return false;
  }
  const exp = validPrivacyAuthTokens.get(token);
  validPrivacyAuthTokens.delete(token);
  return typeof exp === 'number' && exp > Date.now();
}

interface PendingWebAuthnPopup {
  windowId: number | null;
  readonly mode: 'register' | 'verify';
  readonly resolve: (result: {
    readonly ok: boolean;
    readonly cancelled?: boolean;
    readonly error?: string;
    readonly authToken?: string;
  }) => void;
}

const pendingWebAuthnPopups = new Map<string, PendingWebAuthnPopup>();

function isInjectableWebUrl(rawUrl: string | undefined): boolean {
  if (!rawUrl) {
    return false;
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    return !RESTRICTED_STORE_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Atomic single-URL visit counter increment (BUG-07):
 * executes read -> increment -> write inside one Dexie readwrite transaction.
 */
async function incrementUrlVisit(rawUrl: string): Promise<UrlStats> {
  const canonicalUrl = toCanonicalUrl(rawUrl);
  const clientId = await getOrCreateClientId();
  return db.transaction('rw', db.urlStats, async () => {
    const existing = await db.urlStats.get(canonicalUrl);
    const updated = recordVisit(existing, canonicalUrl, clientId);
    await db.urlStats.put(updated);
    return updated;
  });
}

async function openOrFocusWorkbench(hash?: string): Promise<void> {
  const baseUrl = browser.runtime.getURL('/workbench.html');
  const targetUrl = hash ? `${baseUrl}#${hash}` : baseUrl;
  const tabs = await browser.tabs.query({ url: `${baseUrl}*` });
  const existing = tabs[0];
  if (existing && typeof existing.id === 'number') {
    await browser.tabs.update(existing.id, { active: true, ...(hash ? { url: targetUrl } : {}) });
    if (hash) {
      await browser.tabs.sendMessage(existing.id, { type: 'WORKBENCH_NAVIGATE', hash }).catch(() => undefined);
    }
    if (typeof existing.windowId === 'number') {
      await browser.windows.update(existing.windowId, { focused: true });
    }
    return;
  }
  await browser.tabs.create({ url: targetUrl });
}

async function openOrFocusWelcome(): Promise<void> {
  const targetUrl = browser.runtime.getURL('/welcome.html');
  const tabs = await browser.tabs.query({ url: `${targetUrl}*` });
  const existing = tabs[0];
  if (existing && typeof existing.id === 'number') {
    await browser.tabs.update(existing.id, { active: true });
    if (typeof existing.windowId === 'number') {
      await browser.windows.update(existing.windowId, { focused: true });
    }
    return;
  }
  await browser.tabs.create({ url: targetUrl });
}

async function handleRequest(
  request: BackgroundRequest,
  sender: Browser.runtime.MessageSender = {},
): Promise<unknown> {
  if (request.type === 'GET_TOPBAR_INITIAL_VIEW') {
    const [preferences, siteBlocklist, privacy] = await Promise.all([
      getPreferences(),
      getSiteBlocklist(),
      getPrivacyClientSummary(),
    ]);
    const pageUrl = request.pageUrl ?? sender.tab?.url;
    const initial = await loadTopBarInitialData(pageUrl, preferences.locale);
    const firefox = isFirefoxRuntime();
    const favicons = firefox ? await getCachedFaviconsSubset(initial.directBookmarkOrigins) : {};

    const view: TopBarInitialView = {
      toolbarItems: initial.toolbarItems,
      trailingRoots: initial.trailingRoots,
      currentPageSaved: initial.currentPageSaved,
      favicons,
      preferences,
      siteBlocklist,
      isFirefox: firefox,
      privacy,
    };
    return view;
  }

  if (request.type === 'GET_TOPBAR_FOLDER_CHILDREN') {
    const { items, canonicalUrls, origins } = await loadTopBarFolderItems(
      request.folderIds,
      request.rootSlot,
    );
    const firefox = isFirefoxRuntime();
    const [stats, favicons] = await Promise.all([
      getUrlStatsSubset(canonicalUrls),
      firefox ? getCachedFaviconsSubset(origins) : Promise.resolve<Record<string, string>>({}),
    ]);
    const res: TopBarFolderChildrenResponse = {
      items,
      stats,
      favicons,
    };
    return res;
  }

  if (request.type === 'SEARCH_TOPBAR_BOOKMARKS') {
    const trimmed = request.query.trim();
    if (trimmed.length === 0) {
      const empty: TopBarSearchResponse = { matches: [], stats: {}, favicons: {} };
      return empty;
    }
    const [roots, allStats, privacyMasks] = await Promise.all([
      loadRootTrees(),
      getAllUrlStatsMap(),
      getPrivacyMasks(),
    ]);
    const matches = searchBookmarks(
      flattenRootTrees(roots),
      trimmed,
      allStats,
      request.limit ?? 120,
      privacyMasks,
    );

    const matchedStats: Record<CanonicalUrl, UrlStats> = {};
    const matchedOrigins: string[] = [];
    for (const { entry } of matches) {
      const stat = allStats[entry.bookmark.canonicalUrl];
      if (stat) {
        matchedStats[entry.bookmark.canonicalUrl] = stat;
      }
      const origin = extractOrigin(entry.bookmark.url);
      if (origin) {
        matchedOrigins.push(origin);
      }
    }

    const firefox = isFirefoxRuntime();
    const favicons = firefox ? await getCachedFaviconsSubset(matchedOrigins) : {};
    const res: TopBarSearchResponse = {
      matches: matches.map(({ entry }) => ({
        bookmark: entry.bookmark,
        folderLabel: entry.folderLabel,
      })),
      stats: matchedStats,
      favicons,
    };
    return res;
  }

  if (request.type === 'INJECT_TOPBAR_UI') {
    const tabId = sender.tab?.id;
    if (typeof tabId !== 'number') {
      throw new Error('Cannot inject TopBar UI without a sender tab.');
    }
    await browser.scripting.executeScript({
      target: { tabId },
      files: ['/topbar-ui.js'],
    });
    return { ok: true };
  }

  if (request.type === 'RECORD_VISIT') {
    return incrementUrlVisit(request.url);
  }

  if (request.type === 'OPEN_BOOKMARK') {
    const stats = await incrementUrlVisit(request.url);
    if (request.disposition === 'current-tab') {
      const [activeTab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (activeTab && typeof activeTab.id === 'number') {
        await browser.tabs.update(activeTab.id, { url: request.url });
        return { stats };
      }
    }
    await browser.tabs.create({
      url: request.url,
      active: request.disposition !== 'background-tab',
    });
    return { stats };
  }

  if (request.type === 'BOOKMARK_CURRENT_PAGE') {
    const res = await createBookmarkInFolder(request.title, request.url, request.parentId);
    if (!res.alreadyExisted) {
      recordBookmarkUrlIndexUpsert(res.id, request.url);
    }
    return res;
  }

  if (request.type === 'UPDATE_BOOKMARK') {
    const trimmedUrl = request.url.trim();
    await browser.bookmarks.update(request.id, {
      title: request.title.trim(),
      url: trimmedUrl,
    });
    recordBookmarkUrlIndexUpsert(request.id, trimmedUrl);
    return { ok: true };
  }

  if (request.type === 'DELETE_BOOKMARK') {
    await deleteBookmarksWithSnapshot([request.id], 'delete');
    recordBookmarkUrlIndexRemove(request.id);
    return { ok: true };
  }

  if (request.type === 'RESET_URL_STATS') {
    await db.transaction('rw', [db.urlStats, db.trashSnapshots], async () => {
      await db.urlStats.delete(request.canonicalUrl);
      const snapshots = await db.trashSnapshots.toArray();
      for (const snap of snapshots) {
        if (
          !snap.statsMerges?.some(
            (merge) => merge.targetCanonicalUrl === request.canonicalUrl && !merge.invalidatedByReset,
          )
        ) {
          continue;
        }
        await db.trashSnapshots.put({
          ...snap,
          statsMerges: snap.statsMerges.map((merge) =>
            merge.targetCanonicalUrl === request.canonicalUrl ? { ...merge, invalidatedByReset: true } : merge,
          ),
        });
      }
    });
    return { ok: true };
  }

  if (request.type === 'UPDATE_PREFERENCES') {
    return updatePreferences(request.patch);
  }

  if (request.type === 'TOGGLE_BLOCK_DOMAIN') {
    return toggleBlockedDomain(request.domain);
  }

  if (request.type === 'OPEN_WORKBENCH') {
    await openOrFocusWorkbench(request.hash);
    return { ok: true };
  }

  if (request.type === 'OPEN_WELCOME') {
    await openOrFocusWelcome();
    return { ok: true };
  }

  if (request.type === 'CACHE_FAVICON') {
    await db.cachedFavicons.put({
      origin: request.origin,
      dataUrl: request.dataUrl,
      updatedAt: Date.now(),
    });
    return { ok: true };
  }

  if (request.type === 'GET_ROOT_SLOT_FOR_ID') {
    const roots = await loadRootTrees();
    const folder = findFolderById(roots, request.parentId);
    return { rootSlot: folder?.rootSlot ?? 'toolbar' };
  }

  if (request.type === 'GET_PRIVACY_SUMMARY') {
    return getPrivacyClientSummary();
  }

  if (request.type === 'SETUP_PRIVACY_PASSWORD') {
    return setupPrivacyPassword(request.password, request.authPolicy);
  }

  if (request.type === 'VERIFY_PRIVACY_PASSWORD') {
    const ok = await verifyPrivacyPassword(request.password);
    const summary = await getPrivacyClientSummary();
    return {
      ok,
      ...(ok ? { authToken: mintPrivacyAuthToken() } : {}),
      summary,
    };
  }

  if (request.type === 'MASK_BOOKMARK') {
    const prefs = await getPreferences();
    return maskBookmarkUrl(request.canonicalUrl, prefs.locale);
  }

  if (request.type === 'RENAME_PRIVACY_MASK') {
    return renamePrivacyMaskAlias(request.canonicalUrl, request.aliasTitle);
  }

  if (request.type === 'UNMASK_BOOKMARK') {
    let authorized = consumePrivacyAuthToken(request.authToken);
    if (!authorized && typeof request.password === 'string' && request.password.length > 0) {
      authorized = await verifyPrivacyPassword(request.password);
    }
    if (!authorized) {
      authorized = await isPrivacyGraceCurrentlyActive();
    }
    if (!authorized) {
      return { ok: false, summary: await getPrivacyClientSummary() };
    }
    const summary = await unmaskBookmarkUrl(request.canonicalUrl);
    return { ok: true, summary };
  }

  if (request.type === 'START_PRIVACY_WEBAUTHN_POPUP') {
    const requestId = crypto.randomUUID();
    const popupUrl = browser.runtime.getURL(
      `/privacy-auth.html?mode=${request.mode}&requestId=${encodeURIComponent(requestId)}`,
    );

    const outcome = await new Promise<{
      readonly ok: boolean;
      readonly cancelled?: boolean;
      readonly error?: string;
      readonly authToken?: string;
    }>((resolve) => {
      const entry: PendingWebAuthnPopup = {
        windowId: null,
        mode: request.mode,
        resolve,
      };
      pendingWebAuthnPopups.set(requestId, entry);

      browser.windows
        .create({
          url: popupUrl,
          type: 'popup',
          width: 420,
          height: 360,
          focused: true,
        })
        .then((win) => {
          entry.windowId = typeof win?.id === 'number' ? win.id : null;
        })
        .catch((err: unknown) => {
          pendingWebAuthnPopups.delete(requestId);
          resolve({
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          });
        });
    });

    const summary = await getPrivacyClientSummary();
    return {
      ...outcome,
      summary,
    };
  }

  if (request.type === 'COMPLETE_PRIVACY_WEBAUTHN_POPUP') {
    const pending = pendingWebAuthnPopups.get(request.requestId);
    if (pending) {
      pendingWebAuthnPopups.delete(request.requestId);
      const authToken =
        request.ok && pending.mode === 'verify' ? mintPrivacyAuthToken() : undefined;
      pending.resolve({
        ok: request.ok,
        ...(request.error ? { error: request.error } : {}),
        ...(authToken ? { authToken } : {}),
      });
    }
    return { ok: true };
  }

  if (request.type === 'MOVE_BOOKMARK_RELATIVE') {
    const moved = await moveBookmarkNodeRelative(
      request.draggedId,
      request.targetId,
      request.position,
    );
    return { moved };
  }

  if (request.type === 'MOVE_BOOKMARK_INTO_FOLDER') {
    const moved = await moveBookmarkNodeIntoFolder(request.draggedId, request.targetFolderId);
    return { moved };
  }

  if (request.type === 'MERGE_BOOKMARKS_TO_FOLDER') {
    return mergeBookmarksIntoNewFolder(request.draggedId, request.targetId, request.defaultTitle);
  }

  if (request.type === 'RENAME_BOOKMARK_FOLDER') {
    const renamed = await renameBookmarkFolder(request.folderId, request.title);
    return { renamed };
  }

  if (request.type === 'DELETE_BOOKMARK_FOLDER') {
    const result = await deleteFolderWithSnapshot(request.folderId);
    if (!result) {
      return { deleted: false, removedBookmarks: 0 };
    }
    for (const removedId of result.removedBookmarkIds) {
      recordBookmarkUrlIndexRemove(removedId);
    }
    return { deleted: true, removedBookmarks: result.removedBookmarkIds.length };
  }

  throw new Error('Unsupported background request');
}

export default defineBackground({
  type: 'module',
  main() {
    initBookmarkUrlIndexSync();

    browser.runtime.onInstalled.addListener((details) => {
      scheduleBookmarkUrlIndexRebuild(false).catch(() => undefined);
      if (details.reason !== 'install') {
        return;
      }
      openOrFocusWelcome().catch(() => undefined);
    });

    browser.runtime.onStartup?.addListener(() => {
      scheduleBookmarkUrlIndexRebuild(true).catch(() => undefined);
    });

    browser.windows?.onRemoved?.addListener((closedWindowId) => {
      for (const [reqId, pending] of pendingWebAuthnPopups) {
        if (pending.windowId === closedWindowId) {
          pendingWebAuthnPopups.delete(reqId);
          pending.resolve({ ok: false, cancelled: true });
        }
      }
    });

    browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
      const req = message as BackgroundRequest | undefined;
      if (!req || typeof req !== 'object' || typeof req.type !== 'string') {
        return false;
      }

      handleRequest(req, sender)
        .then((data) => sendResponse({ ok: true, data }))
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : String(err);
          sendResponse({ ok: false, error: msg });
        });
      return true;
    });

    browser.commands.onCommand.addListener(async (command) => {
      if (command !== 'toggle-topbar') {
        return;
      }
      const [activeTab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (activeTab && typeof activeTab.id === 'number' && isInjectableWebUrl(activeTab.url)) {
        try {
          const event: ContentScriptEvent = { type: 'TOGGLE_TOPBAR_UI' };
          await browser.tabs.sendMessage(activeTab.id, event);
          return;
        } catch {
          // Content script not ready or host permission denied -> fall back to Workbench
        }
      }
      await openOrFocusWorkbench('library');
    });

    if (browser.omnibox) {
      browser.omnibox.setDefaultSuggestion({
        description: 'Browser Smart Bookmark: search bookmarks by title, URL, folder, or pinyin',
      });

      browser.omnibox.onInputChanged.addListener(async (text, suggest) => {
        const trimmed = text.trim();
        if (trimmed.length === 0) {
          suggest([]);
          return;
        }
        const [roots, statsMap, privacyMasks] = await Promise.all([
          loadRootTrees(),
          getAllUrlStatsMap(),
          getPrivacyMasks(),
        ]);
        const flat = flattenRootTrees(roots);
        const matches = searchBookmarks(flat, trimmed, statsMap, 8, privacyMasks);
        const firefox = isFirefoxRuntime();

        const suggestions = matches.map(({ entry }) => {
          const mask = privacyMasks[entry.bookmark.canonicalUrl];
          const folder = entry.folderLabel;
          if (mask) {
            const title = mask.aliasTitle;
            const description = firefox
              ? `${title} — [${folder}]`
              : `${escapeXml(title)} <dim>— ${escapeXml(folder)}</dim>`;
            return {
              content: `bsb-private:${entry.bookmark.id}`,
              description,
            };
          }
          const title = entry.bookmark.title;
          const description = firefox
            ? `${title} — [${folder}] ${entry.bookmark.url}`
            : `${escapeXml(title)} <dim>— ${escapeXml(folder)}</dim> <url>${escapeXml(entry.bookmark.url)}</url>`;
          return {
            content: entry.bookmark.url,
            description,
          };
        });
        suggest(suggestions);
      });

      browser.omnibox.onInputEntered.addListener(async (text, disposition) => {
        const trimmed = text.trim();
        let targetUrl = trimmed;

        if (trimmed.startsWith('bsb-private:')) {
          const bookmarkId = trimmed.slice('bsb-private:'.length);
          const nodes = await browser.bookmarks.get(bookmarkId).catch(() => []);
          const resolved = nodes[0]?.url;
          if (!resolved) {
            await openOrFocusWorkbench('library');
            return;
          }
          targetUrl = resolved;
        }

        if (!trimmed.startsWith('bsb-private:') && !/^https?:\/\//i.test(trimmed)) {
          const [roots, statsMap, privacyMasks] = await Promise.all([
            loadRootTrees(),
            getAllUrlStatsMap(),
            getPrivacyMasks(),
          ]);
          const matches = searchBookmarks(flattenRootTrees(roots), trimmed, statsMap, 1, privacyMasks);
          const top = matches[0];
          if (!top) {
            await openOrFocusWorkbench(`library?q=${encodeURIComponent(trimmed)}`);
            return;
          }
          targetUrl = top.entry.bookmark.url;
        }

        await incrementUrlVisit(targetUrl);

        if (disposition === 'currentTab') {
          const [activeTab] = await browser.tabs.query({ active: true, currentWindow: true });
          if (activeTab && typeof activeTab.id === 'number') {
            await browser.tabs.update(activeTab.id, { url: targetUrl });
            return;
          }
        }
        await browser.tabs.create({
          url: targetUrl,
          active: disposition !== 'newBackgroundTab',
        });
      });
    }
  },
});
