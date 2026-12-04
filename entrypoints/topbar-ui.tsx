import './topbar.content/style.css';
import { createRoot, type Root } from 'react-dom/client';
import { browser } from 'wxt/browser';
import { TopBarApp } from '../src/components/TopBarApp';
import { extractOrigin } from '../src/domain/canonical-url';
import { fetchSiteFaviconDataUrl, isFirefoxRuntime } from '../src/infra/favicon';
import { sendBackgroundRequest } from '../src/infra/messaging';
import type { TopBarUiMountOptions } from '../src/infra/topbar-bridge';

let cachedCssText: string | null = null;

async function loadTopBarCssText(): Promise<string> {
  if (cachedCssText !== null) {
    return cachedCssText;
  }
  const url = new URL('assets/topbar-ui.css', browser.runtime.getURL('/')).toString();
  const res = await fetch(url);
  if (!res.ok) {
    return '';
  }
  cachedCssText = await res.text();
  return cachedCssText;
}

async function captureFirefoxCurrentOriginFavicon(): Promise<void> {
  if (!isFirefoxRuntime()) {
    return;
  }
  const origin = extractOrigin(window.location.href);
  if (!origin) {
    return;
  }
  const iconEl = document.querySelector<HTMLLinkElement>('link[rel*="icon"]');
  const iconHref = iconEl?.href;
  let dataUrl: string | null = null;

  if (iconHref && iconHref.startsWith('data:image/')) {
    dataUrl = iconHref;
  }

  if (!dataUrl && iconHref && iconHref.startsWith(origin)) {
    try {
      const res = await fetch(iconHref, { credentials: 'omit', signal: AbortSignal.timeout(3000) });
      if (res.ok) {
        const blob = await res.blob();
        if (blob.size > 0 && blob.size <= 64 * 1024) {
          const bytes = new Uint8Array(await blob.arrayBuffer());
          let bin = '';
          for (let i = 0; i < bytes.length; i += 1) {
            bin += String.fromCharCode(bytes[i] ?? 0);
          }
          dataUrl = `data:${blob.type || 'image/x-icon'};base64,${btoa(bin)}`;
        }
      }
    } catch {
      dataUrl = null;
    }
  }

  if (!dataUrl) {
    dataUrl = await fetchSiteFaviconDataUrl(origin);
  }

  if (dataUrl) {
    await sendBackgroundRequest({ type: 'CACHE_FAVICON', origin, dataUrl }).catch(() => undefined);
  }
}

export default defineUnlistedScript(() => {
  if (globalThis.__bsbTopBarUiBridge) {
    return;
  }

  let hostEl: HTMLElement | null = null;
  let reactRoot: Root | null = null;
  let gracefulClose: (() => void) | null = null;
  let activeOnUnmounted: (() => void) | null = null;

  const unmountImmediately = () => {
    gracefulClose = null;
    const onDone = activeOnUnmounted;
    activeOnUnmounted = null;

    if (reactRoot) {
      reactRoot.unmount();
      reactRoot = null;
    }
    if (hostEl) {
      hostEl.remove();
      hostEl = null;
    }
    onDone?.();
  };

  globalThis.__bsbTopBarUiBridge = {
    async mount(options: TopBarUiMountOptions) {
      if (hostEl) {
        return;
      }

      const cssText = await loadTopBarCssText();
      if (hostEl) {
        return;
      }

      const host = document.createElement('browser-smart-bookmark-topbar');
      Object.assign(host.style, {
        position: 'fixed',
        top: '0',
        left: '0',
        width: '0',
        height: '0',
        zIndex: '2147483647',
      });

      const shadow = host.attachShadow({ mode: 'open' });
      if (cssText.length > 0) {
        const styleEl = document.createElement('style');
        styleEl.textContent = cssText;
        shadow.append(styleEl);
      }

      const appHost = document.createElement('div');
      shadow.append(appHost);
      (document.body ?? document.documentElement).append(host);

      hostEl = host;
      activeOnUnmounted = options.onUnmounted;

      const root = createRoot(appHost);
      reactRoot = root;
      root.render(
        <TopBarApp
          initialView={options.initialView}
          autoFocusSearch={options.autoFocusSearch}
          onRequestClose={unmountImmediately}
          onRegisterClose={(fn) => {
            gracefulClose = fn;
          }}
        />,
      );

      captureFirefoxCurrentOriginFavicon().catch(() => undefined);
    },

    requestGracefulClose() {
      if (gracefulClose) {
        gracefulClose();
        return;
      }
      unmountImmediately();
    },

    unmountImmediately,

    isMounted() {
      return hostEl !== null;
    },
  };
});
