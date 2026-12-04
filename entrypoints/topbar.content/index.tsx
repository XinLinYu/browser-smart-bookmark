import { browser } from 'wxt/browser';
import {
  HOTZONE_HEIGHT_MAX,
  HOTZONE_HEIGHT_MIN,
  HOTZONE_WIDTH_MAX,
  HOTZONE_WIDTH_MIN,
  type TopBarInitialView,
  type TriggerSensitivity,
} from '../../src/domain/types';
import { sendBackgroundRequest, type ContentScriptEvent } from '../../src/infra/messaging';
import {
  getTopBarHotzoneConfig,
  onTopBarHotzoneConfigChanged,
} from '../../src/infra/topbar-prefs-lite';
import type { TopBarUiBridge } from '../../src/infra/topbar-bridge';

const PREFETCH_DELAY_MS = 50;

const SENSITIVITY_CONFIG: Record<TriggerSensitivity, { dwellMs: number; maxUpwardSpeedPxPerMs: number }> = {
  fast: { dwellMs: 95, maxUpwardSpeedPxPerMs: 2.2 },
  standard: { dwellMs: 160, maxUpwardSpeedPxPerMs: 1.4 },
  steady: { dwellMs: 240, maxUpwardSpeedPxPerMs: 0.9 },
};

function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

interface HotzonePreviewOverlay {
  readonly show: (heightPx: number, widthPercent: number, persistMs?: number) => void;
  readonly clear: () => void;
}

