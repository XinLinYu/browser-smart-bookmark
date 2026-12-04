import {
  Activity,
  ArrowLeftRight,
  ArrowRight,
  ArrowRightLeft,
  Bookmark,
  BookmarkCheck,
  BookmarkPlus,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  FileCode2,
  FileJson,
  Folder,
  Globe,
  History,
  Keyboard,
  LayoutGrid,
  MousePointer2,
  Play,
  RotateCcw,
  Search,
  ShieldOff,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  VolumeX,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MODEL_PROVIDERS } from '../../domain/ai-providers';
import type { LocaleMode, SortMode } from '../../domain/types';
import { getDict, getSortLabel, resolveLocale } from '../../i18n';
import { ProviderLogo } from '../ProviderLogo';

interface BrowserShellProps {
  readonly urlLabel: string;
  readonly children: React.ReactNode;
  readonly badge?: string;
}

function BrowserShell({ urlLabel, children, badge }: BrowserShellProps) {
  return (
    <div
      style={{
        backgroundColor: 'var(--bsb-surface-solid)',
        borderColor: 'var(--bsb-border-strong)',
        boxShadow: 'var(--bsb-shadow)',
      }}
      className="relative w-full rounded-2xl border overflow-hidden select-none"
    >
      {/* Window Chrome */}
      <div
        style={{ backgroundColor: 'var(--bsb-surface-subtle)', borderColor: 'var(--bsb-border)' }}
        className="h-11 px-4 border-b flex items-center justify-between gap-3"
      >
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="w-3 h-3 rounded-full bg-[#ff5f57]/80" />
          <span className="w-3 h-3 rounded-full bg-[#febc2e]/80" />
          <span className="w-3 h-3 rounded-full bg-[#28c840]/80" />
        </div>
        <div
          style={{
            backgroundColor: 'var(--bsb-surface-solid)',
            borderColor: 'var(--bsb-border)',
            color: 'var(--bsb-muted)',
          }}
          className="flex-1 max-w-[360px] h-7 px-3 rounded-md border flex items-center justify-center gap-1.5 text-[11.5px] font-mono truncate"
        >
          <Globe size={12} className="shrink-0 opacity-70" />
          <span className="truncate">{urlLabel}</span>
        </div>
        <div className="shrink-0 min-w-[52px] flex justify-end">
          {badge ? (
            <span
              style={{ backgroundColor: 'var(--bsb-accent-soft)', color: 'var(--bsb-accent)' }}
              className="px-2.5 py-0.5 rounded-full text-[11px] font-medium"
            >
              {badge}
            </span>
          ) : null}
        </div>
      </div>

      {/* Generous Viewport */}
      <div className="relative h-[430px] sm:h-[470px] lg:h-[510px] overflow-hidden">{children}</div>
    </div>
  );
}

/* ==========================================================================
   Stage 0: Hero — Real Plugin Logo + Clean Floating TopBar Preview
   ========================================================================== */

export function HeroStage({
  locale,
  logoUrl,
}: {
  readonly locale: LocaleMode;
  readonly logoUrl: string;
}) {
  const dict = getDict(locale);
  const isZh = resolveLocale(locale) === 'zh-CN';
  const previewChips = isZh
    ? ['GitHub', 'Figma', '前端工具', '设计灵感', '日常文档']
    : ['GitHub', 'Figma', 'Dev Tools', 'Design', 'Docs'];
  const browsers = ['Chrome', 'Edge', 'Firefox'];

  return (
    <BrowserShell urlLabel={isZh ? '新标签页' : 'New Tab'}>
      <div className="relative h-full w-full flex flex-col items-center justify-center p-8 overflow-hidden">
        <div className="bsb-ob-dot-grid absolute inset-0 opacity-35 pointer-events-none" />

        <div
          style={{ backgroundColor: 'var(--bsb-accent)' }}
          className="absolute top-0 left-1/2 -translate-x-1/2 w-[52%] h-[3px] rounded-b-full opacity-80"
        />

        {/* Floating TopBar Preview Ribbon */}
        <div
          style={{
            backgroundColor: 'var(--bsb-surface)',
            borderColor: 'var(--bsb-border-strong)',
          }}
          className="bsb-ob-float-slow relative z-10 mb-9 px-3.5 py-2.5 rounded-xl border backdrop-blur-md shadow-md flex items-center gap-2 max-w-full overflow-hidden"
        >
          <span
            style={{ backgroundColor: 'var(--bsb-surface-subtle)', color: 'var(--bsb-muted)' }}
            className="w-7 h-7 rounded-md inline-flex items-center justify-center shrink-0"
          >
            <Search size={13} />
          </span>
          <span style={{ backgroundColor: 'var(--bsb-border)' }} className="w-px h-5 shrink-0" />
          {previewChips.map((chip, idx) => (
            <span
              key={chip}
              style={{
                backgroundColor: idx === 3 ? 'var(--bsb-accent-soft)' : 'var(--bsb-surface-subtle)',
                borderColor: idx === 3 ? 'var(--bsb-accent)' : 'var(--bsb-border)',
                color: idx === 3 ? 'var(--bsb-accent)' : 'var(--bsb-fg)',
              }}
              className="px-2.5 py-1.5 rounded-lg border text-[12px] font-medium whitespace-nowrap inline-flex items-center gap-1.5"
            >
              {idx >= 2 ? (
                <Folder size={12} className="text-[var(--bsb-accent)]" />
              ) : (
                <Bookmark size={11} />
              )}
              <span>{chip}</span>
            </span>
          ))}
        </div>

        {/* Real Plugin Icon */}
        <div className="relative z-10 flex flex-col items-center text-center space-y-4">
          <img
            src={logoUrl}
            alt={dict.appName}
            width={76}
            height={76}
            className="w-[76px] h-[76px] rounded-2xl shadow-lg"
          />

          <div className="space-y-1.5">
            <div className="text-[19px] font-semibold tracking-tight text-[var(--bsb-fg)]">
              {dict.appName}
            </div>
            <div className="text-[13px] text-[var(--bsb-muted)]">
              {isZh ? '桌面浏览器书签增强扩展' : 'Desktop Bookmark Enhancer'}
            </div>
          </div>

          <div className="bsb-ob-float-alt flex items-center justify-center gap-2.5 pt-1">
            {browsers.map((name) => (
              <span
                key={name}
                style={{
                  backgroundColor: 'var(--bsb-surface)',
                  borderColor: 'var(--bsb-border)',
                  color: 'var(--bsb-fg)',
                }}
                className="px-3.5 py-1.5 rounded-full border text-[12.5px] font-medium shadow-xs"
              >
                {name}
              </span>
            ))}
          </div>
        </div>
      </div>
    </BrowserShell>
  );
}

/* ==========================================================================
   Stage 1: TopBar Glide & Live Hotzone Preview (matches TopBarApp.tsx)
   ========================================================================== */

interface TopBarStageProps {
  readonly locale: LocaleMode;
  readonly hotzoneHeightPx: number;
  readonly hotzoneWidthPercent: number;
}

