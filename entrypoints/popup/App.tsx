import {
  BookmarkCheck,
  BookmarkPlus,
  BookOpen,
  LayoutGrid,
  ShieldAlert,
  ShieldOff,
  SlidersHorizontal,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import { extractHostname } from '../../src/domain/canonical-url';
import {
  DEFAULT_PREFERENCES,
  HOTZONE_HEIGHT_MAX,
  HOTZONE_HEIGHT_MIN,
  HOTZONE_WIDTH_MAX,
  HOTZONE_WIDTH_MIN,
  type LocaleMode,
  type Preferences,
  type SearchBarMode,
  type SortMode,
  type ThemeMode,
  type TopBarRowMode,
  type TriggerSensitivity,
} from '../../src/domain/types';
import { getDict } from '../../src/i18n';
import { isFirefoxRuntime } from '../../src/infra/favicon';
import { sendBackgroundRequest, type ContentScriptEvent } from '../../src/infra/messaging';
import { getPreferences, getSiteBlocklist, toggleBlockedDomain, updatePreferences } from '../../src/infra/storage';
import { Presence } from '../../src/components/motion/Presence';

const RESTRICTED_STORE_HOSTS = new Set([
  'chrome.google.com',
  'chromewebstore.google.com',
  'microsoftedge.microsoft.com',
  'addons.mozilla.org',
]);

function isNormalWebUrl(rawUrl: string | undefined): boolean {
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

function resolveTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'light' || mode === 'dark') {
    return mode;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function PopupApp() {
  const [prefs, setPrefs] = useState<Preferences>(DEFAULT_PREFERENCES);
  const [blocklist, setBlocklist] = useState<string[]>([]);
  const [tabInfo, setTabInfo] = useState<{
    tabId: number | null;
    title: string;
    url: string;
    injectable: boolean;
    hostname: string;
  }>({
    tabId: null,
    title: '',
    url: '',
    injectable: false,
    hostname: '',
  });
  const [savedFlag, setSavedFlag] = useState(false);
  const [needsFirefoxPerm, setNeedsFirefoxPerm] = useState(false);

  const dict = getDict(prefs.locale);
  const theme = resolveTheme(prefs.theme);

  useEffect(() => {
    document.documentElement.setAttribute('data-bsb-theme', theme);
  }, [theme]);

  useEffect(() => {
    const init = async () => {
      const [loadedPrefs, loadedBlocklist, tabs] = await Promise.all([
        getPreferences(),
        getSiteBlocklist(),
        browser.tabs.query({ active: true, currentWindow: true }),
      ]);
      setPrefs(loadedPrefs);
      setBlocklist(loadedBlocklist);

      const active = tabs[0];
      const url = active?.url ?? '';
      const injectable = isNormalWebUrl(url);
      setTabInfo({
        tabId: typeof active?.id === 'number' ? active.id : null,
        title: active?.title ?? url,
        url,
        injectable,
        hostname: injectable ? extractHostname(url) : '',
      });

      if (!injectable && loadedPrefs.restrictedPopupOpensWorkbench) {
        await sendBackgroundRequest({ type: 'OPEN_WORKBENCH', hash: 'library' });
        window.close();
        return;
      }

      if (isFirefoxRuntime() && browser.permissions?.contains) {
        const granted = await browser.permissions.contains({ origins: ['http://*/*', 'https://*/*'] });
        setNeedsFirefoxPerm(!granted);
      }
    };
    init().catch(() => undefined);
  }, []);

  const patchPref = async (patch: Partial<Preferences>) => {
    setPrefs((prev) => ({ ...prev, ...patch }));
    const updated = await updatePreferences(patch);
    setPrefs(updated);
  };

  const notifyTabHotzonePreview = (heightPx: number, widthPercent: number, persistMs: number) => {
    if (!tabInfo.injectable || tabInfo.tabId === null) {
      return;
    }
    const event: ContentScriptEvent = {
      type: 'PREVIEW_HOTZONE',
      heightPx,
      widthPercent,
      persistMs,
    };
    browser.tabs.sendMessage(tabInfo.tabId, event).catch(() => undefined);
  };

  useEffect(() => {
    const clearOnExit = () => {
      if (!tabInfo.injectable || tabInfo.tabId === null) {
        return;
      }
      const event: ContentScriptEvent = { type: 'CLEAR_HOTZONE_PREVIEW' };
      browser.tabs.sendMessage(tabInfo.tabId, event).catch(() => undefined);
    };
    window.addEventListener('pagehide', clearOnExit);
    return () => {
      window.removeEventListener('pagehide', clearOnExit);
      clearOnExit();
    };
  }, [tabInfo.injectable, tabInfo.tabId]);

  const handleGrantFirefoxPermissions = async () => {
    const ok = await browser.permissions.request({ origins: ['http://*/*', 'https://*/*'] });
    if (ok) {
      setNeedsFirefoxPerm(false);
    }
  };

  const handleBookmarkPage = async () => {
    if (!tabInfo.url) {
      return;
    }
    await sendBackgroundRequest({
      type: 'BOOKMARK_CURRENT_PAGE',
      title: tabInfo.title,
      url: tabInfo.url,
    });
    setSavedFlag(true);
    window.setTimeout(() => setSavedFlag(false), 1600);
  };

  const isBlockedHere = tabInfo.hostname.length > 0 && blocklist.includes(tabInfo.hostname);

  const handleToggleBlockHere = async () => {
    if (!tabInfo.hostname) {
      return;
    }
    const next = await toggleBlockedDomain(tabInfo.hostname);
    setBlocklist(next);
  };

  const openWorkbench = async (hash: string) => {
    await sendBackgroundRequest({ type: 'OPEN_WORKBENCH', hash });
    window.close();
  };

  const openWelcome = async () => {
    await sendBackgroundRequest({ type: 'OPEN_WELCOME' });
    window.close();
  };

  const segClass = (active: boolean) =>
    `bsb-btn px-2 py-1.5 rounded-lg border text-[11.5px] font-medium cursor-pointer ${
      active
        ? 'border-[var(--bsb-accent)] bg-[var(--bsb-accent-soft)] text-[var(--bsb-accent)]'
        : 'border-[var(--bsb-border)] bg-[var(--bsb-surface-subtle)] text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)]'
    }`;

  return (
    <div
      data-bsb-theme={theme}
      style={{ backgroundColor: 'var(--bsb-bg)', color: 'var(--bsb-fg)' }}
      className="bsb-root bsb-animate-view p-3.5 space-y-3.5 text-[12px]"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--bsb-border)]">
        <div className="flex items-center gap-2 font-semibold text-[13px]">
          <SlidersHorizontal size={15} className="text-[var(--bsb-accent)]" />
          <span>{dict.appName}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            title={dict.popupOpenGuideTitle}
            aria-label={dict.popupOpenGuideTitle}
            onClick={openWelcome}
            style={{
              backgroundColor: 'var(--bsb-surface-subtle)',
              borderColor: 'var(--bsb-border)',
              color: 'var(--bsb-muted)',
            }}
            className="bsb-btn w-6 h-6 rounded-md border inline-flex items-center justify-center cursor-pointer hover:border-[var(--bsb-accent)] hover:text-[var(--bsb-accent)]"
          >
            <BookOpen size={12.5} />
          </button>
          <kbd
            style={{
              backgroundColor: 'var(--bsb-surface-subtle)',
              borderColor: 'var(--bsb-border)',
              color: 'var(--bsb-muted)',
            }}
            className="px-1.5 py-0.5 rounded border font-mono text-[10.5px]"
          >
            Alt+B
          </kbd>
        </div>
      </div>

      {/* Firefox Host Permission Onboarding */}
      <Presence present={needsFirefoxPerm} variant="banner">
        <div
          style={{
            backgroundColor: 'var(--bsb-warning-soft)',
            borderColor: 'var(--bsb-warning)',
          }}
          className="rounded-xl border p-2.5 space-y-2 text-[11.5px]"
        >
          <div className="flex items-start gap-2">
            <ShieldAlert size={15} className="shrink-0 mt-0.5 text-[var(--bsb-warning)]" />
            <span>{dict.firefoxPermBanner}</span>
          </div>
          <button
            type="button"
            onClick={handleGrantFirefoxPermissions}
            style={{ backgroundColor: 'var(--bsb-accent)', color: 'var(--bsb-accent-fg)' }}
            className="bsb-btn w-full py-1.5 rounded-lg font-medium cursor-pointer"
          >
            {dict.firefoxGrantBtn}
          </button>
        </div>
      </Presence>

      {/* Restricted Page CTA or Current Page Actions */}
      {!tabInfo.injectable ? (
        <div
          style={{
            backgroundColor: 'var(--bsb-surface-solid)',
            borderColor: 'var(--bsb-border-strong)',
          }}
          className="rounded-xl border p-3 space-y-2"
        >
          <div className="text-[11.5px] text-[var(--bsb-muted)]">{dict.popupRestrictedNotice}</div>
          <button
            type="button"
            onClick={() => openWorkbench('library')}
            style={{ backgroundColor: 'var(--bsb-accent)', color: 'var(--bsb-accent-fg)' }}
            className="bsb-btn w-full py-2 rounded-lg font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <LayoutGrid size={14} />
            <span>{dict.popupOpenWorkbenchCta}</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={handleBookmarkPage}
            style={{
              backgroundColor: savedFlag ? 'var(--bsb-success-soft)' : 'var(--bsb-surface-solid)',
              borderColor: savedFlag ? 'var(--bsb-success)' : 'var(--bsb-border-strong)',
              color: savedFlag ? 'var(--bsb-success)' : 'var(--bsb-fg)',
            }}
            className="bsb-btn py-2 px-2.5 rounded-xl border font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {savedFlag ? <BookmarkCheck size={14} /> : <BookmarkPlus size={14} />}
            <span className="truncate">{savedFlag ? dict.bookmarked : dict.bookmarkCurrentPage}</span>
          </button>
          <button
            type="button"
            onClick={handleToggleBlockHere}
            style={{
              backgroundColor: isBlockedHere ? 'var(--bsb-danger-soft)' : 'var(--bsb-surface-solid)',
              borderColor: isBlockedHere ? 'var(--bsb-danger)' : 'var(--bsb-border-strong)',
              color: isBlockedHere ? 'var(--bsb-danger)' : 'var(--bsb-muted)',
            }}
            className="bsb-btn py-2 px-2.5 rounded-xl border font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer hover:text-[var(--bsb-fg)]"
          >
            <ShieldOff size={14} />
            <span className="truncate">{isBlockedHere ? dict.popupUnblockSite : dict.popupBlockSite}</span>
          </button>
        </div>
      )}

      {/* Search Bar Mode */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-medium text-[var(--bsb-muted)]">{dict.popupSearchStyle}</div>
        <div className="grid grid-cols-2 gap-1.5">
          {(['icon', 'input'] as const).map((mode: SearchBarMode) => (
            <button
              key={mode}
              type="button"
              onClick={() => patchPref({ searchBarMode: mode })}
              className={segClass(prefs.searchBarMode === mode)}
            >
              {mode === 'icon' ? dict.popupSearchIcon : dict.popupSearchInput}
            </button>
          ))}
        </div>
      </div>

      {/* TopBar Row Layout */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-medium text-[var(--bsb-muted)]">{dict.popupRowStyle}</div>
        <div className="grid grid-cols-2 gap-1.5">
          {(['single', 'wrap'] as const).map((mode: TopBarRowMode) => (
            <button
              key={mode}
              type="button"
              onClick={() => patchPref({ topBarRowMode: mode })}
              className={segClass(prefs.topBarRowMode === mode)}
            >
              {mode === 'single' ? dict.popupRowSingle : dict.popupRowWrap}
            </button>
          ))}
        </div>
      </div>

      {/* Folder Sort Mode */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-medium text-[var(--bsb-muted)]">{dict.popupSortMode}</div>
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              ['recency', dict.sortRecency],
              ['visits', dict.sortVisits],
              ['added', dict.sortAdded],
              ['native', dict.sortNative],
            ] as const
          ).map(([mode, label]: readonly [SortMode, string]) => (
            <button
              key={mode}
              type="button"
              onClick={() => patchPref({ sortMode: mode })}
              className={segClass(prefs.sortMode === mode)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Edge Trigger Sensitivity */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-medium text-[var(--bsb-muted)]">{dict.popupSensitivity}</div>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              ['fast', dict.sensFast],
              ['standard', dict.sensStandard],
              ['steady', dict.sensSteady],
            ] as const
          ).map(([mode, label]: readonly [TriggerSensitivity, string]) => (
            <button
              key={mode}
              type="button"
              onClick={() => patchPref({ sensitivity: mode })}
              className={segClass(prefs.sensitivity === mode)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* TriggerHotzone Size Controls */}
      <div
        style={{ backgroundColor: 'var(--bsb-surface-solid)', borderColor: 'var(--bsb-border)' }}
        className="rounded-xl border p-2.5 space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="font-medium text-[var(--bsb-muted)]">{dict.hotzoneTitle}</span>
          <span className="font-mono text-[11px] text-[var(--bsb-fg)] tabular-nums">
            {prefs.hotzoneHeightPx}px × {prefs.hotzoneWidthPercent}%
          </span>
        </div>

        <label className="block space-y-1">
          <div className="flex items-center justify-between text-[11px] text-[var(--bsb-muted)]">
            <span>{dict.hotzoneHeight}</span>
            <span className="font-mono tabular-nums">{prefs.hotzoneHeightPx}px</span>
          </div>
          <input
            type="range"
            min={HOTZONE_HEIGHT_MIN}
            max={HOTZONE_HEIGHT_MAX}
            step={1}
            value={prefs.hotzoneHeightPx}
            onPointerDown={() =>
              notifyTabHotzonePreview(prefs.hotzoneHeightPx, prefs.hotzoneWidthPercent, 3000)
            }
            onChange={(e) => {
              const nextHeight = Number(e.target.value);
              notifyTabHotzonePreview(nextHeight, prefs.hotzoneWidthPercent, 2200);
              patchPref({ hotzoneHeightPx: nextHeight }).catch(() => undefined);
            }}
            onPointerUp={() =>
              notifyTabHotzonePreview(prefs.hotzoneHeightPx, prefs.hotzoneWidthPercent, 1000)
            }
            onKeyUp={() =>
              notifyTabHotzonePreview(prefs.hotzoneHeightPx, prefs.hotzoneWidthPercent, 1000)
            }
            className="w-full accent-[var(--bsb-accent)] cursor-pointer"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex items-center justify-between text-[11px] text-[var(--bsb-muted)]">
            <span>{dict.hotzoneWidth}</span>
            <span className="font-mono tabular-nums">{prefs.hotzoneWidthPercent}%</span>
          </div>
          <input
            type="range"
            min={HOTZONE_WIDTH_MIN}
            max={HOTZONE_WIDTH_MAX}
            step={1}
            value={prefs.hotzoneWidthPercent}
            onPointerDown={() =>
              notifyTabHotzonePreview(prefs.hotzoneHeightPx, prefs.hotzoneWidthPercent, 3000)
            }
            onChange={(e) => {
              const nextWidth = Number(e.target.value);
              notifyTabHotzonePreview(prefs.hotzoneHeightPx, nextWidth, 2200);
              patchPref({ hotzoneWidthPercent: nextWidth }).catch(() => undefined);
            }}
            onPointerUp={() =>
              notifyTabHotzonePreview(prefs.hotzoneHeightPx, prefs.hotzoneWidthPercent, 1000)
            }
            onKeyUp={() =>
              notifyTabHotzonePreview(prefs.hotzoneHeightPx, prefs.hotzoneWidthPercent, 1000)
            }
            className="w-full accent-[var(--bsb-accent)] cursor-pointer"
          />
        </label>

        {!tabInfo.injectable ? (
          <div className="space-y-1 pt-0.5">
            <div
              style={{ backgroundColor: 'var(--bsb-surface-subtle)', borderColor: 'var(--bsb-border)' }}
              className="relative h-10 w-full rounded-lg border overflow-hidden"
            >
              <div
                style={{
                  height: `${prefs.hotzoneHeightPx}px`,
                  width: `${prefs.hotzoneWidthPercent}%`,
                  left: `${(100 - prefs.hotzoneWidthPercent) / 2}%`,
                }}
                className="bsb-hotzone-band absolute top-0 transition-all duration-75"
              />
            </div>
            <div className="text-[10.5px] text-[var(--bsb-muted)]">{dict.hotzoneRestrictedPreview}</div>
          </div>
        ) : null}
      </div>

      {/* Theme & Language */}
      <div className="grid grid-cols-2 gap-2 pt-1">
        <label className="space-y-1">
          <span className="block text-[11px] font-medium text-[var(--bsb-muted)]">{dict.popupTheme}</span>
          <select
            value={prefs.theme}
            onChange={(e) => patchPref({ theme: e.target.value as ThemeMode })}
            style={{
              backgroundColor: 'var(--bsb-surface-solid)',
              borderColor: 'var(--bsb-border-strong)',
              color: 'var(--bsb-fg)',
            }}
            className="w-full h-8 px-2 rounded-lg border text-[11.5px] outline-none"
          >
            <option value="system">{dict.themeSystem}</option>
            <option value="light">{dict.themeLight}</option>
            <option value="dark">{dict.themeDark}</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] font-medium text-[var(--bsb-muted)]">{dict.popupLanguage}</span>
          <select
            value={prefs.locale}
            onChange={(e) => patchPref({ locale: e.target.value as LocaleMode })}
            style={{
              backgroundColor: 'var(--bsb-surface-solid)',
              borderColor: 'var(--bsb-border-strong)',
              color: 'var(--bsb-fg)',
            }}
            className="w-full h-8 px-2 rounded-lg border text-[11.5px] outline-none"
          >
            <option value="auto">{dict.langAuto}</option>
            <option value="zh-CN">简体中文</option>
            <option value="en">English</option>
          </select>
        </label>
      </div>

      {/* Workbench Footer Action */}
      <div className="pt-2 border-t border-[var(--bsb-border)]">
        <button
          type="button"
          onClick={() => openWorkbench('library')}
          style={{
            backgroundColor: 'var(--bsb-surface-solid)',
            borderColor: 'var(--bsb-border-strong)',
            color: 'var(--bsb-fg)',
          }}
          className="bsb-btn w-full py-2 rounded-xl border font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer hover:border-[var(--bsb-accent)] hover:text-[var(--bsb-accent)]"
        >
          <LayoutGrid size={14} />
          <span>{dict.popupOpenWorkbenchCta}</span>
        </button>
      </div>
    </div>
  );
}
