import {
  Activity,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Bookmark,
  CheckCircle2,
  Globe,
  HardDrive,
  Keyboard,
  LayoutGrid,
  Monitor,
  Moon,
  RefreshCw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Sun,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { browser } from 'wxt/browser';
import {
  ColumnsSortStage,
  HeroStage,
  HideNativeBarStage,
  InstantAccessStage,
  TopBarStage,
  WorkbenchStage,
} from '../../src/components/welcome/OnboardingDemos';
import {
  DEFAULT_PREFERENCES,
  HOTZONE_HEIGHT_MAX,
  HOTZONE_HEIGHT_MIN,
  HOTZONE_WIDTH_MAX,
  HOTZONE_WIDTH_MIN,
  type LocaleMode,
  type Preferences,
  type ThemeMode,
} from '../../src/domain/types';
import { getDict } from '../../src/i18n';
import { isFirefoxRuntime } from '../../src/infra/favicon';
import { sendBackgroundRequest } from '../../src/infra/messaging';
import {
  getOnboardingNativeBarConfirmed,
  getPreferences,
  setOnboardingNativeBarConfirmed,
  updatePreferences,
} from '../../src/infra/storage';
import { Presence, useAnimatedKey } from '../../src/components/motion/Presence';

const HIDE_NATIVE_BAR_STEP = 4;
const TOTAL_STEPS = 6;

function resolveTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'light' || mode === 'dark') {
    return mode;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function getBrandLogoUrl(): string {
  try {
    return browser.runtime.getURL('/icon/128.png');
  } catch {
    return '/icon/128.png';
  }
}

export function WelcomeApp() {
  const [step, setStep] = useState(0);
  const { renderedKey: displayedStepKey, state: stepMotionState } = useAnimatedKey(String(step), 120);
  const displayedStep = Number(displayedStepKey);
  const [preferences, setPreferences] = useState<Preferences>(DEFAULT_PREFERENCES);
  const [needsFirefoxPerm, setNeedsFirefoxPerm] = useState(false);
  const [firefoxGrantedNow, setFirefoxGrantedNow] = useState(false);
  const [accessMode, setAccessMode] = useState<0 | 1 | 2>(0);
  const [accessPaused, setAccessPaused] = useState(false);
  const [workbenchTab, setWorkbenchTab] = useState<0 | 1 | 2>(0);
  const [workbenchPaused, setWorkbenchPaused] = useState(false);
  const [nativeBarUnlocked, setNativeBarUnlocked] = useState(false);
  const [hideBarCelebrateSeq, setHideBarCelebrateSeq] = useState(0);
  const [previewVisible, setPreviewVisible] = useState(false);
  const previewTimerRef = useRef<number | null>(null);

  const firefox = isFirefoxRuntime();
  const isMac =
    typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);
  const dict = getDict(preferences.locale);
  const theme = resolveTheme(preferences.theme);
  const logoUrl = getBrandLogoUrl();

  useEffect(() => {
    document.documentElement.setAttribute('data-bsb-theme', theme);
  }, [theme]);

  useEffect(() => {
    document.title = dict.welcomePageTitle;
  }, [dict.welcomePageTitle]);

  useEffect(() => {
    getPreferences()
      .then((loaded) => setPreferences(loaded))
      .catch(() => undefined);

    getOnboardingNativeBarConfirmed()
      .then((confirmed) => {
        if (confirmed) {
          setNativeBarUnlocked(true);
        }
      })
      .catch(() => undefined);

    if (firefox && browser.permissions?.contains) {
      browser.permissions
        .contains({ origins: ['http://*/*', 'https://*/*'] })
        .then((ok) => setNeedsFirefoxPerm(!ok))
        .catch(() => undefined);
    }
  }, [firefox]);

  // Heuristic viewport-height detection when user hides the native bookmarks bar during Step 4.
  useEffect(() => {
    if (step !== HIDE_NATIVE_BAR_STEP || nativeBarUnlocked) {
      return;
    }
    let baselineInner = window.innerHeight;
    let baselineOuter = window.outerHeight;

    const onResize = () => {
      const outerDiff = Math.abs(window.outerHeight - baselineOuter);
      const innerGain = window.innerHeight - baselineInner;
      if (outerDiff <= 4 && innerGain >= 20 && innerGain <= 72) {
        setNativeBarUnlocked(true);
        setHideBarCelebrateSeq((n) => n + 1);
        setOnboardingNativeBarConfirmed(true).catch(() => undefined);
        return;
      }
      if (outerDiff > 4 || innerGain < -16) {
        baselineInner = window.innerHeight;
        baselineOuter = window.outerHeight;
      }
    };

    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [nativeBarUnlocked, step]);

  useEffect(() => {
    if (step === 3 && !accessPaused) {
      const id = window.setInterval(() => {
        setAccessMode((curr) => ((curr + 1) % 3) as 0 | 1 | 2);
      }, 4800);
      return () => window.clearInterval(id);
    }
    if (step === 5 && !workbenchPaused) {
      const id = window.setInterval(() => {
        setWorkbenchTab((curr) => ((curr + 1) % 3) as 0 | 1 | 2);
      }, 4800);
      return () => window.clearInterval(id);
    }
    return undefined;
  }, [step, accessPaused, workbenchPaused]);

  const isNextBlocked = step === HIDE_NATIVE_BAR_STEP && !nativeBarUnlocked;

  const goNext = useCallback(() => {
    if (isNextBlocked) {
      return;
    }
    setStep((curr) => Math.min(TOTAL_STEPS - 1, curr + 1));
  }, [isNextBlocked]);

  const goPrev = useCallback(() => {
    setStep((curr) => Math.max(0, curr - 1));
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
        return;
      }
      if (e.key === 'ArrowRight') {
        goNext();
        return;
      }
      if (e.key === 'ArrowLeft') {
        goPrev();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goNext, goPrev]);

  useEffect(
    () => () => {
      if (previewTimerRef.current !== null) {
        window.clearTimeout(previewTimerRef.current);
      }
    },
    [],
  );

  const showViewportPreview = (persistMs: number) => {
    setPreviewVisible(true);
    if (previewTimerRef.current !== null) {
      window.clearTimeout(previewTimerRef.current);
    }
    previewTimerRef.current = window.setTimeout(() => {
      setPreviewVisible(false);
      previewTimerRef.current = null;
    }, persistMs);
  };

  const patchPreference = async (patch: Partial<Preferences>) => {
    setPreferences((prev) => ({ ...prev, ...patch }));
    const updated = await updatePreferences(patch);
    setPreferences(updated);
  };

  const handleGrantFirefoxPerm = async () => {
    const granted = await browser.permissions.request({ origins: ['http://*/*', 'https://*/*'] });
    if (granted) {
      setNeedsFirefoxPerm(false);
      setFirefoxGrantedNow(true);
    }
  };

  const openWorkbenchAndLeave = async (hash: 'library' | 'settings') => {
    try {
      await sendBackgroundRequest({ type: 'OPEN_WORKBENCH', hash });
      window.close();
    } catch {
      window.location.href = `${browser.runtime.getURL('/workbench.html')}#${hash}`;
    }
  };

  const stepNavLabels = [
    dict.welcomeStep1Nav,
    dict.welcomeStep2Nav,
    dict.welcomeStep3Nav,
    dict.welcomeStep4Nav,
    dict.welcomeStepHideBarNav,
    dict.welcomeStep5Nav,
  ];

  return (
    <div
      data-bsb-theme={theme}
      style={{ backgroundColor: 'var(--bsb-bg)', color: 'var(--bsb-fg)' }}
      className="bsb-root relative min-h-screen w-full flex flex-col justify-between overflow-x-hidden"
    >
      {/* Live Viewport-Top Hotzone Preview when adjusting sliders on Step 2 */}
      <Presence present={previewVisible} variant="dropdown" className="pointer-events-none fixed top-0 left-0 right-0 z-50">
        <div>
          <div
            style={{
              height: `${preferences.hotzoneHeightPx}px`,
              width: `${preferences.hotzoneWidthPercent}%`,
              left: `${(100 - preferences.hotzoneWidthPercent) / 2}%`,
              transition: 'all 120ms var(--bsb-ease-quart)',
            }}
            className="bsb-hotzone-band fixed top-0"
          />
          <div
            style={{
              top: `${preferences.hotzoneHeightPx + 10}px`,
              backgroundColor: 'rgba(20, 23, 29, 0.92)',
              borderColor: 'rgba(245, 158, 11, 0.45)',
              color: '#f8fafc',
              transition: 'all 120ms var(--bsb-ease-quart)',
            }}
            className="fixed left-1/2 -translate-x-1/2 px-3 py-1 rounded-full border font-mono text-[11px] shadow-lg tabular-nums whitespace-nowrap"
          >
            {dict.hotzonePreviewLabel(preferences.hotzoneHeightPx, preferences.hotzoneWidthPercent)}
          </div>
        </div>
      </Presence>

      {/* Top Navigation & Step Progress Rail */}
      <header className="relative z-10 w-full max-w-[1360px] mx-auto px-6 sm:px-8 pt-5 pb-2 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <img
            src={logoUrl}
            alt={dict.appName}
            width={30}
            height={30}
            className="w-[30px] h-[30px] rounded-lg shrink-0 shadow-xs"
          />
          <span className="font-semibold text-[15px] tracking-tight">{dict.appName}</span>
        </div>

        {/* Clickable Fluid Step Pills */}
        <nav aria-label="Onboarding progress" className="hidden md:flex items-center gap-2">
          {stepNavLabels.map((label, idx) => {
            const active = idx === step;
            const visited = idx < step;
            const locked = idx > HIDE_NATIVE_BAR_STEP && !nativeBarUnlocked;
            return (
              <button
                key={label}
                type="button"
                disabled={locked}
                onClick={() => {
                  if (!locked) {
                    setStep(idx);
                  }
                }}
                style={{
                  backgroundColor: active
                    ? 'var(--bsb-accent-soft)'
                    : visited
                      ? 'var(--bsb-surface-subtle)'
                      : 'transparent',
                  borderColor: active ? 'var(--bsb-accent)' : 'var(--bsb-border)',
                  color: active ? 'var(--bsb-accent)' : visited ? 'var(--bsb-fg)' : 'var(--bsb-muted)',
                  transition: 'all 320ms var(--bsb-ease-spring)',
                }}
                className="px-3.5 py-1.5 rounded-full border text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer hover:border-[var(--bsb-border-strong)] disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <span
                  style={{
                    backgroundColor: active || visited ? 'var(--bsb-accent)' : 'var(--bsb-border-strong)',
                    width: active ? '16px' : '6px',
                    transition: 'width 360ms var(--bsb-ease-spring), background-color 240ms ease',
                  }}
                  className="h-1.5 rounded-full shrink-0"
                />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={() => openWorkbenchAndLeave('library')}
          className="text-[13px] font-medium text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] cursor-pointer transition-colors"
        >
          {dict.welcomeSkip}
        </button>
      </header>

      {/* Main Content Area — Generous, Larger Scale */}
      <main className="relative z-10 flex-1 w-full max-w-[1360px] mx-auto px-6 sm:px-8 py-4 sm:py-6 flex items-center">
        <div
          key={`step-grid-${displayedStep}`}
          data-bsb-motion="view"
          data-bsb-state={stepMotionState}
          className="bsb-motion w-full grid grid-cols-1 min-[820px]:grid-cols-12 gap-8 min-[820px]:gap-12 items-center"
        >
          {/* Left Copy & Controls */}
          <section key={`copy-${displayedStep}`} className="min-[820px]:col-span-5 space-y-6">
            {/* Step 0: Welcome */}
            {displayedStep === 0 ? (
              <>
                <div className="space-y-3">
                  <h1 className="bsb-ob-rise bsb-ob-d1 m-0 text-[30px] sm:text-[38px] font-bold tracking-[-0.025em] leading-[1.18]">
                    {dict.welcomeStep1Title}
                  </h1>
                  <p className="bsb-ob-rise bsb-ob-d2 m-0 text-[15px] leading-relaxed text-[var(--bsb-muted)]">
                    {dict.welcomeStep1Desc}
                  </p>
                </div>

                {needsFirefoxPerm ? (
                  <div
                    style={{
                      backgroundColor: 'var(--bsb-warning-soft)',
                      borderColor: 'var(--bsb-warning)',
                    }}
                    className="bsb-ob-rise bsb-ob-d3 rounded-2xl border p-4 space-y-3"
                  >
                    <div className="flex items-start gap-2.5">
                      <ShieldAlert size={18} className="text-[var(--bsb-warning)] shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <div className="text-[14px] font-semibold text-[var(--bsb-fg)]">
                          {dict.welcomeFirefoxGrantTitle}
                        </div>
                        <div className="text-[13px] text-[var(--bsb-muted)] leading-relaxed">
                          {dict.welcomeFirefoxGrantDesc}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleGrantFirefoxPerm}
                      style={{ backgroundColor: 'var(--bsb-accent)', color: 'var(--bsb-accent-fg)' }}
                      className="h-9 px-4 rounded-xl text-[13px] font-semibold cursor-pointer"
                    >
                      {dict.firefoxGrantBtn}
                    </button>
                  </div>
                ) : null}

                {firefoxGrantedNow ? (
                  <div
                    style={{ backgroundColor: 'var(--bsb-success-soft)', color: 'var(--bsb-success)' }}
                    className="bsb-ob-pop rounded-xl px-4 py-2.5 text-[13px] font-medium inline-flex items-center gap-2"
                  >
                    <CheckCircle2 size={16} />
                    <span>{dict.welcomeFirefoxGranted}</span>
                  </div>
                ) : null}

                <div className="bsb-ob-rise bsb-ob-d3 space-y-3.5">
                  {[
                    { icon: HardDrive, title: dict.welcomeStep1Pillar1Title, desc: dict.welcomeStep1Pillar1Desc },
                    { icon: LayoutGrid, title: dict.welcomeStep1Pillar2Title, desc: dict.welcomeStep1Pillar2Desc },
                    { icon: RefreshCw, title: dict.welcomeStep1Pillar3Title, desc: dict.welcomeStep1Pillar3Desc },
                  ].map(({ icon: Icon, title, desc }) => (
                    <div key={title} className="flex items-start gap-3.5">
                      <span
                        style={{ backgroundColor: 'var(--bsb-accent-soft)', color: 'var(--bsb-accent)' }}
                        className="w-8 h-8 rounded-xl inline-flex items-center justify-center shrink-0 mt-0.5"
                      >
                        <Icon size={16} />
                      </span>
                      <div className="space-y-0.5">
                        <div className="text-[14px] font-semibold text-[var(--bsb-fg)]">{title}</div>
                        <div className="text-[13px] text-[var(--bsb-muted)] leading-snug">{desc}</div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Theme & Language */}
                <div
                  style={{ backgroundColor: 'var(--bsb-surface-solid)', borderColor: 'var(--bsb-border)' }}
                  className="bsb-ob-rise bsb-ob-d4 rounded-2xl border p-3.5 space-y-3"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        ['system', Monitor, dict.themeSystem],
                        ['light', Sun, dict.themeLight],
                        ['dark', Moon, dict.themeDark],
                      ] as const
                    ).map(([mode, Icon, label]) => {
                      const active = preferences.theme === mode;
                      return (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => patchPreference({ theme: mode })}
                          style={{
                            backgroundColor: active ? 'var(--bsb-accent-soft)' : 'transparent',
                            borderColor: active ? 'var(--bsb-accent)' : 'transparent',
                            color: active ? 'var(--bsb-accent)' : 'var(--bsb-muted)',
                          }}
                          className="px-3 py-1.5 rounded-lg border text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-all duration-200 hover:text-[var(--bsb-fg)]"
                        >
                          <Icon size={14} />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div
                    style={{ borderColor: 'var(--bsb-border)' }}
                    className="pt-2.5 border-t flex items-center gap-1.5"
                  >
                    <Globe size={14} className="text-[var(--bsb-muted)] shrink-0 ml-1" />
                    {(
                      [
                        ['auto', dict.langAuto],
                        ['zh-CN', '简体中文'],
                        ['en', 'English'],
                      ] as const
                    ).map(([loc, label]) => {
                      const active = preferences.locale === loc;
                      return (
                        <button
                          key={loc}
                          type="button"
                          onClick={() => patchPreference({ locale: loc as LocaleMode })}
                          style={{
                            backgroundColor: active ? 'var(--bsb-accent-soft)' : 'transparent',
                            borderColor: active ? 'var(--bsb-accent)' : 'transparent',
                            color: active ? 'var(--bsb-accent)' : 'var(--bsb-muted)',
                          }}
                          className="px-3 py-1 rounded-lg border text-[13px] font-medium cursor-pointer transition-all duration-200 hover:text-[var(--bsb-fg)]"
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            ) : null}

            {/* Step 1: TopBar & Live Hotzone Sliders */}
            {displayedStep === 1 ? (
              <>
                <div className="space-y-3">
                  <h1 className="bsb-ob-rise bsb-ob-d1 m-0 text-[30px] sm:text-[38px] font-bold tracking-[-0.025em] leading-[1.18]">
                    {dict.welcomeStep2Title}
                  </h1>
                  <p className="bsb-ob-rise bsb-ob-d2 m-0 text-[15px] leading-relaxed text-[var(--bsb-muted)]">
                    {dict.welcomeStep2Desc}
                  </p>
                </div>

                <div
                  style={{ backgroundColor: 'var(--bsb-surface-solid)', borderColor: 'var(--bsb-border)' }}
                  className="bsb-ob-rise bsb-ob-d3 rounded-2xl border p-5 space-y-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[14px] font-semibold">
                      <SlidersHorizontal size={15} className="text-[var(--bsb-accent)]" />
                      <span>{dict.hotzoneTitle}</span>
                    </span>
                    <span className="font-mono text-[13px] text-[var(--bsb-muted)] tabular-nums">
                      {preferences.hotzoneHeightPx}px × {preferences.hotzoneWidthPercent}%
                    </span>
                  </div>

                  <p className="m-0 text-[13px] text-[var(--bsb-muted)]">{dict.welcomeStep2TryHint}</p>

                  <div className="space-y-3.5">
                    <label className="block space-y-1.5">
                      <div className="flex items-center justify-between text-[13px] text-[var(--bsb-muted)]">
                        <span>{dict.hotzoneHeight}</span>
                        <span className="font-mono tabular-nums">{preferences.hotzoneHeightPx}px</span>
                      </div>
                      <input
                        type="range"
                        min={HOTZONE_HEIGHT_MIN}
                        max={HOTZONE_HEIGHT_MAX}
                        step={1}
                        value={preferences.hotzoneHeightPx}
                        onPointerDown={() => showViewportPreview(3000)}
                        onChange={(e) => {
                          showViewportPreview(2200);
                          patchPreference({ hotzoneHeightPx: Number(e.target.value) }).catch(() => undefined);
                        }}
                        onPointerUp={() => showViewportPreview(1000)}
                        onKeyUp={() => showViewportPreview(1000)}
                        className="w-full accent-[var(--bsb-accent)] cursor-pointer"
                      />
                    </label>

                    <label className="block space-y-1.5">
                      <div className="flex items-center justify-between text-[13px] text-[var(--bsb-muted)]">
                        <span>{dict.hotzoneWidth}</span>
                        <span className="font-mono tabular-nums">{preferences.hotzoneWidthPercent}%</span>
                      </div>
                      <input
                        type="range"
                        min={HOTZONE_WIDTH_MIN}
                        max={HOTZONE_WIDTH_MAX}
                        step={1}
                        value={preferences.hotzoneWidthPercent}
                        onPointerDown={() => showViewportPreview(3000)}
                        onChange={(e) => {
                          showViewportPreview(2200);
                          patchPreference({ hotzoneWidthPercent: Number(e.target.value) }).catch(() => undefined);
                        }}
                        onPointerUp={() => showViewportPreview(1000)}
                        onKeyUp={() => showViewportPreview(1000)}
                        className="w-full accent-[var(--bsb-accent)] cursor-pointer"
                      />
                    </label>
                  </div>
                </div>
              </>
            ) : null}

            {/* Step 2: Multi-Column & Smart Sorting (clean title + desc only) */}
            {displayedStep === 2 ? (
              <div className="space-y-3.5">
                <h1 className="bsb-ob-rise bsb-ob-d1 m-0 text-[30px] sm:text-[38px] font-bold tracking-[-0.025em] leading-[1.18]">
                  {dict.welcomeStep3Title}
                </h1>
                <p className="bsb-ob-rise bsb-ob-d2 m-0 text-[15px] leading-relaxed text-[var(--bsb-muted)]">
                  {dict.welcomeStep3Desc}
                </p>
              </div>
            ) : null}

            {/* Step 3: Quick Access */}
            {displayedStep === 3 ? (
              <>
                <div className="space-y-3">
                  <h1 className="bsb-ob-rise bsb-ob-d1 m-0 text-[30px] sm:text-[38px] font-bold tracking-[-0.025em] leading-[1.18]">
                    {dict.welcomeStep4Title}
                  </h1>
                  <p className="bsb-ob-rise bsb-ob-d2 m-0 text-[15px] leading-relaxed text-[var(--bsb-muted)]">
                    {dict.welcomeStep4Desc}
                  </p>
                </div>

                <div className="bsb-ob-rise bsb-ob-d3 space-y-2.5">
                  {[
                    { id: 0 as const, icon: Keyboard, title: dict.welcomeStep4Mode1Title, desc: dict.welcomeStep4Mode1Desc },
                    { id: 1 as const, icon: Search, title: dict.welcomeStep4Mode2Title, desc: dict.welcomeStep4Mode2Desc },
                    { id: 2 as const, icon: Bookmark, title: dict.welcomeStep4Mode3Title, desc: dict.welcomeStep4Mode3Desc },
                  ].map(({ id, icon: Icon, title, desc }) => {
                    const active = accessMode === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          setAccessPaused(true);
                          setAccessMode(id);
                        }}
                        style={{
                          backgroundColor: active ? 'var(--bsb-accent-soft)' : 'var(--bsb-surface-solid)',
                          borderColor: active ? 'var(--bsb-accent)' : 'var(--bsb-border)',
                          transition: 'all 280ms var(--bsb-ease-quart)',
                        }}
                        className="w-full rounded-2xl border p-3.5 text-left flex items-start gap-3.5 cursor-pointer hover:border-[var(--bsb-border-strong)]"
                      >
                        <span
                          style={{
                            backgroundColor: active ? 'var(--bsb-accent)' : 'var(--bsb-surface-subtle)',
                            color: active ? 'var(--bsb-accent-fg)' : 'var(--bsb-muted)',
                          }}
                          className="w-9 h-9 rounded-xl inline-flex items-center justify-center shrink-0 mt-0.5 transition-colors duration-200"
                        >
                          <Icon size={16} />
                        </span>
                        <span className="space-y-0.5">
                          <span className="block text-[14px] font-semibold text-[var(--bsb-fg)]">{title}</span>
                          <span className="block text-[13px] text-[var(--bsb-muted)] leading-snug">{desc}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </>
            ) : null}

            {/* Step 4: Hide Built-in Browser Bookmarks Bar */}
            {displayedStep === HIDE_NATIVE_BAR_STEP ? (
              <>
                <div className="space-y-3">
                  <h1 className="bsb-ob-rise bsb-ob-d1 m-0 text-[30px] sm:text-[38px] font-bold tracking-[-0.025em] leading-[1.18]">
                    {dict.welcomeStepHideBarTitle}
                  </h1>
                  <p className="bsb-ob-rise bsb-ob-d2 m-0 text-[15px] leading-relaxed text-[var(--bsb-muted)]">
                    {dict.welcomeStepHideBarDesc}
                  </p>
                </div>

                <div
                  style={{ backgroundColor: 'var(--bsb-surface-solid)', borderColor: 'var(--bsb-border)' }}
                  className="bsb-ob-rise bsb-ob-d3 rounded-2xl border p-5 space-y-3"
                >
                  <div className="inline-flex items-center gap-2 text-[14px] font-semibold">
                    <Keyboard size={16} className="text-[var(--bsb-accent)]" />
                    <span className="font-mono">
                      {isMac ? dict.welcomeStepHideBarShortcutMac : dict.welcomeStepHideBarShortcutWin}
                    </span>
                  </div>

                  <p className="m-0 text-[13px] text-[var(--bsb-muted)] leading-relaxed">
                    {nativeBarUnlocked ? dict.welcomeStepHideBarDoneHint : dict.welcomeStepHideBarKeyHint}
                  </p>
                </div>

                {!nativeBarUnlocked ? (
                  <button
                    type="button"
                    onClick={() => {
                      setNativeBarUnlocked(true);
                      setHideBarCelebrateSeq((n) => n + 1);
                      setOnboardingNativeBarConfirmed(true).catch(() => undefined);
                    }}
                    className="bsb-ob-rise bsb-ob-d4 text-[12.5px] text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] underline underline-offset-4 cursor-pointer transition-colors"
                  >
                    {dict.welcomeStepHideBarAlreadyHidden}
                  </button>
                ) : null}
              </>
            ) : null}

            {/* Step 5: Workbench */}
            {displayedStep === 5 ? (
              <>
                <div className="space-y-3">
                  <h1 className="bsb-ob-rise bsb-ob-d1 m-0 text-[30px] sm:text-[38px] font-bold tracking-[-0.025em] leading-[1.18]">
                    {dict.welcomeStep5Title}
                  </h1>
                  <p className="bsb-ob-rise bsb-ob-d2 m-0 text-[15px] leading-relaxed text-[var(--bsb-muted)]">
                    {dict.welcomeStep5Desc}
                  </p>
                </div>

                <div className="bsb-ob-rise bsb-ob-d3 space-y-2.5">
                  {[
                    { id: 0 as const, icon: Sparkles, title: dict.welcomeStep5Card1Title, desc: dict.welcomeStep5Card1Desc },
                    { id: 1 as const, icon: Activity, title: dict.welcomeStep5Card2Title, desc: dict.welcomeStep5Card2Desc },
                    { id: 2 as const, icon: ArrowLeftRight, title: dict.welcomeStep5Card3Title, desc: dict.welcomeStep5Card3Desc },
                  ].map(({ id, icon: Icon, title, desc }) => {
                    const active = workbenchTab === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          setWorkbenchPaused(true);
                          setWorkbenchTab(id);
                        }}
                        style={{
                          backgroundColor: active ? 'var(--bsb-accent-soft)' : 'var(--bsb-surface-solid)',
                          borderColor: active ? 'var(--bsb-accent)' : 'var(--bsb-border)',
                          transition: 'all 280ms var(--bsb-ease-quart)',
                        }}
                        className="w-full rounded-2xl border p-3.5 text-left flex items-start gap-3.5 cursor-pointer hover:border-[var(--bsb-border-strong)]"
                      >
                        <span
                          style={{
                            backgroundColor: active ? 'var(--bsb-accent)' : 'var(--bsb-surface-subtle)',
                            color: active ? 'var(--bsb-accent-fg)' : 'var(--bsb-muted)',
                          }}
                          className="w-9 h-9 rounded-xl inline-flex items-center justify-center shrink-0 mt-0.5 transition-colors duration-200"
                        >
                          <Icon size={16} />
                        </span>
                        <span className="space-y-0.5">
                          <span className="block text-[14px] font-semibold text-[var(--bsb-fg)]">{title}</span>
                          <span className="block text-[13px] text-[var(--bsb-muted)] leading-snug">{desc}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </>
            ) : null}
          </section>

          {/* Right Animated Demo Stage — Larger Viewport */}
          <section key={`stage-${displayedStep}`} className="min-[820px]:col-span-7 bsb-ob-stage">
            {displayedStep === 0 ? <HeroStage locale={preferences.locale} logoUrl={logoUrl} /> : null}
            {displayedStep === 1 ? (
              <TopBarStage
                locale={preferences.locale}
                hotzoneHeightPx={preferences.hotzoneHeightPx}
                hotzoneWidthPercent={preferences.hotzoneWidthPercent}
              />
            ) : null}
            {displayedStep === 2 ? <ColumnsSortStage locale={preferences.locale} /> : null}
            {displayedStep === 3 ? (
              <InstantAccessStage
                locale={preferences.locale}
                activeMode={accessMode}
                onSelectMode={(m) => {
                  setAccessPaused(true);
                  setAccessMode(m);
                }}
              />
            ) : null}
            {displayedStep === HIDE_NATIVE_BAR_STEP ? (
              <HideNativeBarStage
                locale={preferences.locale}
                isMac={isMac}
                unlocked={nativeBarUnlocked}
                celebrateSeq={hideBarCelebrateSeq}
              />
            ) : null}
            {displayedStep === 5 ? (
              <WorkbenchStage
                locale={preferences.locale}
                activeTab={workbenchTab}
                onSelectTab={(t) => {
                  setWorkbenchPaused(true);
                  setWorkbenchTab(t);
                }}
              />
            ) : null}
          </section>
        </div>
      </main>

      {/* Bottom Stepper Footer */}
      <footer className="relative z-10 w-full max-w-[1360px] mx-auto px-6 sm:px-8 pb-6 pt-2 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {step > 0 ? (
            <button
              type="button"
              onClick={goPrev}
              style={{
                backgroundColor: 'var(--bsb-surface-solid)',
                borderColor: 'var(--bsb-border-strong)',
                color: 'var(--bsb-fg)',
              }}
              className="bsb-btn h-11 px-4 rounded-xl border text-[13.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer hover:border-[var(--bsb-accent)]"
            >
              <ArrowLeft size={16} />
              <span>{dict.welcomePrev}</span>
            </button>
          ) : null}
          <span className="text-[13px] font-mono text-[var(--bsb-muted)] tabular-nums">
            {dict.welcomeStepCounter(step + 1, TOTAL_STEPS)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {step < TOTAL_STEPS - 1 ? (
            <>
              {isNextBlocked ? (
                <span className="text-[12px] text-[var(--bsb-muted)]">
                  {dict.welcomeStepHideBarLockedHint}
                </span>
              ) : null}
              <button
                type="button"
                disabled={isNextBlocked}
                onClick={goNext}
                style={{ backgroundColor: 'var(--bsb-accent)', color: 'var(--bsb-accent-fg)' }}
                className="bsb-btn h-11 px-6 rounded-xl text-[13.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <span>{dict.welcomeNext}</span>
                <ArrowRight size={16} />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => openWorkbenchAndLeave('settings')}
                style={{
                  backgroundColor: 'var(--bsb-surface-solid)',
                  borderColor: 'var(--bsb-border-strong)',
                  color: 'var(--bsb-fg)',
                }}
                className="bsb-btn h-11 px-5 rounded-xl border text-[13.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer hover:border-[var(--bsb-accent)] hover:text-[var(--bsb-accent)]"
              >
                <Sparkles size={15} />
                <span>{dict.welcomeFinishAi}</span>
              </button>
              <button
                type="button"
                onClick={() => openWorkbenchAndLeave('library')}
                style={{ backgroundColor: 'var(--bsb-accent)', color: 'var(--bsb-accent-fg)' }}
                className="bsb-btn h-11 px-6 rounded-xl text-[13.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <span>{dict.welcomeFinishWorkbench}</span>
                <ArrowRight size={16} />
              </button>
            </>
          )}
        </div>
      </footer>
    </div>
  );
}