export function TopBarStage({ locale, hotzoneHeightPx, hotzoneWidthPercent }: TopBarStageProps) {
  const dict = getDict(locale);
  const isZh = resolveLocale(locale) === 'zh-CN';
  const [phase, setPhase] = useState<'idle' | 'gliding' | 'revealed'>('idle');
  const [layoutMode, setLayoutMode] = useState<'single' | 'wrap' | 'fullscreen'>('single');
  const [replaySeed, setReplaySeed] = useState(0);

  useEffect(() => {
    if (layoutMode === 'fullscreen') {
      setPhase('idle');
      return;
    }
    setPhase('idle');
    const t1 = window.setTimeout(() => setPhase('gliding'), 450);
    const t2 = window.setTimeout(() => setPhase('revealed'), 1400);
    const t3 = window.setTimeout(() => setReplaySeed((n) => n + 1), 5400);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [replaySeed, layoutMode]);

  const demoItems = isZh
    ? [
        { label: 'GitHub', folder: false },
        { label: 'Figma', folder: false },
        { label: '前端工具', folder: true },
        { label: '设计灵感', folder: true },
        { label: '日常文档', folder: true },
        { label: 'AI 导航', folder: true },
        { label: '技术博客', folder: false },
      ]
    : [
        { label: 'GitHub', folder: false },
        { label: 'Figma', folder: false },
        { label: 'Dev Tools', folder: true },
        { label: 'Design', folder: true },
        { label: 'Docs', folder: true },
        { label: 'AI Picks', folder: true },
        { label: 'Blog', folder: false },
      ];

  const barOpen = layoutMode !== 'fullscreen' && phase === 'revealed';
  const pointerTop = phase === 'idle' ? '64%' : '2%';
  const pointerLeft = phase === 'idle' ? '56%' : '47%';
  const scaledHotzoneHeight = Math.max(4, Math.min(28, hotzoneHeightPx));

  return (
    <BrowserShell
      urlLabel={layoutMode === 'fullscreen' ? 'video.example.com/watch' : 'developer.mozilla.org'}
      badge={`${hotzoneHeightPx}px × ${hotzoneWidthPercent}%`}
    >
      <div className="relative h-full w-full flex flex-col justify-between">
        {layoutMode !== 'fullscreen' ? (
          <div
            style={{
              height: `${scaledHotzoneHeight}px`,
              width: `${hotzoneWidthPercent}%`,
              left: `${(100 - hotzoneWidthPercent) / 2}%`,
              transition: 'all 260ms var(--bsb-ease-quart)',
            }}
            className="bsb-hotzone-band absolute top-0 z-20 pointer-events-none"
          />
        ) : null}

        {/* Sliding TopBar mirroring real TopBarApp.tsx */}
        <div
          style={{
            backgroundColor: 'var(--bsb-surface)',
            borderColor: 'var(--bsb-border-strong)',
            transform: barOpen ? 'translateY(0)' : 'translateY(-115%)',
            opacity: barOpen ? 1 : 0,
            transition:
              'transform 460ms var(--bsb-ease-expo), opacity 300ms var(--bsb-ease-quart)',
          }}
          className="absolute top-0 inset-x-0 z-30 border-b backdrop-blur-md px-3 py-2.5 shadow-lg flex items-start gap-2"
        >
          <span
            style={{ color: 'var(--bsb-muted)' }}
            className="w-7 h-7 rounded-md inline-flex items-center justify-center shrink-0"
          >
            <Search size={14} />
          </span>
          <span style={{ backgroundColor: 'var(--bsb-border)' }} className="w-px h-5 mt-1 shrink-0" />

          <div
            className={`flex-1 flex items-center gap-1.5 min-w-0 ${
              layoutMode === 'wrap' ? 'flex-wrap' : 'overflow-hidden'
            }`}
          >
            {demoItems.map((item, idx) => (
              <span
                key={item.label}
                style={{
                  backgroundColor: idx === 3 ? 'var(--bsb-surface-hover)' : 'transparent',
                  borderColor: idx === 3 ? 'var(--bsb-border-strong)' : 'transparent',
                  color: 'var(--bsb-fg)',
                }}
                className="px-2.5 py-1 rounded-lg border text-[12px] font-medium whitespace-nowrap inline-flex items-center gap-1.5"
              >
                {item.folder ? (
                  <Folder size={12} className="text-[var(--bsb-accent)] shrink-0" />
                ) : (
                  <Bookmark size={11} className="text-[var(--bsb-muted)] shrink-0" />
                )}
                <span>{item.label}</span>
              </span>
            ))}
          </div>

          <div className="shrink-0 flex items-center gap-1.5">
            <span style={{ backgroundColor: 'var(--bsb-border)' }} className="w-px h-5" />
            <span
              style={{ borderColor: 'var(--bsb-border)', color: 'var(--bsb-muted)' }}
              className="px-2 py-1 rounded-lg border text-[11.5px] inline-flex items-center gap-1 whitespace-nowrap"
            >
              <Folder size={11} />
              <span>{dict.rootOther}</span>
            </span>
            <span style={{ backgroundColor: 'var(--bsb-border)' }} className="w-px h-5" />
            <span
              style={{ color: 'var(--bsb-muted)' }}
              className="px-2 py-1 rounded-lg text-[11.5px] inline-flex items-center gap-1 whitespace-nowrap"
            >
              <BookmarkPlus size={12} />
              <span className="hidden sm:inline">{dict.bookmarkCurrentPage}</span>
            </span>
            <span
              style={{ color: 'var(--bsb-muted)' }}
              className="w-7 h-7 rounded-lg inline-flex items-center justify-center"
            >
              <LayoutGrid size={13} />
            </span>
          </div>
        </div>

        {/* Simulated Webpage or Fullscreen Video */}
        {layoutMode === 'fullscreen' ? (
          <div
            style={{ backgroundColor: '#0c0d11', color: '#f4f4f6' }}
            className="flex-1 flex flex-col items-center justify-center gap-3.5 p-8 bsb-ob-pop"
          >
            <div className="w-16 h-16 rounded-full bg-white/10 border border-white/20 flex items-center justify-center">
              <Play size={24} className="ml-0.5 text-white/90" />
            </div>
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 text-[12.5px] text-white/85">
              <VolumeX size={14} />
              <span>{dict.settingsFullscreenSilence}</span>
            </div>
          </div>
        ) : (
          <div className="flex-1 p-8 pt-16 space-y-5">
            <div
              style={{ backgroundColor: 'var(--bsb-surface-subtle)' }}
              className="h-6 w-56 rounded-lg"
            />
            <div className="space-y-2.5">
              <div style={{ backgroundColor: 'var(--bsb-surface-subtle)' }} className="h-3.5 w-full rounded" />
              <div style={{ backgroundColor: 'var(--bsb-surface-subtle)' }} className="h-3.5 w-5/6 rounded" />
              <div style={{ backgroundColor: 'var(--bsb-surface-subtle)' }} className="h-3.5 w-2/3 rounded" />
            </div>
            <div className="grid grid-cols-2 gap-4 pt-3">
              <div
                style={{ backgroundColor: 'var(--bsb-surface-subtle)', borderColor: 'var(--bsb-border)' }}
                className="h-32 rounded-xl border"
              />
              <div
                style={{ backgroundColor: 'var(--bsb-surface-subtle)', borderColor: 'var(--bsb-border)' }}
                className="h-32 rounded-xl border"
              />
            </div>

            <div
              style={{
                top: pointerTop,
                left: pointerLeft,
                transition: 'top 920ms var(--bsb-ease-quart), left 920ms var(--bsb-ease-quart)',
              }}
              className="absolute z-40 pointer-events-none"
            >
              {phase === 'revealed' ? (
                <span
                  style={{ borderColor: 'var(--bsb-accent)' }}
                  className="bsb-ob-pulse-ring absolute -top-2 -left-2 w-7 h-7 rounded-full border-2"
                />
              ) : null}
              <MousePointer2
                size={21}
                style={{ color: 'var(--bsb-accent)', fill: 'var(--bsb-surface-solid)' }}
                className="drop-shadow-md"
              />
            </div>
          </div>
        )}

        {/* Mode Switcher */}
        <div
          style={{ backgroundColor: 'var(--bsb-surface-subtle)', borderColor: 'var(--bsb-border)' }}
          className="px-4 py-3 border-t flex flex-wrap items-center justify-between gap-2 text-[12px]"
        >
          <div className="flex items-center gap-2">
            {(
              [
                ['single', dict.popupRowSingle],
                ['wrap', dict.popupRowWrap],
                ['fullscreen', isZh ? '全屏静默' : 'Fullscreen'],
              ] as const
            ).map(([mode, label]) => {
              const active = layoutMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setLayoutMode(mode)}
                  style={{
                    backgroundColor: active ? 'var(--bsb-accent-soft)' : 'var(--bsb-surface-solid)',
                    borderColor: active ? 'var(--bsb-accent)' : 'var(--bsb-border)',
                    color: active ? 'var(--bsb-accent)' : 'var(--bsb-muted)',
                  }}
                  className="px-3 py-1.5 rounded-lg border font-medium cursor-pointer transition-all duration-200"
                >
                  {label}
                </button>
              );
            })}
          </div>

          {layoutMode !== 'fullscreen' ? (
            <button
              type="button"
              onClick={() => setReplaySeed((n) => n + 1)}
              className="inline-flex items-center gap-1 text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] cursor-pointer transition-colors"
            >
              <RotateCcw size={13} />
              <span>{dict.welcomeStep2Replay}</span>
            </button>
          ) : null}
        </div>
      </div>
    </BrowserShell>
  );
}

/* ==========================================================================
   Stage 2: Multi-Column FolderPanel + Exact-Anchored SubfolderFlyout + Pixel-Exact Cursor
   100% aligned with real src/components/FolderPanel.tsx (lines 125-138, 298-418)
   ========================================================================== */

interface DemoBookmarkNode {
  readonly id: string;
  readonly titleZh: string;
  readonly titleEn: string;
  readonly date: string;
  readonly baseVisits: number;
}

const MULTI_COL_BOOKMARKS: readonly DemoBookmarkNode[] = [
  { id: 'b1', titleZh: 'Awwwards 精选', titleEn: 'Awwwards', date: '26-08-12', baseVisits: 4 },
  { id: 'b2', titleZh: 'Figma 社区', titleEn: 'Figma Files', date: '26-07-04', baseVisits: 3 },
  { id: 'b3', titleZh: 'Lucide 图标库', titleEn: 'Lucide Icons', date: '26-06-19', baseVisits: 2 },
  { id: 'b4', titleZh: 'Linear 规范', titleEn: 'Linear UI', date: '26-05-22', baseVisits: 2 },
  { id: 'b5', titleZh: 'MDN 文档', titleEn: 'MDN Docs', date: '26-04-10', baseVisits: 1 },
  { id: 'b6', titleZh: 'Tailwind 配色', titleEn: 'Tailwind Colors', date: '26-03-18', baseVisits: 1 },
  { id: 'b7', titleZh: 'Radix 组件', titleEn: 'Radix UI', date: '26-02-09', baseVisits: 1 },
  { id: 'b8', titleZh: 'Raycast 插件', titleEn: 'Raycast Store', date: '26-01-24', baseVisits: 1 },
  { id: 'b9', titleZh: 'Vite 文档', titleEn: 'Vite Docs', date: '25-12-15', baseVisits: 1 },
];