function createHotzonePreviewOverlay(): HotzonePreviewOverlay {
  let host: HTMLDivElement | null = null;
  let band: HTMLDivElement | null = null;
  let badge: HTMLDivElement | null = null;
  let fadeTimer: number | null = null;
  let removeTimer: number | null = null;

  const stopTimers = () => {
    if (fadeTimer !== null) {
      window.clearTimeout(fadeTimer);
      fadeTimer = null;
    }
    if (removeTimer !== null) {
      window.clearTimeout(removeTimer);
      removeTimer = null;
    }
  };

  const destroyDom = () => {
    stopTimers();
    host?.remove();
    host = null;
    band = null;
    badge = null;
  };

  const ensureDom = () => {
    if (host && band && badge) {
      return;
    }
    host = document.createElement('div');
    host.setAttribute('data-bsb-hotzone-preview', 'true');
    Object.assign(host.style, {
      position: 'fixed',
      top: '0',
      left: '0',
      right: '0',
      height: '0',
      pointerEvents: 'none',
      zIndex: '2147483646',
    });

    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
      .bsb-hz-wrap {
        position: fixed;
        top: 0;
        left: 0;
        right: 0;
        pointer-events: none;
        opacity: 0;
        transition: opacity 220ms cubic-bezier(0.22, 1, 0.36, 1);
        font-family: ui-monospace, 'Cascadia Code', 'JetBrains Mono', SFMono-Regular, Menlo, monospace;
      }
      .bsb-hz-wrap[data-visible="true"] {
        opacity: 1;
      }
      .bsb-hz-rail {
        position: fixed;
        top: 0;
        left: 0;
        right: 0;
        height: 1px;
        background: rgba(194, 106, 10, 0.25);
      }
      .bsb-hz-band {
        position: fixed;
        top: 0;
        box-sizing: border-box;
        background:
          repeating-linear-gradient(
            -45deg,
            rgba(217, 119, 6, 0.22) 0px,
            rgba(217, 119, 6, 0.22) 6px,
            rgba(217, 119, 6, 0.1) 6px,
            rgba(217, 119, 6, 0.1) 12px
          );
        border-bottom: 1.5px solid rgba(217, 119, 6, 0.92);
        border-left: 1.5px solid rgba(217, 119, 6, 0.92);
        border-right: 1.5px solid rgba(217, 119, 6, 0.92);
        border-bottom-left-radius: 4px;
        border-bottom-right-radius: 4px;
        box-shadow: 0 4px 18px rgba(217, 119, 6, 0.24);
        transition: height 80ms ease-out, width 80ms ease-out, left 80ms ease-out;
      }
      .bsb-hz-badge {
        position: fixed;
        left: 50%;
        transform: translateX(-50%);
        padding: 3px 10px;
        border-radius: 999px;
        background: rgba(20, 23, 29, 0.92);
        color: #f8fafc;
        border: 1px solid rgba(245, 158, 11, 0.45);
        font-size: 11px;
        line-height: 1.4;
        letter-spacing: 0.02em;
        white-space: nowrap;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
        transition: top 80ms ease-out;
      }
    `;

    const wrap = document.createElement('div');
    wrap.className = 'bsb-hz-wrap';
    wrap.setAttribute('data-visible', 'false');

    const rail = document.createElement('div');
    rail.className = 'bsb-hz-rail';

    band = document.createElement('div');
    band.className = 'bsb-hz-band';

    badge = document.createElement('div');
    badge.className = 'bsb-hz-badge';

    wrap.append(rail, band, badge);
    shadow.append(style, wrap);
    (document.body ?? document.documentElement).append(host);
  };

  return {
    show(rawHeightPx: number, rawWidthPercent: number, persistMs = 1200) {
      const heightPx = clampNumber(rawHeightPx, HOTZONE_HEIGHT_MIN, HOTZONE_HEIGHT_MAX);
      const widthPercent = clampNumber(rawWidthPercent, HOTZONE_WIDTH_MIN, HOTZONE_WIDTH_MAX);
      ensureDom();
      stopTimers();

      const wrap = host?.shadowRoot?.querySelector<HTMLDivElement>('.bsb-hz-wrap');
      if (!wrap || !band || !badge) {
        return;
      }

      const leftPercent = (100 - widthPercent) / 2;
      const computedWidthPx = Math.round((window.innerWidth * widthPercent) / 100);
      band.style.height = `${heightPx}px`;
      band.style.width = `${widthPercent}%`;
      band.style.left = `${leftPercent}%`;
      badge.style.top = `${heightPx + 8}px`;
      badge.textContent = `${heightPx}px × ${widthPercent}% (${computedWidthPx}px)`;

      requestAnimationFrame(() => {
        wrap.setAttribute('data-visible', 'true');
      });

      const timeoutMs = Math.max(400, persistMs);
      fadeTimer = window.setTimeout(() => {
        wrap.setAttribute('data-visible', 'false');
        removeTimer = window.setTimeout(() => {
          destroyDom();
        }, 240);
      }, timeoutMs);
    },
    clear() {
      destroyDom();
    },
  };
}

let pendingUiInjection: Promise<TopBarUiBridge> | null = null;

async function ensureTopBarUiLoaded(): Promise<TopBarUiBridge> {
  if (globalThis.__bsbTopBarUiBridge) {
    return globalThis.__bsbTopBarUiBridge;
  }
  if (!pendingUiInjection) {
    pendingUiInjection = sendBackgroundRequest({ type: 'INJECT_TOPBAR_UI' })
      .then(() => {
        const bridge = globalThis.__bsbTopBarUiBridge;
        if (!bridge) {
          throw new Error('TopBar UI runtime failed to initialize.');
        }
        return bridge;
      })
      .finally(() => {
        pendingUiInjection = null;
      });
  }
  return pendingUiInjection;
}

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  allFrames: false,
  async main(ctx) {
    let { preferences, blocklist } = await getTopBarHotzoneConfig();
    let mounted = false;
    let mounting = false;
    let prefetchedPromise: Promise<TopBarInitialView> | null = null;
    let prefetchedUrl: string | null = null;
    let prefetchedAt = 0;
    let prefetchTimer: number | null = null;
    let dwellTimer: number | null = null;
    let lastY = window.innerHeight;
    let lastTime = performance.now();
    const previewOverlay = createHotzonePreviewOverlay();

    const PREFETCH_MAX_AGE_MS = 2000;

    const clearPrefetch = () => {
      prefetchedPromise = null;
      prefetchedUrl = null;
      prefetchedAt = 0;
    };

    const hostname = window.location.hostname.toLowerCase();

    const isMutedHere = (): boolean => {
      if (preferences.silenceInFullscreen && document.fullscreenElement) {
        return true;
      }
      return blocklist.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`));
    };

    const clearTimers = () => {
      if (prefetchTimer !== null) {
        window.clearTimeout(prefetchTimer);
        prefetchTimer = null;
      }
      if (dwellTimer !== null) {
        window.clearTimeout(dwellTimer);
        dwellTimer = null;
      }
    };

    const unmountBar = () => {
      mounted = false;
      clearPrefetch();
      globalThis.__bsbTopBarUiBridge?.unmountImmediately();
    };

    const stopWatch = onTopBarHotzoneConfigChanged(async () => {
      clearPrefetch();
      const next = await getTopBarHotzoneConfig();
      preferences = next.preferences;
      blocklist = next.blocklist;
      if (isMutedHere() && mounted) {
        unmountBar();
      }
    });

    const mountBar = async (autoFocusSearch: boolean) => {
      if (mounted || mounting) {
        return;
      }
      mounting = true;
      try {
        const currentUrl = window.location.href;
        const canReusePrefetch =
          prefetchedPromise !== null &&
          prefetchedUrl === currentUrl &&
          performance.now() - prefetchedAt < PREFETCH_MAX_AGE_MS;
        const viewPromise = canReusePrefetch && prefetchedPromise
          ? prefetchedPromise
          : sendBackgroundRequest({
              type: 'GET_TOPBAR_INITIAL_VIEW',
              pageUrl: currentUrl,
            });
        clearPrefetch();

        const [initialView, bridge] = await Promise.all([viewPromise, ensureTopBarUiLoaded()]);
        if (mounted || ctx.isInvalid) {
          return;
        }
        mounted = true;
        await bridge.mount({
          initialView,
          autoFocusSearch,
          onUnmounted: () => {
            mounted = false;
            clearPrefetch();
          },
        });
      } finally {
        mounting = false;
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      const now = performance.now();
      const dt = Math.max(1, now - lastTime);
      const upwardSpeed = (lastY - e.clientY) / dt;
      lastY = e.clientY;
      lastTime = now;

      if (mounted || mounting || isMutedHere()) {
        clearTimers();
        clearPrefetch();
        return;
      }

      const zoneWidth = (window.innerWidth * preferences.hotzoneWidthPercent) / 100;
      const leftEdge = (window.innerWidth - zoneWidth) / 2;
      const rightEdge = leftEdge + zoneWidth;
      const insideHotzone =
        e.clientY <= preferences.hotzoneHeightPx &&
        e.clientX >= leftEdge &&
        e.clientX <= rightEdge;

      if (!insideHotzone) {
        clearTimers();
        clearPrefetch();
        return;
      }

      const cfg = SENSITIVITY_CONFIG[preferences.sensitivity];
      if (upwardSpeed > cfg.maxUpwardSpeedPxPerMs) {
        clearTimers();
        clearPrefetch();
        return;
      }

      if (prefetchTimer === null && !prefetchedPromise) {
        prefetchTimer = window.setTimeout(() => {
          const urlAtPrefetch = window.location.href;
          prefetchedUrl = urlAtPrefetch;
          prefetchedAt = performance.now();
          prefetchedPromise = sendBackgroundRequest({
            type: 'GET_TOPBAR_INITIAL_VIEW',
            pageUrl: urlAtPrefetch,
          });
        }, PREFETCH_DELAY_MS);
      }

      if (dwellTimer === null) {
        dwellTimer = window.setTimeout(() => {
          clearTimers();
          mountBar(false).catch(() => undefined);
        }, cfg.dwellMs);
      }
    };

    const onFullscreenChange = () => {
      if (preferences.silenceInFullscreen && document.fullscreenElement) {
        clearTimers();
        unmountBar();
      }
    };

    const onRuntimeMessage = (message: unknown) => {
      const ev = message as ContentScriptEvent | undefined;
      if (!ev || typeof ev !== 'object') {
        return;
      }
      if (ev.type === 'PREVIEW_HOTZONE') {
        previewOverlay.show(ev.heightPx, ev.widthPercent, ev.persistMs);
        return;
      }
      if (ev.type === 'CLEAR_HOTZONE_PREVIEW') {
        previewOverlay.clear();
        return;
      }
      if (ev.type !== 'TOGGLE_TOPBAR_UI') {
        return;
      }
      clearTimers();
      if (mounted && globalThis.__bsbTopBarUiBridge) {
        globalThis.__bsbTopBarUiBridge.requestGracefulClose();
        return;
      }
      mountBar(true).catch(() => undefined);
    };

    window.addEventListener('mousemove', onMouseMove, { passive: true });
    document.addEventListener('fullscreenchange', onFullscreenChange);
    browser.runtime.onMessage.addListener(onRuntimeMessage);

    ctx.onInvalidated(() => {
      clearTimers();
      previewOverlay.clear();
      unmountBar();
      stopWatch();
      window.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      browser.runtime.onMessage.removeListener(onRuntimeMessage);
    });
  },
});
