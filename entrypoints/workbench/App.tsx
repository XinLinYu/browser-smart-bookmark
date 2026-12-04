import {
  Activity,
  AlertCircle,
  ArrowLeftRight,
  BookOpen,
  CheckCircle2,
  LayoutGrid,
  Settings,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { browser } from 'wxt/browser';
import { Presence, useAnimatedKey } from '../../src/components/motion/Presence';
import { AiStudioView } from '../../src/components/workbench/AiStudioView';
import { GlobalUndoToast } from '../../src/components/workbench/FloatingActionDock';
import { LibraryView } from '../../src/components/workbench/LibraryView';
import { LinkHealthView } from '../../src/components/workbench/LinkHealthView';
import { SettingsView } from '../../src/components/workbench/SettingsView';
import { TransferView } from '../../src/components/workbench/TransferView';
import {
  type JobCompletionBadge,
  useWorkbenchJobs,
  WorkbenchJobsProvider,
  type WorkbenchTabKey,
} from '../../src/components/workbench/WorkbenchJobsContext';
import {
  createDefaultByokStore,
  getDefaultProviderForLocale,
  resolveActiveByokCredentials,
} from '../../src/domain/ai-providers';
import {
  createEmptyRootTreeMap,
  DEFAULT_PREFERENCES,
  type ByokCredentials,
  type ByokStore,
  type CanonicalUrl,
  type Preferences,
  type PrivacyClientSummary,
  type RootTreeMap,
  type ThemeMode,
  type UrlStats,
} from '../../src/domain/types';
import { getDict, resolveLocale } from '../../src/i18n';
import {
  isBookmarkBatchActive,
  loadRootTrees,
  onBookmarkBatchEnded,
} from '../../src/infra/bookmarks-bridge';
import { getAllCachedFaviconsMap, getAllUrlStatsMap } from '../../src/infra/db';
import { isFirefoxRuntime } from '../../src/infra/favicon';
import { sendBackgroundRequest } from '../../src/infra/messaging';
import { getPrivacyClientSummary, onPrivacyStateChanged } from '../../src/infra/privacy';
import {
  getByokStore,
  getPreferences,
  getSiteBlocklist,
  updatePreferences,
} from '../../src/infra/storage';

type TabKey = WorkbenchTabKey;

function parseHashState(rawHash: string = window.location.hash): {
  tab: TabKey;
  query: string;
  hasQueryParam: boolean;
} {
  const raw = rawHash.replace(/^#/, '');
  const [section, qs] = raw.split('?');
  const params = new URLSearchParams(qs ?? '');
  const hasQueryParam = params.has('q');
  const query = params.get('q') ?? '';
  if (section === 'ai' || section === 'health' || section === 'transfer' || section === 'settings') {
    return { tab: section, query, hasQueryParam };
  }
  return { tab: 'library', query, hasQueryParam };
}

function resolveTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'light' || mode === 'dark') {
    return mode;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

interface WorkbenchShellProps {
  readonly activeTab: TabKey;
  readonly initialQuery: string;
  readonly queryVersion: number;
  readonly roots: RootTreeMap;
  readonly stats: Record<CanonicalUrl, UrlStats>;
  readonly favicons: Record<string, string>;
  readonly privacy: PrivacyClientSummary;
  readonly preferences: Preferences;
  readonly byokStore: ByokStore;
  readonly activeByok: ByokCredentials;
  readonly blocklist: readonly string[];
  readonly needsFirefoxPerm: boolean;
  readonly firefox: boolean;
  readonly theme: 'light' | 'dark';
  readonly onSelectTab: (tab: TabKey) => void;
  readonly onUpdatePreferences: (patch: Partial<Preferences>) => Promise<void>;
  readonly onPrivacyChanged: (next: PrivacyClientSummary) => void;
  readonly onRefresh: () => Promise<void>;
  readonly onGrantFirefoxPerm: () => Promise<void>;
  readonly onOpenWelcome: () => void;
  readonly onByokStoreSaved: (store: ByokStore) => void;
  readonly onBlocklistSaved: (domains: string[]) => void;
}

function WorkbenchShell({
  activeTab,
  initialQuery,
  queryVersion,
  roots,
  stats,
  favicons,
  privacy,
  preferences,
  byokStore,
  activeByok,
  blocklist,
  needsFirefoxPerm,
  firefox,
  theme,
  onSelectTab,
  onUpdatePreferences,
  onPrivacyChanged,
  onRefresh,
  onGrantFirefoxPerm,
  onOpenWelcome,
  onByokStoreSaved,
  onBlocklistSaved,
}: WorkbenchShellProps) {
  const dict = getDict(preferences.locale);
  const jobs = useWorkbenchJobs();
  const { renderedKey: displayedTab, state: tabMotionState } = useAnimatedKey(activeTab, 120);

  const navItems: {
    key: TabKey;
    label: string;
    icon: typeof LayoutGrid;
    running: boolean;
    runningBadge?: string;
    completionBadge?: JobCompletionBadge;
  }[] = [
    { key: 'library', label: dict.navLibrary, icon: LayoutGrid, running: false },
    {
      key: 'ai',
      label: dict.navAi,
      icon: Sparkles,
      running: jobs.anyAiRunning,
      runningBadge: jobs.semanticRunning
        ? `${jobs.semanticProgress.done}/${jobs.semanticProgress.total}`
        : dict.navRunningBadge,
      completionBadge: jobs.aiNavBadge,
    },
    {
      key: 'health',
      label: dict.navHealth,
      icon: Activity,
      running: jobs.healthRunning,
      runningBadge: jobs.healthRunning
        ? `${jobs.healthProgress.done}/${jobs.healthProgress.total}`
        : undefined,
      completionBadge: jobs.healthBadge,
    },
    { key: 'transfer', label: dict.navTransfer, icon: ArrowLeftRight, running: false },
    { key: 'settings', label: dict.navSettings, icon: Settings, running: false },
  ];

  return (
    <div
      data-bsb-theme={theme}
      style={{ backgroundColor: 'var(--bsb-bg)', color: 'var(--bsb-fg)' }}
      className="bsb-root h-screen w-screen flex overflow-hidden"
    >
      {/* Left Navigation Rail */}
      <nav
        style={{ backgroundColor: 'var(--bsb-surface-solid)', borderColor: 'var(--bsb-border)' }}
        className="w-[218px] shrink-0 border-r flex flex-col justify-between p-3.5 select-none"
      >
        <div className="space-y-5">
          <div className="flex items-center gap-2.5 px-2 pt-1">
            <img
              src={browser.runtime.getURL('/icon/128.png')}
              alt={dict.appName}
              width={28}
              height={28}
              className="w-7 h-7 rounded-lg shrink-0"
            />
            <span className="font-semibold text-[13.5px] leading-tight tracking-tight">
              Smart Bookmark
            </span>
          </div>

          <div className="space-y-1">
            {navItems.map(({ key, label, icon: Icon, running, runningBadge, completionBadge }) => {
              const active = activeTab === key;
              return (
                <button
                  key={key}
                  type="button"
                  data-active={active ? 'true' : undefined}
                  onClick={() => onSelectTab(key)}
                  className="bsb-nav-item w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-[13px] font-medium cursor-pointer"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon size={16} className="shrink-0" />
                    <span className="truncate">{label}</span>
                  </span>
                  {running ? (
                    <span className="inline-flex items-center gap-1.5 shrink-0 text-[10.5px] font-mono tabular-nums text-[var(--bsb-accent)]">
                      <span className="relative flex h-2 w-2">
                        <span
                          style={{ backgroundColor: 'var(--bsb-accent)' }}
                          className="bsb-orb-pulse absolute inset-0 rounded-full"
                        />
                        <span
                          style={{ backgroundColor: 'var(--bsb-accent)' }}
                          className="relative inline-flex h-2 w-2 rounded-full"
                        />
                      </span>
                      {runningBadge ? <span>{runningBadge}</span> : null}
                    </span>
                  ) : completionBadge === 'done' ? (
                    <span
                      style={{
                        backgroundColor: 'var(--bsb-success-soft)',
                        color: 'var(--bsb-success)',
                      }}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10.5px] font-medium shrink-0"
                    >
                      <CheckCircle2 size={11} />
                      <span>{dict.navJobCompleted}</span>
                    </span>
                  ) : completionBadge === 'error' ? (
                    <span
                      style={{
                        backgroundColor: 'var(--bsb-danger-soft)',
                        color: 'var(--bsb-danger)',
                      }}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10.5px] font-medium shrink-0"
                    >
                      <AlertCircle size={11} />
                      <span>{dict.navJobError}</span>
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2 pt-2 border-t border-[var(--bsb-border)]">
          <button
            type="button"
            onClick={onOpenWelcome}
            className="bsb-nav-item w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[12.5px] font-medium cursor-pointer"
          >
            <BookOpen size={15} />
            <span>{dict.navGuide}</span>
          </button>
          <div className="px-3 pb-1 text-[11px] font-mono text-[var(--bsb-muted)]">
            v{browser.runtime.getManifest().version}
          </div>
        </div>
      </nav>

      {/* Main Content Area */}
      <main className="relative flex-1 min-w-0 flex flex-col overflow-hidden">
        <Presence present={needsFirefoxPerm} variant="banner">
          <div
            style={{ backgroundColor: 'var(--bsb-warning-soft)', borderColor: 'var(--bsb-warning)' }}
            className="px-6 py-2.5 border-b flex items-center justify-between gap-4 text-[12.5px] shrink-0"
          >
            <div className="flex items-center gap-2">
              <ShieldAlert size={16} className="text-[var(--bsb-warning)] shrink-0" />
              <span>{dict.firefoxPermBanner}</span>
            </div>
            <button
              type="button"
              onClick={onGrantFirefoxPerm}
              style={{ backgroundColor: 'var(--bsb-accent)', color: 'var(--bsb-accent-fg)' }}
              className="bsb-btn px-3.5 py-1.5 rounded-lg text-[12px] font-medium shrink-0 cursor-pointer"
            >
              {dict.firefoxGrantBtn}
            </button>
          </div>
        </Presence>

        <div
          key={displayedTab}
          data-bsb-motion="view"
          data-bsb-state={tabMotionState}
          className="bsb-motion flex-1 min-h-0 overflow-hidden"
        >
          {displayedTab === 'library' ? (
            <LibraryView
              roots={roots}
              stats={stats}
              favicons={favicons}
              privacy={privacy}
              isFirefox={firefox}
              preferences={preferences}
              initialQuery={initialQuery}
              queryVersion={queryVersion}
              onUpdatePreferences={onUpdatePreferences}
              onPrivacyChanged={onPrivacyChanged}
              onRefresh={onRefresh}
            />
          ) : null}

          {displayedTab === 'ai' ? (
            <AiStudioView
              roots={roots}
              privacyMasks={privacy.masks}
              byok={activeByok}
              favicons={favicons}
              isFirefox={firefox}
              locale={preferences.locale}
              onRefresh={onRefresh}
              onOpenSettings={() => onSelectTab('settings')}
            />
          ) : null}

          {displayedTab === 'health' ? (
            <LinkHealthView
              roots={roots}
              privacyMasks={privacy.masks}
              locale={preferences.locale}
              onRefresh={onRefresh}
            />
          ) : null}

          {displayedTab === 'transfer' ? (
            <TransferView
              roots={roots}
              stats={stats}
              preferences={preferences}
              siteBlocklist={blocklist}
              onRefresh={onRefresh}
            />
          ) : null}

          {displayedTab === 'settings' ? (
            <SettingsView
              preferences={preferences}
              byokStore={byokStore}
              siteBlocklist={blocklist}
              privacy={privacy}
              isFirefox={firefox}
              onUpdatePreferences={onUpdatePreferences}
              onByokStoreSaved={onByokStoreSaved}
              onBlocklistSaved={onBlocklistSaved}
              onPrivacyChanged={onPrivacyChanged}
              onOpenWelcome={onOpenWelcome}
            />
          ) : null}
        </div>

        <GlobalUndoToast
          toast={jobs.undoToast}
          busy={jobs.undoBusy}
          undoLabel={dict.healthUndoAction}
          onUndo={() => {
            jobs.executeUndoToast().catch(() => undefined);
          }}
          onDismiss={jobs.dismissUndoToast}
        />
      </main>
    </div>
  );
}

const EXTERNAL_MUTATION_DEBOUNCE_MS = 100;

export function WorkbenchApp() {
  const initialHash = parseHashState();
  const [activeTab, setActiveTab] = useState<TabKey>(initialHash.tab);
  const [queryState, setQueryState] = useState(() => ({
    query: initialHash.query,
    version: initialHash.hasQueryParam ? 1 : 0,
  }));
  const [roots, setRoots] = useState<RootTreeMap>(() => createEmptyRootTreeMap());
  const [stats, setStats] = useState<Record<CanonicalUrl, UrlStats>>({});
  const [favicons, setFavicons] = useState<Record<string, string>>({});
  const [privacy, setPrivacy] = useState<PrivacyClientSummary>({
    configured: false,
    webAuthnBound: false,
    authPolicy: 'always',
    graceUntil: 0,
    masks: {},
  });
  const [preferences, setPreferences] = useState<Preferences>(DEFAULT_PREFERENCES);
  const [byokStore, setByokStore] = useState<ByokStore>(() =>
    createDefaultByokStore(getDefaultProviderForLocale(resolveLocale(DEFAULT_PREFERENCES.locale))),
  );
  const [blocklist, setBlocklist] = useState<string[]>([]);
  const [needsFirefoxPerm, setNeedsFirefoxPerm] = useState(false);

  const refreshTimerRef = useRef<number | null>(null);
  const refreshInFlightRef = useRef<Promise<void> | null>(null);
  const refreshPendingRef = useRef(false);
  const batchDirtyRef = useRef(false);
  const browserImportActiveRef = useRef(false);

  const firefox = isFirefoxRuntime();
  const theme = resolveTheme(preferences.theme);
  const activeByok = useMemo(() => resolveActiveByokCredentials(byokStore), [byokStore]);

  useEffect(() => {
    document.documentElement.setAttribute('data-bsb-theme', theme);
  }, [theme]);

  useEffect(() => {
    const applyParsedHash = (rawHash: string) => {
      const next = parseHashState(rawHash);
      setActiveTab(next.tab);
      if (next.hasQueryParam) {
        setQueryState((prev) => ({
          query: next.query,
          version: prev.version + 1,
        }));
      }
    };

    const onHashChange = () => {
      applyParsedHash(window.location.hash);
    };

    const onRuntimeMessage = (message: unknown) => {
      if (!message || typeof message !== 'object') {
        return;
      }
      const msg = message as { type?: unknown; hash?: unknown };
      if (msg.type === 'WORKBENCH_NAVIGATE' && typeof msg.hash === 'string') {
        const normalized = `#${msg.hash.replace(/^#/, '')}`;
        if (window.location.hash !== normalized) {
          window.location.hash = normalized;
          return;
        }
        applyParsedHash(normalized);
      }
    };

    window.addEventListener('hashchange', onHashChange);
    browser.runtime?.onMessage?.addListener(onRuntimeMessage);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      browser.runtime?.onMessage?.removeListener(onRuntimeMessage);
    };
  }, []);

  const clearScheduledRefresh = useCallback(() => {
    if (refreshTimerRef.current !== null) {
      window.clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = null;
    }
  }, []);

  const refreshAll = useCallback(async () => {
    clearScheduledRefresh();
    batchDirtyRef.current = false;

    if (refreshInFlightRef.current) {
      refreshPendingRef.current = true;
      await refreshInFlightRef.current;
      return;
    }

    const execute = async () => {
      const loadedPrefs = await getPreferences();
      const [loadedRoots, loadedStats, loadedFavicons, loadedByokStore, loadedBlocklist, loadedPrivacy] =
        await Promise.all([
          loadRootTrees(),
          getAllUrlStatsMap(),
          getAllCachedFaviconsMap(),
          getByokStore(loadedPrefs.locale),
          getSiteBlocklist(),
          getPrivacyClientSummary(),
        ]);
      setRoots(loadedRoots);
      setStats(loadedStats);
      setFavicons(loadedFavicons);
      setPreferences(loadedPrefs);
      setByokStore(loadedByokStore);
      setBlocklist(loadedBlocklist);
      setPrivacy(loadedPrivacy);
    };

    const task = (async () => {
      await execute();
      while (refreshPendingRef.current) {
        refreshPendingRef.current = false;
        await execute();
      }
    })().finally(() => {
      refreshInFlightRef.current = null;
    });

    refreshInFlightRef.current = task;
    await task;
  }, [clearScheduledRefresh]);

  const scheduleCoalescedRefresh = useCallback(() => {
    clearScheduledRefresh();
    refreshTimerRef.current = window.setTimeout(() => {
      refreshTimerRef.current = null;
      refreshAll().catch(() => undefined);
    }, EXTERNAL_MUTATION_DEBOUNCE_MS);
  }, [clearScheduledRefresh, refreshAll]);

  useEffect(() => {
    refreshAll().catch(() => undefined);

    if (firefox && browser.permissions?.contains) {
      browser.permissions
        .contains({ origins: ['http://*/*', 'https://*/*'] })
        .then((ok) => setNeedsFirefoxPerm(!ok))
        .catch(() => undefined);
    }

    const onBookmarkMutated = () => {
      if (isBookmarkBatchActive() || browserImportActiveRef.current) {
        batchDirtyRef.current = true;
        return;
      }
      scheduleCoalescedRefresh();
    };

    const onImportBegan = () => {
      browserImportActiveRef.current = true;
    };

    const onImportEnded = () => {
      browserImportActiveRef.current = false;
      if (batchDirtyRef.current) {
        batchDirtyRef.current = false;
        scheduleCoalescedRefresh();
      }
    };

    const stopBatchListener = onBookmarkBatchEnded(() => {
      if (batchDirtyRef.current) {
        batchDirtyRef.current = false;
        scheduleCoalescedRefresh();
      }
    });

    const stopPrivacyListener = onPrivacyStateChanged(() => {
      getPrivacyClientSummary()
        .then((next) => setPrivacy(next))
        .catch(() => undefined);
    });

    browser.bookmarks.onCreated.addListener(onBookmarkMutated);
    browser.bookmarks.onRemoved.addListener(onBookmarkMutated);
    browser.bookmarks.onChanged.addListener(onBookmarkMutated);
    browser.bookmarks.onMoved.addListener(onBookmarkMutated);
    browser.bookmarks.onImportBegan?.addListener(onImportBegan);
    browser.bookmarks.onImportEnded?.addListener(onImportEnded);

    return () => {
      clearScheduledRefresh();
      stopBatchListener();
      stopPrivacyListener();
      browser.bookmarks.onCreated.removeListener(onBookmarkMutated);
      browser.bookmarks.onRemoved.removeListener(onBookmarkMutated);
      browser.bookmarks.onChanged.removeListener(onBookmarkMutated);
      browser.bookmarks.onMoved.removeListener(onBookmarkMutated);
      browser.bookmarks.onImportBegan?.removeListener(onImportBegan);
      browser.bookmarks.onImportEnded?.removeListener(onImportEnded);
    };
  }, [clearScheduledRefresh, firefox, refreshAll, scheduleCoalescedRefresh]);

  const handleUpdatePreferences = async (patch: Partial<Preferences>) => {
    const next = await updatePreferences(patch);
    setPreferences(next);
  };

  const handleGrantFirefoxPerm = async () => {
    const granted = await browser.permissions.request({ origins: ['http://*/*', 'https://*/*'] });
    if (granted) {
      setNeedsFirefoxPerm(false);
    }
  };

  const handleOpenWelcome = () => {
    sendBackgroundRequest({ type: 'OPEN_WELCOME' }).catch(() => {
      window.open(browser.runtime.getURL('/welcome.html'), '_blank');
    });
  };

  const handleSelectTab = (tab: TabKey) => {
    setActiveTab(tab);
    window.location.hash = tab;
  };

  return (
    <WorkbenchJobsProvider
      activeTab={activeTab}
      roots={roots}
      privacyMasks={privacy.masks}
      byok={activeByok}
      locale={preferences.locale}
      onRefresh={refreshAll}
    >
      <WorkbenchShell
        activeTab={activeTab}
        initialQuery={queryState.query}
        queryVersion={queryState.version}
        roots={roots}
        stats={stats}
        favicons={favicons}
        privacy={privacy}
        preferences={preferences}
        byokStore={byokStore}
        activeByok={activeByok}
        blocklist={blocklist}
        needsFirefoxPerm={needsFirefoxPerm}
        firefox={firefox}
        theme={theme}
        onSelectTab={handleSelectTab}
        onUpdatePreferences={handleUpdatePreferences}
        onPrivacyChanged={setPrivacy}
        onRefresh={refreshAll}
        onGrantFirefoxPerm={handleGrantFirefoxPerm}
        onOpenWelcome={handleOpenWelcome}
        onByokStoreSaved={setByokStore}
        onBlocklistSaved={setBlocklist}
      />
    </WorkbenchJobsProvider>
  );
}