type ColumnsAnimPhase =
  | 'native-idle'
  | 'move-subfolder'
  | 'open-flyout'
  | 'close-flyout'
  | 'move-bookmark'
  | 'click-bookmark'
  | 'move-sort'
  | 'recency-sorted';

export function ColumnsSortStage({ locale }: { readonly locale: LocaleMode }) {
  const dict = getDict(locale);
  const isZh = resolveLocale(locale) === 'zh-CN';
  const [animPhase, setAnimPhase] = useState<ColumnsAnimPhase>('native-idle');
  const [replaySeed, setReplaySeed] = useState(0);

  const stageBodyRef = useRef<HTMLDivElement | null>(null);
  const subfolderBtnRef = useRef<HTMLDivElement | null>(null);
  const targetBookmarkRef = useRef<HTMLDivElement | null>(null);
  const sortBadgeRef = useRef<HTMLSpanElement | null>(null);

  const [cursorCoords, setCursorCoords] = useState<{ x: number; y: number } | null>(null);
  const [flyoutCoords, setFlyoutCoords] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    setAnimPhase('native-idle');
    const schedule: readonly [number, ColumnsAnimPhase][] = [
      [700, 'move-subfolder'],
      [1450, 'open-flyout'],
      [3350, 'close-flyout'],
      [4100, 'move-bookmark'],
      [4850, 'click-bookmark'],
      [5650, 'move-sort'],
      [6400, 'recency-sorted'],
    ];
    const timers = schedule.map(([delay, next]) => window.setTimeout(() => setAnimPhase(next), delay));
    const loopTimer = window.setTimeout(() => setReplaySeed((n) => n + 1), 9400);
    return () => {
      for (const t of timers) {
        window.clearTimeout(t);
      }
      window.clearTimeout(loopTimer);
    };
  }, [replaySeed]);

  const flyoutOpen = animPhase === 'open-flyout';
  const sortMode: SortMode = animPhase === 'recency-sorted' ? 'recency' : 'native';
  const boostedId =
    animPhase === 'click-bookmark' || animPhase === 'move-sort' || animPhase === 'recency-sorted'
      ? 'b6'
      : null;

  const isClicking =
    animPhase === 'open-flyout' ||
    animPhase === 'close-flyout' ||
    animPhase === 'click-bookmark' ||
    animPhase === 'recency-sorted';

  // 2 columns x 5 rows = 10 items (slot 0 = subfolder, slots 1..9 = bookmarks)
  const orderedBookmarkIds = useMemo(() => {
    if (sortMode === 'recency') {
      return ['b6', 'b1', 'b2', 'b3', 'b4', 'b5', 'b7', 'b8', 'b9'];
    }
    return MULTI_COL_BOOKMARKS.map((b) => b.id);
  }, [sortMode]);

  // Measure real DOM geometry so pointer & SubfolderFlyout NEVER drift at any screen size
  const syncOverlayGeometry = useCallback(() => {
    const stageEl = stageBodyRef.current;
    if (!stageEl) {
      return;
    }
    const stageRect = stageEl.getBoundingClientRect();

    // Anchor SubfolderFlyout strictly like real FolderPanel.tsx (left = anchorRect.right + 4, top = anchorRect.top - 4)
    const subEl = subfolderBtnRef.current;
    if (subEl) {
      const subRect = subEl.getBoundingClientRect();
      setFlyoutCoords({
        left: Math.round(subRect.right - stageRect.left + 6),
        top: Math.max(4, Math.round(subRect.top - stageRect.top - 4)),
      });
    }

    if (animPhase === 'native-idle') {
      setCursorCoords({
        x: Math.round(stageRect.width * 0.72),
        y: Math.round(stageRect.height * 0.78),
      });
      return;
    }

    if (animPhase === 'move-subfolder' || animPhase === 'open-flyout' || animPhase === 'close-flyout') {
      if (subEl) {
        const r = subEl.getBoundingClientRect();
        setCursorCoords({
          x: Math.round(r.left - stageRect.left + r.width * 0.56),
          y: Math.round(r.top - stageRect.top + r.height * 0.55),
        });
      }
      return;
    }

    if (animPhase === 'move-bookmark' || animPhase === 'click-bookmark') {
      const bmEl = targetBookmarkRef.current;
      if (bmEl) {
        const r = bmEl.getBoundingClientRect();
        setCursorCoords({
          x: Math.round(r.left - stageRect.left + r.width * 0.52),
          y: Math.round(r.top - stageRect.top + r.height * 0.54),
        });
      }
      return;
    }

    if (animPhase === 'move-sort' || animPhase === 'recency-sorted') {
      const sortEl = sortBadgeRef.current;
      if (sortEl) {
        const r = sortEl.getBoundingClientRect();
        setCursorCoords({
          x: Math.round(r.left - stageRect.left + r.width * 0.5),
          y: Math.round(r.top - stageRect.top + r.height * 0.6),
        });
      }
    }
  }, [animPhase]);

  useLayoutEffect(() => {
    syncOverlayGeometry();
    window.addEventListener('resize', syncOverlayGeometry);
    return () => window.removeEventListener('resize', syncOverlayGeometry);
  }, [syncOverlayGeometry]);

  const subItems = isZh
    ? [
        { title: '曲线缓动指南', date: '26-08-03', visits: 5 },
        { title: '微交互案例集', date: '26-06-15', visits: 3 },
        { title: 'CSS 动画参考', date: '26-05-01', visits: 2 },
      ]
    : [
        { title: 'Easing Guide', date: '26-08-03', visits: 5 },
        { title: 'Motion Patterns', date: '26-06-15', visits: 3 },
        { title: 'CSS Transitions', date: '26-05-01', visits: 2 },
      ];

  const ROWS_PER_COL = 5;
  const ROW_STEP = 52;

  return (
    <BrowserShell urlLabel="developer.mozilla.org" badge={getSortLabel(sortMode, locale)}>
      <div className="relative h-full flex flex-col justify-between">
        {/* TopBar strip matching TopBarApp.tsx */}
        <div
          style={{ backgroundColor: 'var(--bsb-surface)', borderColor: 'var(--bsb-border)' }}
          className="px-3.5 py-2 border-b flex items-center justify-between gap-2 shrink-0"
        >
          <div className="flex items-center gap-1.5 text-[12px]">
            <span
              style={{ color: 'var(--bsb-muted)' }}
              className="px-2 py-1 rounded-md inline-flex items-center gap-1.5"
            >
              <Bookmark size={11} />
              <span>GitHub</span>
            </span>
            <span
              style={{
                backgroundColor: 'var(--bsb-surface-hover)',
                borderColor: 'var(--bsb-border-strong)',
                color: 'var(--bsb-fg)',
              }}
              className="px-2.5 py-1 rounded-lg border font-medium inline-flex items-center gap-1.5"
            >
              <Folder size={12} className="text-[var(--bsb-accent)]" />
              <span>{isZh ? '设计灵感' : 'Design'}</span>
            </span>
            <span
              style={{ color: 'var(--bsb-muted)' }}
              className="px-2 py-1 rounded-md inline-flex items-center gap-1.5"
            >
              <Folder size={12} className="text-[var(--bsb-accent)] opacity-75" />
              <span>{isZh ? '前端工具' : 'Dev Tools'}</span>
            </span>
          </div>

          <button
            type="button"
            onClick={() => setReplaySeed((n) => n + 1)}
            className="inline-flex items-center gap-1 text-[11.5px] text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] cursor-pointer"
          >
            <RotateCcw size={12} />
            <span>{dict.welcomeStep3ResetDemo}</span>
          </button>
        </div>

        {/* Stage Body: Real Flush-Mounted Multi-Column FolderPanel + Floating SubfolderFlyout */}
        <div ref={stageBodyRef} className="relative flex-1 px-4 pb-4 overflow-hidden">
          {/* Primary 2-Column FolderPanel — flush below TopBar (rounded-b-xl border-t-0, exact FolderPanel.tsx!) */}
          <div
            style={{
              backgroundColor: 'var(--bsb-surface)',
              borderColor: 'var(--bsb-border-strong)',
              boxShadow: 'var(--bsb-shadow)',
            }}
            className="w-full max-w-[520px] rounded-b-xl border border-t-0 overflow-hidden"
          >
            {/* Panel Header matching FolderPanel.tsx */}
            <div
              style={{
                backgroundColor: 'var(--bsb-surface-subtle)',
                borderColor: 'var(--bsb-border)',
              }}
              className="px-3.5 py-2 border-b flex items-center justify-between gap-2 text-[11.5px]"
            >
              <span className="flex items-center gap-1.5 font-semibold text-[var(--bsb-fg)] truncate">
                <Folder size={13} className="text-[var(--bsb-accent)] shrink-0" />
                <span className="truncate">{isZh ? '设计灵感' : 'Design'}</span>
              </span>
              <span className="flex items-center gap-2 shrink-0 text-[var(--bsb-muted)] tabular-nums">
                <span>{dict.itemsCount(10)}</span>
                <span className="opacity-40">|</span>
                <span
                  ref={sortBadgeRef}
                  style={{
                    color: sortMode === 'recency' ? 'var(--bsb-accent)' : 'var(--bsb-muted)',
                  }}
                  className="font-medium transition-colors duration-300"
                >
                  {getSortLabel(sortMode, locale)}
                </span>
              </span>
            </div>

            {/* 2-Column Multi-Column Grid (5 rows x 2 columns = 10 items) */}
            <div className="p-2.5">
              <div className="relative w-full" style={{ height: `${ROWS_PER_COL * ROW_STEP - 6}px` }}>
                {/* Slot 0 (Col 0, Row 0): Nested Subfolder */}
                <div
                  ref={subfolderBtnRef}
                  style={{
                    width: 'calc(50% - 4px)',
                    left: '0px',
                    transform: 'translate3d(0, 0, 0)',
                    backgroundColor: flyoutOpen ? 'var(--bsb-surface-hover)' : 'var(--bsb-surface-subtle)',
                    borderColor: flyoutOpen ? 'var(--bsb-border-strong)' : 'var(--bsb-border)',
                    transition: 'background-color 220ms ease, border-color 220ms ease',
                  }}
                  className="absolute top-0 h-[46px] px-2.5 rounded-lg border flex items-center justify-between gap-2"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Folder size={14} className="text-[var(--bsb-accent)] shrink-0" />
                    <span className="text-[12.5px] font-medium text-[var(--bsb-fg)] truncate">
                      {isZh ? '动效参考' : 'Motion Refs'}
                    </span>
                  </span>
                  <span className="flex items-center gap-1 text-[11px] text-[var(--bsb-muted)] shrink-0 tabular-nums">
                    <span>3</span>
                    <ChevronRight
                      size={13}
                      style={{
                        transform: flyoutOpen ? 'translateX(2px)' : 'translateX(0)',
                        color: flyoutOpen ? 'var(--bsb-fg)' : 'var(--bsb-muted)',
                        transition: 'transform 240ms var(--bsb-ease-spring)',
                      }}
                    />
                  </span>
                </div>

                {/* Slots 1..9: 9 Bookmarks flowing across both columns */}
                {MULTI_COL_BOOKMARKS.map((item) => {
                  const slot = orderedBookmarkIds.indexOf(item.id) + 1;
                  const col = Math.floor(slot / ROWS_PER_COL);
                  const row = slot % ROWS_PER_COL;
                  const isBoosted = boostedId === item.id;
                  const displayVisits = isBoosted ? item.baseVisits + 1 : item.baseVisits;

                  return (
                    <div
                      key={item.id}
                      ref={item.id === 'b6' ? targetBookmarkRef : undefined}
                      style={{
                        width: 'calc(50% - 4px)',
                        left: col === 0 ? '0px' : 'calc(50% + 4px)',
                        transform: `translate3d(0, ${row * ROW_STEP}px, 0)`,
                        backgroundColor: isBoosted ? 'var(--bsb-accent-soft)' : 'transparent',
                        borderColor: isBoosted ? 'var(--bsb-accent)' : 'var(--bsb-border)',
                        transition:
                          'left 600ms var(--bsb-ease-quart), transform 600ms var(--bsb-ease-quart), background-color 260ms ease, border-color 260ms ease',
                      }}
                      className="absolute top-0 h-[46px] px-2.5 rounded-lg border flex items-center gap-2"
                    >
                      <span
                        style={{ backgroundColor: 'var(--bsb-surface-subtle)', color: 'var(--bsb-muted)' }}
                        className="w-5 h-5 rounded-md inline-flex items-center justify-center shrink-0"
                      >
                        <Bookmark size={11} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12.5px] font-medium text-[var(--bsb-fg)] leading-tight">
                          {isZh ? item.titleZh : item.titleEn}
                        </span>
                        <span className="mt-0.5 flex items-center gap-2 text-[10.5px] text-[var(--bsb-muted)] tabular-nums leading-tight">
                          <span>{item.date}</span>
                          <span className="text-[var(--bsb-accent)] font-medium">
                            {dict.visitsCount(displayVisits)}
                          </span>
                        </span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Floating Cascading SubfolderFlyout anchored directly to subfolder right edge (exact FolderPanel.tsx!) */}
          {flyoutOpen && flyoutCoords ? (
            <div
              style={{
                left: `${flyoutCoords.left}px`,
                top: `${flyoutCoords.top}px`,
                backgroundColor: 'var(--bsb-surface)',
                borderColor: 'var(--bsb-border-strong)',
                boxShadow: 'var(--bsb-shadow)',
              }}
              className="bsb-ob-flyout absolute z-30 w-[235px] rounded-xl border backdrop-blur-md overflow-hidden"
            >
              <div
                style={{
                  backgroundColor: 'var(--bsb-surface-subtle)',
                  borderColor: 'var(--bsb-border)',
                }}
                className="px-3 py-2 border-b flex items-center justify-between gap-2 text-[11px]"
              >
                <span className="flex items-center gap-1.5 font-semibold text-[var(--bsb-fg)] truncate">
                  <Folder size={12} className="text-[var(--bsb-accent)] shrink-0" />
                  <span className="truncate">{isZh ? '动效参考' : 'Motion Refs'}</span>
                </span>
                <span className="text-[var(--bsb-muted)] shrink-0 tabular-nums">
                  {dict.itemsCount(3)} | {getSortLabel(sortMode, locale)}
                </span>
              </div>
              <div className="p-2 space-y-1.5">
                {subItems.map((sub) => (
                  <div
                    key={sub.title}
                    style={{ borderColor: 'var(--bsb-border)' }}
                    className="px-2.5 py-2 rounded-lg border flex items-center gap-2"
                  >
                    <Bookmark size={11} className="text-[var(--bsb-muted)] shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12px] font-medium text-[var(--bsb-fg)] leading-tight">
                        {sub.title}
                      </span>
                      <span className="mt-0.5 flex items-center gap-2 text-[10px] text-[var(--bsb-muted)] tabular-nums">
                        <span>{sub.date}</span>
                        <span className="text-[var(--bsb-accent)] font-medium">
                          {dict.visitsCount(sub.visits)}
                        </span>
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* Pixel-Exact Automated Bezier Pointer */}
          {cursorCoords ? (
            <div
              style={{
                transform: `translate3d(${cursorCoords.x - 2}px, ${cursorCoords.y - 2}px, 0)`,
                transition: 'transform 680ms var(--bsb-ease-quart)',
              }}
              className="absolute top-0 left-0 z-40 pointer-events-none"
            >
              {isClicking ? (
                <span
                  style={{ borderColor: 'var(--bsb-accent)' }}
                  className="bsb-ob-pulse-ring absolute -top-2.5 -left-2.5 w-8 h-8 rounded-full border-2"
                />
              ) : null}
              <MousePointer2
                size={21}
                style={{ color: 'var(--bsb-accent)', fill: 'var(--bsb-surface-solid)' }}
                className="drop-shadow-md"
              />
            </div>
          ) : null}
        </div>

        {/* Status Footer Bar */}
        <div
          style={{ backgroundColor: 'var(--bsb-surface-subtle)', borderColor: 'var(--bsb-border)' }}
          className="px-4 py-2.5 border-t flex items-center justify-between gap-2 text-[12px] text-[var(--bsb-muted)] shrink-0"
        >
          <span>
            {sortMode === 'recency'
              ? isZh
                ? '按「最近访问」自动置前，不改写原生顺序'
                : 'Sorted by Recency while keeping native order intact'
              : flyoutOpen
                ? isZh
                  ? '点击子文件夹在右侧展开，父级多列面板不收起'
                  : 'Subfolder opens beside the clicked row while parent stays open'
                : isZh
                  ? '文件夹内容按多列平铺展示'
                  : 'Folder bookmarks spread across multiple columns'}
          </span>
          <span className="font-mono text-[11.5px] text-[var(--bsb-accent)] shrink-0">
            {getSortLabel(sortMode, locale)}
          </span>
        </div>
      </div>
    </BrowserShell>
  );
}

/* ==========================================================================
   Stage 3: Quick Access — Alt+B / bm Omnibox / Exact Real Popup Replica
   ========================================================================== */

interface InstantAccessStageProps {
  readonly locale: LocaleMode;
  readonly activeMode: 0 | 1 | 2;
  readonly onSelectMode: (mode: 0 | 1 | 2) => void;
}

export function InstantAccessStage({ locale, activeMode, onSelectMode }: InstantAccessStageProps) {
  const dict = getDict(locale);
  const isZh = resolveLocale(locale) === 'zh-CN';
  const [keyPressed, setKeyPressed] = useState(false);
  const [typedLen, setTypedLen] = useState(0);
  const [popupSaved, setPopupSaved] = useState(false);
  const [popupBlocked, setPopupBlocked] = useState(false);

  const queryWord = isZh ? 'sjgj' : 'des';

  useEffect(() => {
    if (activeMode === 0) {
      setKeyPressed(false);
      const t1 = window.setTimeout(() => setKeyPressed(true), 500);
      const t2 = window.setTimeout(() => setKeyPressed(false), 1150);
      return () => {
        window.clearTimeout(t1);
        window.clearTimeout(t2);
      };
    }
    if (activeMode === 1) {
      setTypedLen(0);
      const timers: number[] = [];
      for (let i = 1; i <= queryWord.length; i += 1) {
        timers.push(window.setTimeout(() => setTypedLen(i), 380 + i * 260));
      }
      return () => {
        for (const id of timers) {
          window.clearTimeout(id);
        }
      };
    }
    setPopupSaved(false);
    setPopupBlocked(false);
    const t1 = window.setTimeout(() => setPopupSaved(true), 950);
    const t2 = window.setTimeout(() => setPopupBlocked(true), 2300);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [activeMode, queryWord]);

  const omniboxMatches = isZh
    ? [
        { title: '设计工具导航站', folder: '设计灵感', url: 'https://design-tools.io' },
        { title: '视觉规范与组件库', folder: '前端工具', url: 'https://ui-systems.dev' },
        { title: '色彩搭配工具', folder: '设计灵感', url: 'https://coolors.co' },
      ]
    : [
        { title: 'Design Systems Handbook', folder: 'Design', url: 'https://designsystems.com' },
        { title: 'Figma Community', folder: 'Design', url: 'https://figma.com/community' },
        { title: 'Desktop UI Patterns', folder: 'Inspiration', url: 'https://mobbin.com' },
      ];

  const modeTabs = [
    { id: 0 as const, icon: Keyboard, label: 'Alt + B' },
    { id: 1 as const, icon: Search, label: dict.welcomeStep4Mode2Title },
    { id: 2 as const, icon: SlidersHorizontal, label: dict.welcomeStep4Mode3Title },
  ];

  return (
    <BrowserShell
      urlLabel={
        activeMode === 0
          ? 'chrome://newtab'
          : activeMode === 1
            ? `bm ${queryWord.slice(0, typedLen)}`
            : 'figma.com/file/project'
      }
    >
      <div className="h-full flex flex-col justify-between">
        <div className="flex-1 p-6 flex flex-col items-center justify-center">
          {/* Mode 0: Alt + B */}
          {activeMode === 0 ? (
            <div key="m0" className="bsb-ob-pop w-full max-w-[490px] space-y-6 text-center">
              <div className="flex items-center justify-center gap-3.5">
                {['Alt', '+', 'B'].map((token) => {
                  if (token === '+') {
                    return (
                      <span key={token} className="text-[17px] font-semibold text-[var(--bsb-muted)]">
                        +
                      </span>
                    );
                  }
                  return (
                    <kbd
                      key={token}
                      style={{
                        backgroundColor: keyPressed ? 'var(--bsb-accent)' : 'var(--bsb-surface-subtle)',
                        borderColor: keyPressed ? 'var(--bsb-accent)' : 'var(--bsb-border-strong)',
                        color: keyPressed ? 'var(--bsb-accent-fg)' : 'var(--bsb-fg)',
                        transform: keyPressed ? 'translateY(3px) scale(0.95)' : 'translateY(0) scale(1)',
                        boxShadow: keyPressed ? 'none' : '0 4px 0 var(--bsb-border-strong)',
                        transition: 'all 260ms var(--bsb-ease-spring)',
                      }}
                      className="min-w-[62px] h-14 px-5 rounded-xl border font-mono text-[17px] font-semibold inline-flex items-center justify-center"
                    >
                      {token}
                    </kbd>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-3.5 text-left">
                <div
                  style={{ backgroundColor: 'var(--bsb-surface-subtle)', borderColor: 'var(--bsb-border)' }}
                  className="rounded-xl border p-4 space-y-1.5"
                >
                  <div className="text-[12.5px] font-semibold text-[var(--bsb-accent)]">
                    {isZh ? '普通网页' : 'Normal webpages'}
                  </div>
                  <div className="text-[13px] text-[var(--bsb-fg)]">
                    {isZh ? '呼出或收起贴顶书签栏' : 'Toggle the top bookmark bar'}
                  </div>
                </div>
                <div
                  style={{ backgroundColor: 'var(--bsb-accent-soft)', borderColor: 'var(--bsb-accent)' }}
                  className="rounded-xl border p-4 space-y-1.5"
                >
                  <div className="text-[12.5px] font-semibold text-[var(--bsb-accent)]">
                    {isZh ? '新标签页 / 受限页' : 'New Tab / Restricted pages'}
                  </div>
                  <div className="text-[13px] text-[var(--bsb-fg)]">{dict.popupOpenWorkbenchCta}</div>
                </div>
              </div>
            </div>
          ) : null}

          {/* Mode 1: Address bar bm search */}
          {activeMode === 1 ? (
            <div key="m1" className="bsb-ob-pop w-full max-w-[500px] space-y-3">
              <div
                style={{ backgroundColor: 'var(--bsb-surface-subtle)', borderColor: 'var(--bsb-accent)' }}
                className="h-11 px-3.5 rounded-xl border-2 flex items-center gap-2.5 shadow-sm"
              >
                <span
                  style={{ backgroundColor: 'var(--bsb-accent)', color: 'var(--bsb-accent-fg)' }}
                  className="px-2.5 py-0.5 rounded-md font-mono text-[12px] font-semibold"
                >
                  bm
                </span>
                <span className="font-mono text-[14px] text-[var(--bsb-fg)] flex items-center">
                  <span>{queryWord.slice(0, typedLen)}</span>
                  <span
                    style={{ backgroundColor: 'var(--bsb-accent)' }}
                    className="bsb-ob-caret inline-block w-[2px] h-4 ml-0.5 rounded-full"
                  />
                </span>
              </div>

              <div
                style={{ backgroundColor: 'var(--bsb-surface-solid)', borderColor: 'var(--bsb-border-strong)' }}
                className="rounded-xl border overflow-hidden divide-y divide-[var(--bsb-border)] shadow-md"
              >
                {omniboxMatches.map((item, idx) => {
                  const visible = typedLen >= idx + 1;
                  return (
                    <div
                      key={item.url}
                      style={{
                        opacity: visible ? 1 : 0.2,
                        transform: visible ? 'translateY(0)' : 'translateY(6px)',
                        transition: 'all 340ms var(--bsb-ease-expo)',
                        backgroundColor: idx === 0 && visible ? 'var(--bsb-accent-soft)' : 'transparent',
                      }}
                      className="px-4 py-3 flex items-center justify-between gap-2 text-[12.5px]"
                    >
                      <span className="min-w-0 truncate">
                        <span className="font-medium text-[var(--bsb-fg)]">{item.title}</span>
                        <span className="text-[var(--bsb-muted)]"> — {item.folder}</span>
                      </span>
                      <span className="font-mono text-[11px] text-[var(--bsb-accent)] truncate max-w-[155px] shrink-0">
                        {item.url}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Mode 2: Exact 1:1 Replica of entrypoints/popup/App.tsx */}
          {activeMode === 2 ? (
            <div
              key="m2"
              style={{ backgroundColor: 'var(--bsb-bg)', borderColor: 'var(--bsb-border-strong)' }}
              className="bsb-ob-pop w-full max-w-[360px] rounded-2xl border p-3.5 shadow-xl space-y-3 text-[12px]"
            >
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--bsb-border)]">
                <div className="flex items-center gap-2 font-semibold text-[13px] min-w-0">
                  <SlidersHorizontal size={14} className="text-[var(--bsb-accent)] shrink-0" />
                  <span className="truncate">{dict.appName}</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span
                    style={{
                      backgroundColor: 'var(--bsb-surface-subtle)',
                      borderColor: 'var(--bsb-border)',
                      color: 'var(--bsb-muted)',
                    }}
                    className="w-6 h-6 rounded-md border inline-flex items-center justify-center"
                  >
                    <BookOpen size={12} />
                  </span>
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

              <div className="grid grid-cols-2 gap-1.5">
                <div
                  style={{
                    backgroundColor: popupSaved ? 'var(--bsb-success-soft)' : 'var(--bsb-surface-solid)',
                    borderColor: popupSaved ? 'var(--bsb-success)' : 'var(--bsb-border-strong)',
                    color: popupSaved ? 'var(--bsb-success)' : 'var(--bsb-fg)',
                    transition: 'all 260ms var(--bsb-ease-spring)',
                  }}
                  className="py-2 px-2.5 rounded-xl border font-medium inline-flex items-center justify-center gap-1.5"
                >
                  {popupSaved ? <BookmarkCheck size={13} /> : <BookmarkPlus size={13} />}
                  <span className="truncate">{popupSaved ? dict.bookmarked : dict.bookmarkCurrentPage}</span>
                </div>
                <div
                  style={{
                    backgroundColor: popupBlocked ? 'var(--bsb-danger-soft)' : 'var(--bsb-surface-solid)',
                    borderColor: popupBlocked ? 'var(--bsb-danger)' : 'var(--bsb-border-strong)',
                    color: popupBlocked ? 'var(--bsb-danger)' : 'var(--bsb-muted)',
                    transition: 'all 260ms var(--bsb-ease-spring)',
                  }}
                  className="py-2 px-2.5 rounded-xl border font-medium inline-flex items-center justify-center gap-1.5"
                >
                  <ShieldOff size={13} className="shrink-0" />
                  <span className="truncate">
                    {popupBlocked ? dict.popupUnblockSite : dict.popupBlockSite}
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-[var(--bsb-muted)]">{dict.popupRowStyle}</div>
                <div className="grid grid-cols-2 gap-1.5">
                  <div
                    style={{
                      borderColor: 'var(--bsb-accent)',
                      backgroundColor: 'var(--bsb-accent-soft)',
                      color: 'var(--bsb-accent)',
                    }}
                    className="py-1.5 rounded-lg border text-center font-medium"
                  >
                    {dict.popupRowSingle}
                  </div>
                  <div
                    style={{
                      borderColor: 'var(--bsb-border)',
                      backgroundColor: 'var(--bsb-surface-subtle)',
                      color: 'var(--bsb-muted)',
                    }}
                    className="py-1.5 rounded-lg border text-center font-medium"
                  >
                    {dict.popupRowWrap}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-[var(--bsb-muted)]">{dict.popupSortMode}</div>
                <div className="grid grid-cols-2 gap-1.5">
                  <div
                    style={{
                      borderColor: 'var(--bsb-accent)',
                      backgroundColor: 'var(--bsb-accent-soft)',
                      color: 'var(--bsb-accent)',
                    }}
                    className="py-1.5 rounded-lg border text-center font-medium"
                  >
                    {dict.sortRecency}
                  </div>
                  <div
                    style={{
                      borderColor: 'var(--bsb-border)',
                      backgroundColor: 'var(--bsb-surface-subtle)',
                      color: 'var(--bsb-muted)',
                    }}
                    className="py-1.5 rounded-lg border text-center font-medium"
                  >
                    {dict.sortVisits}
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-[var(--bsb-border)]">
                <div
                  style={{
                    backgroundColor: 'var(--bsb-surface-solid)',
                    borderColor: 'var(--bsb-border-strong)',
                    color: 'var(--bsb-fg)',
                  }}
                  className="w-full py-2 rounded-xl border font-medium inline-flex items-center justify-center gap-1.5"
                >
                  <LayoutGrid size={13} />
                  <span>{dict.popupOpenWorkbenchCta}</span>
                </div>
              </div>
            </div>
          ) : null}
        </div>

        {/* Bottom Mode Switcher */}
        <div
          style={{ backgroundColor: 'var(--bsb-surface-subtle)', borderColor: 'var(--bsb-border)' }}
          className="px-4 py-3 border-t flex items-center justify-center gap-2 text-[12px]"
        >
          {modeTabs.map(({ id, icon: Icon, label }) => {
            const active = activeMode === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectMode(id)}
                style={{
                  backgroundColor: active ? 'var(--bsb-accent-soft)' : 'var(--bsb-surface-solid)',
                  borderColor: active ? 'var(--bsb-accent)' : 'var(--bsb-border)',
                  color: active ? 'var(--bsb-accent)' : 'var(--bsb-muted)',
                }}
                className="px-3.5 py-1.5 rounded-lg border font-medium inline-flex items-center gap-1.5 cursor-pointer transition-all duration-200"
              >
                <Icon size={13} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </BrowserShell>
  );
}

/* ==========================================================================
   Stage 4: Workbench — Exact UI & Copy Parity + Real AI Brand Logos
   ========================================================================== */

interface WorkbenchStageProps {
  readonly locale: LocaleMode;
  readonly activeTab: 0 | 1 | 2;
  readonly onSelectTab: (tab: 0 | 1 | 2) => void;
}

export function WorkbenchStage({ locale, activeTab, onSelectTab }: WorkbenchStageProps) {
  const dict = getDict(locale);
  const isZh = resolveLocale(locale) === 'zh-CN';
  const [merged, setMerged] = useState(false);
  const [importDone, setImportDone] = useState(false);

  useEffect(() => {
    if (activeTab === 0) {
      setMerged(false);
      const t = window.setTimeout(() => setMerged(true), 1200);
      return () => window.clearTimeout(t);
    }
    if (activeTab === 2) {
      setImportDone(false);
      const t = window.setTimeout(() => setImportDone(true), 1300);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [activeTab]);

  const featuredBrands = MODEL_PROVIDERS.filter((p) => p.group === 'featured');
  const healthRows = [
    {
      title: isZh ? 'React 官方文档' : 'React Docs',
      status: 'alive' as const,
      badge: dict.healthAlive,
      action: null,
    },
    {
      title: isZh ? '旧版组件库文档' : 'Legacy UI Docs',
      status: 'redirected' as const,
      badge: dict.healthRedirected,
      action: dict.healthActionReplace,
    },
    {
      title: isZh ? '已下线的历史文章' : 'Archived Dead Link',
      status: 'dead' as const,
      badge: dict.healthDead,
      action: dict.healthActionDelete,
    },
  ];

  const tabs = [
    { id: 0 as const, icon: Sparkles, label: dict.navAi },
    { id: 1 as const, icon: Activity, label: dict.navHealth },
    { id: 2 as const, icon: ArrowLeftRight, label: dict.navTransfer },
  ];

  return (
    <BrowserShell urlLabel={`${dict.appName} — ${dict.openWorkbench}`}>
      <div className="h-full flex flex-col justify-between">
        <div className="flex-1 p-6 flex flex-col items-center justify-center overflow-hidden">
          {/* Tab 0: AI Studio */}
          {activeTab === 0 ? (
            <div key="w0" className="bsb-ob-pop w-full max-w-[520px] space-y-4">
              <div className="flex items-center gap-2 text-[12px]">
                <span
                  style={{ borderColor: 'var(--bsb-border)', color: 'var(--bsb-muted)' }}
                  className="px-3 py-1.5 rounded-lg border"
                >
                  {dict.aiExactTab}
                </span>
                <span
                  style={{
                    backgroundColor: 'var(--bsb-accent-soft)',
                    borderColor: 'var(--bsb-accent)',
                    color: 'var(--bsb-accent)',
                  }}
                  className="px-3 py-1.5 rounded-lg border font-medium"
                >
                  {dict.aiSemanticTab}
                </span>
                <span
                  style={{ borderColor: 'var(--bsb-border)', color: 'var(--bsb-muted)' }}
                  className="px-3 py-1.5 rounded-lg border"
                >
                  {dict.aiRecommendTab}
                </span>
              </div>

              <div
                style={{ backgroundColor: 'var(--bsb-surface-subtle)', borderColor: 'var(--bsb-border)' }}
                className="rounded-xl border p-4 space-y-2.5"
              >
                <div className="flex items-center justify-between text-[12.5px]">
                  <span className="font-medium text-[var(--bsb-accent)]">
                    {isZh ? '同一主题的重复文档链接' : 'Redundant documentation pages'}
                  </span>
                  <span
                    style={{
                      backgroundColor: merged ? 'var(--bsb-success-soft)' : 'var(--bsb-danger-soft)',
                      color: merged ? 'var(--bsb-success)' : 'var(--bsb-danger)',
                    }}
                    className="px-2.5 py-0.5 rounded-md text-[11px] font-medium transition-colors duration-300"
                  >
                    {merged ? dict.confirm : `${dict.aiDeleteSelected} (1)`}
                  </span>
                </div>

                <div className="space-y-2">
                  <div
                    style={{ backgroundColor: 'var(--bsb-surface-solid)', borderColor: 'var(--bsb-border)' }}
                    className="px-3.5 py-2.5 rounded-lg border flex items-center justify-between text-[12.5px]"
                  >
                    <span className="font-medium truncate">
                      {isZh ? 'MDN CSS 布局指南' : 'MDN CSS Layout Guide'}
                    </span>
                    <CheckCircle2 size={14} className="text-[var(--bsb-success)] shrink-0" />
                  </div>
                  <div
                    style={{
                      backgroundColor: merged ? 'var(--bsb-surface-solid)' : 'var(--bsb-danger-soft)',
                      borderColor: merged ? 'var(--bsb-border)' : 'var(--bsb-danger)',
                      opacity: merged ? 0.35 : 1,
                      transform: merged ? 'scale(0.97)' : 'scale(1)',
                      transition: 'all 420ms var(--bsb-ease-expo)',
                    }}
                    className="px-3.5 py-2.5 rounded-lg border flex items-center justify-between text-[12.5px]"
                  >
                    <span className={`truncate ${merged ? 'line-through text-[var(--bsb-muted)]' : ''}`}>
                      {isZh ? 'CSS Flex 速查旧链接' : 'Old CSS Flexbox Sheet'}
                    </span>
                    <Trash2 size={13} className="text-[var(--bsb-danger)] shrink-0" />
                  </div>
                </div>
              </div>

              {/* 5 Real AI Provider Brand Logos */}
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                {featuredBrands.map((brand, idx) => (
                  <span
                    key={brand.id}
                    style={{
                      backgroundColor: 'var(--bsb-surface-subtle)',
                      borderColor: 'var(--bsb-border)',
                      animationDelay: `${idx * 65}ms`,
                    }}
                    className="bsb-ob-pop px-3 py-1.5 rounded-xl border inline-flex items-center gap-2 text-[12.5px] font-medium"
                  >
                    <ProviderLogo id={brand.id} size={17} />
                    <span>{isZh ? brand.nameZh : brand.nameEn}</span>
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          {/* Tab 1: Link Health */}
          {activeTab === 1 ? (
            <div
              key="w1"
              style={{ backgroundColor: 'var(--bsb-surface-subtle)', borderColor: 'var(--bsb-border)' }}
              className="bsb-ob-pop relative w-full max-w-[520px] rounded-xl border p-4 overflow-hidden space-y-3"
            >
              <div
                style={{
                  background:
                    'linear-gradient(180deg, transparent, color-mix(in srgb, var(--bsb-accent) 16%, transparent), transparent)',
                }}
                className="bsb-ob-scan-beam pointer-events-none absolute inset-x-0 top-0 h-16"
              />
              {healthRows.map((row) => {
                const bg =
                  row.status === 'alive'
                    ? 'var(--bsb-success-soft)'
                    : row.status === 'redirected'
                      ? 'var(--bsb-accent-soft)'
                      : 'var(--bsb-danger-soft)';
                const fg =
                  row.status === 'alive'
                    ? 'var(--bsb-success)'
                    : row.status === 'redirected'
                      ? 'var(--bsb-accent)'
                      : 'var(--bsb-danger)';
                return (
                  <div
                    key={row.title}
                    style={{ backgroundColor: 'var(--bsb-surface-solid)', borderColor: 'var(--bsb-border)' }}
                    className="relative px-4 py-3 rounded-xl border flex items-center justify-between gap-2 text-[12.5px]"
                  >
                    <span className="font-medium truncate">{row.title}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        style={{ backgroundColor: bg, color: fg }}
                        className="px-2.5 py-0.5 rounded-md text-[11px] font-medium"
                      >
                        {row.badge}
                      </span>
                      {row.action ? (
                        <span
                          style={{ borderColor: 'var(--bsb-border-strong)', color: 'var(--bsb-fg)' }}
                          className="px-2.5 py-0.5 rounded-md border text-[11px] inline-flex items-center gap-1"
                        >
                          {row.status === 'redirected' ? (
                            <ArrowRightLeft size={11} />
                          ) : (
                            <Trash2 size={11} />
                          )}
                          <span>{row.action}</span>
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}

          {/* Tab 2: Import / Export & TrashSnapshot (faithful to TransferView.tsx) */}
          {activeTab === 2 ? (
            <div key="w2" className="bsb-ob-pop w-full max-w-[520px] space-y-3">
              {/* Export Row */}
              <div
                style={{ backgroundColor: 'var(--bsb-surface-subtle)', borderColor: 'var(--bsb-border)' }}
                className="rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-2.5"
              >
                <div className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--bsb-muted)]">
                  <span>Chrome</span>
                  <ArrowRight size={12} className="text-[var(--bsb-accent)]" />
                  <span>Edge</span>
                  <ArrowRight size={12} className="text-[var(--bsb-accent)]" />
                  <span>Firefox</span>
                </div>
                <div className="flex items-center gap-2 text-[11.5px]">
                  <span
                    style={{ backgroundColor: 'var(--bsb-accent)', color: 'var(--bsb-accent-fg)' }}
                    className="px-2.5 py-1.5 rounded-lg font-medium inline-flex items-center gap-1.5"
                  >
                    <FileJson size={13} />
                    <span>{dict.transferExportJson}</span>
                  </span>
                  <span
                    style={{ backgroundColor: 'var(--bsb-surface-solid)', borderColor: 'var(--bsb-border-strong)' }}
                    className="px-2.5 py-1.5 rounded-lg border font-medium inline-flex items-center gap-1.5"
                  >
                    <FileCode2 size={13} />
                    <span>{dict.transferExportHtml}</span>
                  </span>
                </div>
              </div>

              {/* Import Mode & Merge Result */}
              <div
                style={{ backgroundColor: 'var(--bsb-surface-subtle)', borderColor: 'var(--bsb-border)' }}
                className="rounded-xl border p-3.5 space-y-2.5 text-[12px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--bsb-fg)]">{dict.transferImportTitle}</span>
                  <span className="font-mono text-[11px] text-[var(--bsb-muted)]">bookmarks-backup.json</span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11.5px]">
                  <div
                    style={{
                      backgroundColor: 'var(--bsb-accent-soft)',
                      borderColor: 'var(--bsb-accent)',
                      color: 'var(--bsb-accent)',
                    }}
                    className="px-2.5 py-2 rounded-lg border font-medium truncate"
                  >
                    {dict.transferModeMerge}
                  </div>
                  <div
                    style={{
                      backgroundColor: 'var(--bsb-surface-solid)',
                      borderColor: 'var(--bsb-border)',
                      color: 'var(--bsb-muted)',
                    }}
                    className="px-2.5 py-2 rounded-lg border font-medium truncate"
                  >
                    {dict.transferModeOverwrite}
                  </div>
                </div>

                <div
                  style={{
                    backgroundColor: importDone ? 'var(--bsb-success-soft)' : 'var(--bsb-surface-solid)',
                    borderColor: importDone ? 'var(--bsb-success)' : 'var(--bsb-border)',
                    color: importDone ? 'var(--bsb-success)' : 'var(--bsb-muted)',
                    transition: 'all 380ms var(--bsb-ease-spring)',
                  }}
                  className="px-3 py-2 rounded-lg border text-[11.5px] font-medium flex items-center justify-between gap-2 tabular-nums"
                >
                  <span className="flex items-center gap-1.5 truncate">
                    <CheckCircle2 size={13} className="shrink-0" />
                    <span className="truncate">
                      {importDone
                        ? isZh
                          ? '已合并：新增 28 条书签，跳过 6 条重复'
                          : 'Merged: +28 bookmarks added, 6 duplicates skipped'
                        : isZh
                          ? '准备按无损并集合并写入书签与访问统计...'
                          : 'Merging new bookmarks and visit stats safely...'}
                    </span>
                  </span>
                </div>
              </div>

              {/* TrashSnapshot Card with Explicit Heading */}
              <div
                style={{ backgroundColor: 'var(--bsb-surface-subtle)', borderColor: 'var(--bsb-border)' }}
                className="rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 text-[11.5px]"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <History size={14} className="text-[var(--bsb-accent)] shrink-0" />
                  <span className="font-semibold text-[var(--bsb-fg)] shrink-0">{dict.trashTitle}</span>
                  <span
                    style={{ backgroundColor: 'var(--bsb-accent-soft)', color: 'var(--bsb-accent)' }}
                    className="px-1.5 py-0.5 rounded text-[10.5px] font-medium shrink-0"
                  >
                    {dict.trashReasonOverwrite}
                  </span>
                  <span className="text-[var(--bsb-muted)] truncate tabular-nums">{dict.itemsCount(86)}</span>
                </div>
                <span
                  style={{
                    backgroundColor: 'var(--bsb-surface-solid)',
                    borderColor: 'var(--bsb-border-strong)',
                    color: 'var(--bsb-fg)',
                  }}
                  className="px-2.5 py-1 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 shrink-0"
                >
                  <RotateCcw size={11} />
                  <span>{dict.restore}</span>
                </span>
              </div>
            </div>
          ) : null}
        </div>

        {/* Bottom Tab Bar matching Workbench Nav */}
        <div
          style={{ backgroundColor: 'var(--bsb-surface-subtle)', borderColor: 'var(--bsb-border)' }}
          className="px-4 py-3 border-t flex items-center justify-center gap-2 text-[12px]"
        >
          {tabs.map(({ id, icon: Icon, label }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectTab(id)}
                style={{
                  backgroundColor: active ? 'var(--bsb-accent-soft)' : 'var(--bsb-surface-solid)',
                  borderColor: active ? 'var(--bsb-accent)' : 'var(--bsb-border)',
                  color: active ? 'var(--bsb-accent)' : 'var(--bsb-muted)',
                }}
                className="px-3.5 py-1.5 rounded-lg border font-medium inline-flex items-center gap-1.5 cursor-pointer transition-all duration-200"
              >
                <Icon size={13} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </BrowserShell>
  );
}

interface HideNativeBarStageProps {
  readonly locale: LocaleMode;
  readonly isMac: boolean;
  readonly unlocked: boolean;
  readonly celebrateSeq: number;
}

interface ConfettiPieceSpec {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly rot: number;
  readonly delay: number;
  readonly color: string;
  readonly width: number;
  readonly height: number;
  readonly radius: string;
}

const CONFETTI_COLORS = [
  '#f59e0b',
  '#10b981',
  '#3b82f6',
  '#ec4899',
  '#8b5cf6',
  '#ef4444',
  '#14b8a6',
] as const;

const CONFETTI_PIECES: readonly ConfettiPieceSpec[] = Array.from({ length: 34 }, (_, idx) => {
  const spread = (idx / 33) * Math.PI - Math.PI / 2;
  const jitter = ((idx * 37) % 19 - 9) * 0.032;
  const angle = spread * 1.32 + jitter;
  const dist = 78 + ((idx * 53) % 92);
  const x = Math.round(Math.sin(angle) * dist * 1.38);
  const y = Math.round(-Math.abs(Math.cos(angle)) * dist - 26 - ((idx * 29) % 34));
  const rot = (idx % 2 === 0 ? 1 : -1) * (150 + ((idx * 47) % 210));
  const delay = (idx * 17) % 110;
  const shapeKind = idx % 3;
  return {
    id: idx,
    x,
    y,
    rot,
    delay,
    color: CONFETTI_COLORS[idx % CONFETTI_COLORS.length] ?? '#f59e0b',
    width: shapeKind === 0 ? 9 : shapeKind === 1 ? 6 : 7,
    height: shapeKind === 0 ? 4 : shapeKind === 1 ? 6 : 7,
    radius: shapeKind === 1 ? '999px' : shapeKind === 0 ? '2px' : '1.5px',
  };
});

export function HideNativeBarStage({ locale, isMac, unlocked, celebrateSeq }: HideNativeBarStageProps) {
  const dict = getDict(locale);
  const isZh = resolveLocale(locale) === 'zh-CN';
  const [demoHidden, setDemoHidden] = useState(false);
  const [keyPressed, setKeyPressed] = useState(false);
  const [burstId, setBurstId] = useState<number>(0);

  useEffect(() => {
    if (celebrateSeq <= 0) {
      return;
    }
    setBurstId(celebrateSeq);
    const timer = window.setTimeout(() => {
      setBurstId((curr) => (curr === celebrateSeq ? 0 : curr));
    }, 1550);
    return () => window.clearTimeout(timer);
  }, [celebrateSeq]);

  useEffect(() => {
    if (unlocked) {
      setDemoHidden(true);
      setKeyPressed(false);
      return;
    }
    let cancelled = false;
    const timers: number[] = [];
    const schedule = (fn: () => void, ms: number) => {
      const id = window.setTimeout(() => {
        if (!cancelled) fn();
      }, ms);
      timers.push(id);
    };

    const runCycle = () => {
      setDemoHidden(false);
      setKeyPressed(false);
      schedule(() => setKeyPressed(true), 1200);
      schedule(() => {
        setKeyPressed(false);
        setDemoHidden(true);
      }, 1750);
      schedule(() => runCycle(), 4800);
    };

    runCycle();
    return () => {
      cancelled = true;
      for (const t of timers) window.clearTimeout(t);
    };
  }, [unlocked]);

  const keys = isMac ? ['⌘', 'Shift', 'B'] : ['Ctrl', 'Shift', 'B'];
  const barVisible = !unlocked && !demoHidden;

  return (
    <BrowserShell urlLabel="https://workspace.example.dev">
      <div className="relative h-[430px] flex flex-col overflow-hidden">
        {/* Simulated Built-in Browser Bookmarks Bar */}
        <div
          style={{
            backgroundColor: 'var(--bsb-surface-subtle)',
            borderColor: 'var(--bsb-border)',
            height: barVisible ? '38px' : '0px',
            opacity: barVisible ? 1 : 0,
            transition: 'height 380ms var(--bsb-ease-expo), opacity 260ms var(--bsb-ease-quart)',
          }}
          className="px-4 border-b overflow-hidden flex items-center gap-2 text-[11.5px] text-[var(--bsb-muted)] shrink-0"
        >
          {(isZh ? ['AI 工具', '开发文档', '设计素材', '常用站点'] : ['AI Tools', 'Docs', 'Design', 'Daily']).map(
            (name) => (
              <span
                key={name}
                style={{ backgroundColor: 'var(--bsb-surface-solid)', borderColor: 'var(--bsb-border)' }}
                className="px-2 py-0.5 rounded-md border inline-flex items-center gap-1.5 shrink-0"
              >
                <Folder size={11} className="text-[var(--bsb-accent)]" />
                <span>{name}</span>
              </span>
            ),
          )}
        </div>

        {/* Viewport Body with Subtle Top Hotzone Glow once Built-in Bar Collapses */}
        <div className="relative flex-1 flex flex-col items-center justify-center p-8 gap-7">
          <div
            style={{
              opacity: barVisible ? 0 : 1,
              transition: 'opacity 320ms var(--bsb-ease-expo) 120ms',
            }}
            className="bsb-hotzone-band absolute top-0 left-[12%] right-[12%] h-[6px]"
          />

          {/* Tactile Keycap Chord */}
          <div className="flex items-center gap-2.5">
            {keys.map((keyLabel, index) => (
              <div key={keyLabel} className="flex items-center gap-2.5">
                <span
                  style={{
                    backgroundColor: unlocked
                      ? 'var(--bsb-success-soft)'
                      : keyPressed
                        ? 'var(--bsb-accent)'
                        : 'var(--bsb-surface-solid)',
                    borderColor: unlocked
                      ? 'var(--bsb-success)'
                      : keyPressed
                        ? 'var(--bsb-accent)'
                        : 'var(--bsb-border-strong)',
                    color: unlocked
                      ? 'var(--bsb-success)'
                      : keyPressed
                        ? 'var(--bsb-accent-fg)'
                        : 'var(--bsb-fg)',
                    transform: keyPressed ? 'translateY(2px) scale(0.96)' : 'translateY(0) scale(1)',
                    boxShadow: keyPressed
                      ? '0 1px 0 var(--bsb-border-strong)'
                      : '0 4px 0 var(--bsb-border-strong)',
                    transition: 'all 180ms var(--bsb-ease-expo)',
                  }}
                  className="min-w-[54px] h-12 px-4 rounded-xl border font-mono text-[15px] font-semibold inline-flex items-center justify-center"
                >
                  {keyLabel}
                </span>
                {index < keys.length - 1 ? (
                  <span className="text-[14px] font-mono text-[var(--bsb-muted)]">+</span>
                ) : null}
              </div>
            ))}
          </div>

          {/* Live State Indicator Pill + Confetti Celebration Burst */}
          <div className="relative inline-flex items-center justify-center">
            {burstId > 0 ? (
              <div
                key={`confetti-${burstId}`}
                aria-hidden="true"
                className="pointer-events-none absolute left-1/2 top-1/2 z-10"
              >
                {CONFETTI_PIECES.map((piece) => (
                  <span
                    key={piece.id}
                    style={
                      {
                        width: `${piece.width}px`,
                        height: `${piece.height}px`,
                        borderRadius: piece.radius,
                        backgroundColor: piece.color,
                        '--cx': `${piece.x}px`,
                        '--cy': `${piece.y}px`,
                        '--cr': `${piece.rot}deg`,
                        '--cd': `${piece.delay}ms`,
                      } as React.CSSProperties
                    }
                    className="bsb-confetti-piece absolute -left-1 -top-1 block"
                  />
                ))}
              </div>
            ) : null}

            <div
              key={unlocked ? 'unlocked-pill' : 'waiting-pill'}
              style={{
                backgroundColor: unlocked ? 'var(--bsb-success-soft)' : 'var(--bsb-surface-subtle)',
                borderColor: unlocked ? 'var(--bsb-success)' : 'var(--bsb-border)',
                color: unlocked ? 'var(--bsb-success)' : 'var(--bsb-muted)',
                transition: 'all 300ms var(--bsb-ease-expo)',
              }}
              className={`relative z-20 px-4 py-2 rounded-full border text-[12.5px] font-medium inline-flex items-center gap-2 ${
                unlocked ? 'bsb-ob-pop' : ''
              }`}
            >
              {unlocked ? <CheckCircle2 size={15} /> : <Keyboard size={15} className="text-[var(--bsb-accent)]" />}
              <span>{unlocked ? dict.welcomeStepHideBarDetected : dict.welcomeStepHideBarWaiting}</span>
            </div>
          </div>
        </div>
      </div>
    </BrowserShell>
  );
}
