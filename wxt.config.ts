import tailwindcss from '@tailwindcss/vite';
import type { Plugin } from 'vite';
import { defineConfig } from 'wxt';

/**
 * Adapts Tailwind v4 CSS for Shadow DOM content scripts:
 * 1) Rewrites `:root` to `:host`
 * 2) Extracts `@property --tw-*` initial-value declarations onto `:host` so Shadow Roots keep ring/shadow/transform defaults
 * 3) Converts `rem` units to fixed `px` (1rem = 16px) so host pages altering `<html style="font-size:...">` cannot distort the TopBar
 */
function shadowDomTailwindFix(): Plugin {
  return {
    name: 'shadow-dom-tailwind-fix',
    enforce: 'post',
    generateBundle(_options, bundle) {
      for (const [fileName, asset] of Object.entries(bundle)) {
        if (!fileName.endsWith('.css') || asset.type !== 'asset' || !fileName.includes('topbar')) {
          continue;
        }
        const raw = typeof asset.source === 'string' ? asset.source : new TextDecoder().decode(asset.source);
        const fallbacks: string[] = [];
        const withoutAtProperty = raw.replace(
          /@property\s+(--[\w-]+)\s*\{([^}]*)\}/g,
          (_match, name: string, body: string) => {
            const initMatch = /initial-value\s*:\s*([^;]+);?/.exec(body);
            if (initMatch?.[1]) {
              fallbacks.push(`${name}:${initMatch[1].trim()};`);
            }
            return '';
          },
        );
        const remToPx = withoutAtProperty.replace(/(-?\d*\.?\d+)rem\b/g, (_m, n: string) => {
          const px = Number.parseFloat(n) * 16;
          return `${Number.isInteger(px) ? px : Number(px.toFixed(2))}px`;
        });
        const scoped = remToPx.replace(/:root\b/g, ':host');
        const fallbackRule = fallbacks.length > 0 ? `:host,*,::before,::after{${fallbacks.join('')}}` : '';
        asset.source = `${fallbackRule}\n${scoped}`;
      }
    },
  };
}

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifestVersion: 3,
  vite: () => ({
    plugins: [tailwindcss(), shadowDomTailwindFix()],
  }),
  manifest: ({ browser }) => {
    const isFirefox = browser === 'firefox';
    const permissions = isFirefox
      ? ['bookmarks', 'storage', 'activeTab', 'scripting']
      : ['bookmarks', 'storage', 'activeTab', 'favicon', 'scripting'];

    return {
      name: 'Browser Smart Bookmark',
      description: 'Local-first multi-column TopBar bookmark enhancer with visit stats, BYOK AI curation, and cross-browser transfer.',
      default_locale: 'en',
      icons: {
        16: 'icon/16.png',
        32: 'icon/32.png',
        48: 'icon/48.png',
        128: 'icon/128.png',
      },
      permissions,
      host_permissions: ['http://*/*', 'https://*/*'],
      omnibox: {
        keyword: 'bm',
      },
      commands: {
        'toggle-topbar': {
          suggested_key: {
            default: 'Alt+B',
            mac: 'Alt+B',
          },
          description: 'Toggle TopBar on webpages or open Workbench on restricted pages',
        },
      },
      ...(isFirefox
        ? {
            browser_specific_settings: {
              gecko: {
                id: 'browser-smart-bookmark@local.opensource',
                strict_min_version: '128.0',
                data_collection_permissions: {
                  required: ['none'],
                },
              },
            },
            web_accessible_resources: [
              {
                resources: ['assets/topbar-ui.css'],
                matches: ['http://*/*', 'https://*/*'],
              },
            ],
          }
        : {
            web_accessible_resources: [
              {
                resources: ['_favicon/*', 'assets/topbar-ui.css'],
                matches: ['http://*/*', 'https://*/*'],
              },
            ],
          }),
    };
  },
});
