import { browser } from 'wxt/browser';
import { extractHostname, extractOrigin } from '../domain/canonical-url';

export function isFirefoxRuntime(): boolean {
  if (typeof navigator !== 'undefined' && navigator.userAgent.includes('Firefox')) {
    return true;
  }
  return typeof browser !== 'undefined' && browser.runtime.getURL('').startsWith('moz-extension://');
}

/**
 * Resolves a zero-third-party favicon image URL (ADR-0006):
 * - Chrome / Edge: native local `/_favicon/` cache endpoint
 * - Firefox: locally cached Data URL stored in IndexedDB (returns null when uncached -> monogram fallback)
 */
export function resolveFaviconSrc(
  pageUrl: string,
  cachedFavicons: Record<string, string>,
  isFirefox: boolean,
): string | null {
  const origin = extractOrigin(pageUrl);
  if (!origin) {
    return null;
  }

  if (isFirefox) {
    return cachedFavicons[origin] ?? null;
  }

  const endpoint = new URL('/_favicon/', browser.runtime.getURL('/popup.html'));
  endpoint.searchParams.set('pageUrl', pageUrl);
  endpoint.searchParams.set('size', '32');
  return endpoint.toString();
}

const MONOGRAM_PALETTE = [
  '#c2410c',
  '#b45309',
  '#0f766e',
  '#0369a1',
  '#1d4ed8',
  '#4338ca',
  '#6d28d9',
  '#be123c',
  '#15803d',
  '#334155',
] as const;

export function getMonogramBadge(rawUrl: string, title: string): { letter: string; color: string } {
  const host = extractHostname(rawUrl).replace(/^www\./, '');
  const seed = host || title || '?';
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  const color = MONOGRAM_PALETTE[hash % MONOGRAM_PALETTE.length] ?? '#334155';
  const letter = (host[0] ?? title.trim()[0] ?? '?').toUpperCase();
  return { letter, color };
}

/**
 * Converts a direct same-origin/host-permitted favicon blob into a compact Data URL for Firefox local cache.
 */
export async function fetchSiteFaviconDataUrl(origin: string, signal?: AbortSignal): Promise<string | null> {
  try {
    const res = await fetch(`${origin}/favicon.ico`, {
      method: 'GET',
      credentials: 'omit',
      signal: signal ?? AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      return null;
    }
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('image') && !contentType.includes('icon') && !contentType.includes('octet-stream')) {
      return null;
    }
    const blob = await res.blob();
    if (blob.size === 0 || blob.size > 64 * 1024) {
      return null;
    }
    const buffer = await blob.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i] ?? 0);
    }
    const mime = contentType.split(';')[0]?.trim() || 'image/x-icon';
    return `data:${mime};base64,${btoa(binary)}`;
  } catch {
    return null;
  }
}
