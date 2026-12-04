export type RootSlot = 'toolbar' | 'other' | 'menu' | 'mobile';

export const ROOT_SLOTS: readonly RootSlot[] = ['toolbar', 'other', 'menu', 'mobile'];

export type SortMode = 'recency' | 'visits' | 'added' | 'native';
export type SearchBarMode = 'icon' | 'input';
export type TopBarRowMode = 'single' | 'wrap';
export type TriggerSensitivity = 'fast' | 'standard' | 'steady';
export type ThemeMode = 'system' | 'light' | 'dark';
export type LocaleMode = 'auto' | 'zh-CN' | 'en';
export type ResolvedLocale = 'zh-CN' | 'en';
export type PrivacyAuthPolicy = 'always' | 'grace-2m';

export interface PrivacyMaskEntry {
  readonly canonicalUrl: CanonicalUrl;
  readonly aliasTitle: string;
  readonly letter: string;
  readonly color: string;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface PrivacyPasswordHash {
  readonly saltBase64: string;
  readonly hashBase64: string;
  readonly iterations: number;
}

export interface PrivacyWebAuthnCredential {
  readonly credentialIdBase64: string;
  readonly createdAt: number;
}

export interface PrivacyConfig {
  readonly passwordHash: PrivacyPasswordHash | null;
  readonly webAuthn: PrivacyWebAuthnCredential | null;
  readonly authPolicy: PrivacyAuthPolicy;
}

export interface PrivacyClientSummary {
  readonly configured: boolean;
  readonly webAuthnBound: boolean;
  readonly authPolicy: PrivacyAuthPolicy;
  readonly graceUntil: number;
  readonly masks: Record<CanonicalUrl, PrivacyMaskEntry>;
}

export type CanonicalUrl = string;

export interface Bookmark {
  readonly kind: 'bookmark';
  readonly id: string;
  readonly parentId: string;
  readonly rootSlot: RootSlot;
  readonly title: string;
  readonly url: string;
  readonly canonicalUrl: CanonicalUrl;
  readonly dateAdded: number;
  readonly index: number;
}

export interface Folder {
  readonly kind: 'folder';
  readonly id: string;
  readonly parentId: string;
  readonly rootSlot: RootSlot;
  readonly title: string;
  readonly dateAdded: number;
  readonly index: number;
  readonly syncing?: boolean;
  readonly children: readonly BookmarkTreeNode[];
}

export type BookmarkTreeNode = Bookmark | Folder;

export type RootTreeMap = Record<RootSlot, readonly Folder[]>;

export function createEmptyRootTreeMap(): RootTreeMap {
  return {
    toolbar: [],
    other: [],
    menu: [],
    mobile: [],
  };
}

export interface UrlStats {
  readonly canonicalUrl: CanonicalUrl;
  readonly visitsByClient: Record<string, number>;
  readonly lastVisitedAt: number;
  readonly ownLastVisitedAt?: number;
  readonly updatedAt: number;
  readonly appliedMergeIds?: readonly string[];
  readonly appliedMergeLastVisitedAt?: Record<string, number>;
}

export type LinkHealthStatus = 'alive' | 'redirected' | 'uncertain' | 'dead' | 'skipped';

export interface LinkHealthRecord {
  readonly canonicalUrl: CanonicalUrl;
  readonly url: string;
  readonly status: LinkHealthStatus;
  readonly httpStatus: number | null;
  readonly finalUrl: string | null;
  readonly checkedAt: number;
  readonly reason: string | null;
  readonly ignoredRedirect?: boolean;
}

export interface TrashItem {
  readonly rootSlot: RootSlot;
  readonly rootId?: string;
  readonly syncing?: boolean;
  readonly parentId?: string;
  readonly folderIdPath?: readonly string[];
  readonly folderPath: readonly string[];
  readonly title: string;
  readonly url: string;
  readonly dateAdded: number;
}

export interface TrashRootBackup {
  readonly rootSlot: RootSlot;
  readonly rootId?: string;
  readonly syncing?: boolean;
  readonly parentId?: string;
  readonly folderIdPath?: readonly string[];
  readonly folderPath?: readonly string[];
  readonly nodes: readonly ExportTreeNode[];
}

export interface TrashStatsMerge {
  readonly mergeId?: string;
  readonly targetCanonicalUrl: CanonicalUrl;
  readonly addedVisitsByClient: Record<string, number>;
  readonly preMergeStats: UrlStats | null;
  readonly postMergeLastVisitedAt: number;
  readonly absorbedLastVisitedAt?: number;
  readonly invalidatedByReset?: boolean;
}

export interface TrashPendingRestoreOp {
  readonly key: string;
  readonly kind: 'bookmark' | 'folder';
  readonly parentId: string;
  readonly title: string;
  readonly url?: string;
  readonly existingMatchingIds: readonly string[];
}

export interface TrashRestoreReceipt {
  readonly id: string;
  readonly snapshotId: string;
  readonly itemKey: string;
  readonly nodeId: string;
}

export interface TrashRestorePendingRecord {
  readonly snapshotId: string;
  readonly op: TrashPendingRestoreOp;
}

export interface BookmarkUrlIndexEntry {
  readonly bookmarkId: string;
  readonly canonicalUrl: CanonicalUrl;
}

export interface BookmarkIndexMeta {
  readonly key: string;
  readonly ready: boolean;
  readonly updatedAt: number;
}

export interface TrashReplacement {
  readonly bookmarkId: string;
  readonly rootSlot: RootSlot;
  readonly rootId?: string;
  readonly syncing?: boolean;
  readonly parentId?: string;
  readonly folderIdPath?: readonly string[];
  readonly folderPath: readonly string[];
  readonly title: string;
  readonly previousUrl: string;
  readonly replacedUrl: string;
}

export type TrashReason = 'delete' | 'dedup' | 'dead-link' | 'overwrite' | 'redirect-replace';

export interface TrashSnapshot {
  readonly id: string;
  readonly createdAt: number;
  readonly reason: TrashReason;
  readonly items: readonly TrashItem[];
  readonly treeBackup?: readonly TrashRootBackup[];
  readonly replacements?: readonly TrashReplacement[];
  readonly statsBackup: Record<CanonicalUrl, UrlStats>;
  readonly statsMerges?: readonly TrashStatsMerge[];
  readonly statsRollbackApplied?: boolean;
  readonly restoredNodeIds?: Record<string, string>;
  readonly pendingRestoreOp?: TrashPendingRestoreOp;
}

export interface CachedFavicon {
  readonly origin: string;
  readonly dataUrl: string;
  readonly updatedAt: number;
}

export const HOTZONE_HEIGHT_MIN = 2;
export const HOTZONE_HEIGHT_MAX = 32;
export const HOTZONE_WIDTH_MIN = 20;
export const HOTZONE_WIDTH_MAX = 100;

export interface Preferences {
  readonly searchBarMode: SearchBarMode;
  readonly topBarRowMode: TopBarRowMode;
  readonly sortMode: SortMode;
  readonly sensitivity: TriggerSensitivity;
  readonly hotzoneHeightPx: number;
  readonly hotzoneWidthPercent: number;
  readonly silenceInFullscreen: boolean;
  readonly theme: ThemeMode;
  readonly locale: LocaleMode;
  readonly restrictedPopupOpensWorkbench: boolean;
}

export const DEFAULT_PREFERENCES: Preferences = {
  searchBarMode: 'icon',
  topBarRowMode: 'single',
  sortMode: 'recency',
  sensitivity: 'standard',
  hotzoneHeightPx: 6,
  hotzoneWidthPercent: 100,
  silenceInFullscreen: true,
  theme: 'system',
  locale: 'auto',
  restrictedPopupOpensWorkbench: false,
};

export type ModelProviderId =
  | 'qwen'
  | 'doubao'
  | 'deepseek'
  | 'openai'
  | 'claude'
  | 'ollama'
  | 'custom';

export type ModelProtocol = 'openai-compatible' | 'anthropic' | 'ollama';

export interface ProviderCredentialEntry {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly model: string;
}

export interface ByokStore {
  readonly activeProvider: ModelProviderId;
  readonly providers: Record<ModelProviderId, ProviderCredentialEntry>;
}

export interface ByokCredentials {
  readonly providerId: ModelProviderId;
  readonly protocol: ModelProtocol;
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly model: string;
}

export interface ExportBookmarkNode {
  readonly kind: 'bookmark';
  readonly title: string;
  readonly url: string;
  readonly dateAdded: number;
}

export interface ExportFolderNode {
  readonly kind: 'folder';
  readonly title: string;
  readonly dateAdded: number;
  readonly children: readonly ExportTreeNode[];
}

export type ExportTreeNode = ExportBookmarkNode | ExportFolderNode;

export interface ExportPayloadV1 {
  readonly schemaVersion: 1;
  readonly exportedAt: string;
  readonly roots: Record<RootSlot, readonly ExportTreeNode[]>;
  readonly urlStats: Record<CanonicalUrl, Omit<UrlStats, 'canonicalUrl'>>;
  readonly preferences?: Preferences;
  readonly siteBlocklist?: readonly string[];
}

export interface TopBarFolderSummary {
  readonly kind: 'folder';
  readonly id: string;
  readonly parentId: string;
  readonly rootSlot: RootSlot;
  readonly title: string;
  readonly dateAdded: number;
  readonly index: number;
  readonly childCount: number;
  readonly syncing?: boolean;
}

export type TopBarStripItem = Bookmark | TopBarFolderSummary;

export interface TopBarTrailingRoot {
  readonly slot: RootSlot;
  readonly folderIds: readonly string[];
  readonly title: string;
  readonly itemCount: number;
}

export interface TopBarInitialView {
  readonly toolbarItems: readonly TopBarStripItem[];
  readonly trailingRoots: readonly TopBarTrailingRoot[];
  readonly currentPageSaved: boolean;
  readonly favicons: Record<string, string>;
  readonly preferences: Preferences;
  readonly siteBlocklist: readonly string[];
  readonly isFirefox: boolean;
  readonly privacy: PrivacyClientSummary;
}

export interface TopBarFolderChildrenResponse {
  readonly items: readonly TopBarStripItem[];
  readonly stats: Record<CanonicalUrl, UrlStats>;
  readonly favicons: Record<string, string>;
}

export interface TopBarSearchEntry {
  readonly bookmark: Bookmark;
  readonly folderLabel: string;
}

export interface TopBarSearchResponse {
  readonly matches: readonly TopBarSearchEntry[];
  readonly stats: Record<CanonicalUrl, UrlStats>;
  readonly favicons: Record<string, string>;
}

export interface FlatBookmarkEntry {
  readonly bookmark: Bookmark;
  readonly rootId?: string;
  readonly rootSyncing?: boolean;
  readonly folderIdPath?: readonly string[];
  readonly folderPath: readonly string[];
  readonly folderLabel: string;
}

export interface ExactDuplicateGroup {
  readonly canonicalUrl: CanonicalUrl;
  readonly entries: readonly FlatBookmarkEntry[];
}

export interface SemanticDuplicateGroup {
  readonly groupId: string;
  readonly reason: string;
  readonly bookmarkIds: readonly string[];
  readonly recommendedKeepId: string;
}

export type SemanticDedupScope = 'all' | 'folder';

export interface SemanticCheckpointPayload {
  readonly scope: SemanticDedupScope;
  readonly folderId: string;
  readonly folderLabel: string;
  readonly frozenBatchIds: readonly (readonly string[])[];
  readonly completedBatches: number;
  readonly totalBatches: number;
  readonly groups: readonly SemanticDuplicateGroup[];
}

export interface RecommendationSeed {
  readonly folderId: string;
  readonly folderLabel: string;
  readonly focusedBookmarkIds: readonly string[];
}

export interface SiteRecommendation {
  readonly title: string;
  readonly url: string;
  readonly reason: string;
  readonly health: LinkHealthRecord;
}

export interface AiStreamDelta {
  readonly kind: 'thinking' | 'content';
  readonly text: string;
}

export interface LinkHealthTarget {
  readonly canonicalUrl: CanonicalUrl;
  readonly url: string;
}

export interface LinkHealthCheckpointPayload {
  readonly runId: string;
  readonly startedAt: number;
  readonly targets: readonly LinkHealthTarget[];
  readonly completedUrls: readonly CanonicalUrl[];
}

export interface JobCheckpoint {
  readonly jobId: string;
  readonly kind: 'link-health' | 'semantic-dedup';
  readonly updatedAt: number;
  readonly total: number;
  readonly completed: number;
  readonly payloadJson: string;
}
