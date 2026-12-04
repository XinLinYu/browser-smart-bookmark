import { browser } from 'wxt/browser';
import type {
  CanonicalUrl,
  Preferences,
  RootSlot,
  TopBarFolderChildrenResponse,
  TopBarInitialView,
  TopBarSearchResponse,
  UrlStats,
} from '../domain/types';

export type BackgroundRequest =
  | { readonly type: 'GET_TOPBAR_INITIAL_VIEW'; readonly pageUrl?: string }
  | {
      readonly type: 'GET_TOPBAR_FOLDER_CHILDREN';
      readonly folderIds: readonly string[];
      readonly rootSlot: RootSlot;
    }
  | { readonly type: 'SEARCH_TOPBAR_BOOKMARKS'; readonly query: string; readonly limit?: number }
  | { readonly type: 'INJECT_TOPBAR_UI' }
  | { readonly type: 'RECORD_VISIT'; readonly url: string }
  | {
      readonly type: 'OPEN_BOOKMARK';
      readonly url: string;
      readonly disposition: 'new-tab' | 'background-tab' | 'current-tab';
    }
  | { readonly type: 'BOOKMARK_CURRENT_PAGE'; readonly title: string; readonly url: string; readonly parentId?: string }
  | { readonly type: 'UPDATE_BOOKMARK'; readonly id: string; readonly title: string; readonly url: string }
  | { readonly type: 'DELETE_BOOKMARK'; readonly id: string }
  | { readonly type: 'RESET_URL_STATS'; readonly canonicalUrl: CanonicalUrl }
  | { readonly type: 'UPDATE_PREFERENCES'; readonly patch: Partial<Preferences> }
  | { readonly type: 'TOGGLE_BLOCK_DOMAIN'; readonly domain: string }
  | { readonly type: 'OPEN_WORKBENCH'; readonly hash?: string }
  | { readonly type: 'OPEN_WELCOME' }
  | { readonly type: 'CACHE_FAVICON'; readonly origin: string; readonly dataUrl: string }
  | { readonly type: 'GET_ROOT_SLOT_FOR_ID'; readonly parentId: string };

export interface BackgroundResponseMap {
  GET_TOPBAR_INITIAL_VIEW: TopBarInitialView;
  GET_TOPBAR_FOLDER_CHILDREN: TopBarFolderChildrenResponse;
  SEARCH_TOPBAR_BOOKMARKS: TopBarSearchResponse;
  INJECT_TOPBAR_UI: { readonly ok: true };
  RECORD_VISIT: UrlStats;
  OPEN_BOOKMARK: { readonly stats: UrlStats };
  BOOKMARK_CURRENT_PAGE: { readonly id: string; readonly alreadyExisted: boolean };
  UPDATE_BOOKMARK: { readonly ok: true };
  DELETE_BOOKMARK: { readonly ok: true };
  RESET_URL_STATS: { readonly ok: true };
  UPDATE_PREFERENCES: Preferences;
  TOGGLE_BLOCK_DOMAIN: readonly string[];
  OPEN_WORKBENCH: { readonly ok: true };
  OPEN_WELCOME: { readonly ok: true };
  CACHE_FAVICON: { readonly ok: true };
  GET_ROOT_SLOT_FOR_ID: { readonly rootSlot: RootSlot };
}

export type ContentScriptEvent =
  | { readonly type: 'TOGGLE_TOPBAR_UI' }
  | {
      readonly type: 'PREVIEW_HOTZONE';
      readonly heightPx: number;
      readonly widthPercent: number;
      readonly persistMs?: number;
    }
  | { readonly type: 'CLEAR_HOTZONE_PREVIEW' };

export async function sendBackgroundRequest<T extends BackgroundRequest>(
  request: T,
): Promise<BackgroundResponseMap[T['type']]> {
  const response = (await browser.runtime.sendMessage(request)) as
    | { ok: true; data: BackgroundResponseMap[T['type']] }
    | { ok: false; error: string }
    | undefined;

  if (!response) {
    throw new Error(`No response from background for ${request.type}`);
  }
  if (!response.ok) {
    throw new Error(response.error);
  }
  return response.data;
}
