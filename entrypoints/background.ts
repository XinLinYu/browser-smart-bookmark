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
  findFolderById,
  initBookmarkUrlIndexSync,
  loadRootTrees,
  loadTopBarFolderItems,
  loadTopBarInitialData,
  recordBookmarkUrlIndexRemove,
  recordBookmarkUrlIndexUpsert,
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
    const [preferences, siteBlocklist] = await Promise.all([getPreferences(), getSiteBlocklist()]);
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
    const [roots, allStats] = await Promise.all([loadRootTrees(), getAllUrlStatsMap()]);
    const matches = searchBookmarks(flattenRootTrees(roots), trimmed, allStats, request.limit ?? 120);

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
        const [roots, statsMap] = await Promise.all([loadRootTrees(), getAllUrlStatsMap()]);
        const flat = flattenRootTrees(roots);
        const matches = searchBookmarks(flat, trimmed, statsMap, 8);
        const firefox = isFirefoxRuntime();

        const suggestions = matches.map(({ entry }) => {
          const title = entry.bookmark.title;
          const folder = entry.folderLabel;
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

        if (!/^https?:\/\//i.test(trimmed)) {
          const [roots, statsMap] = await Promise.all([loadRootTrees(), getAllUrlStatsMap()]);
          const matches = searchBookmarks(flattenRootTrees(roots), trimmed, statsMap, 1);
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
