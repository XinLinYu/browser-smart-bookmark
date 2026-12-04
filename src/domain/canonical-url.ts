import type { CanonicalUrl } from './types';

const TRACKING_EXACT_PARAMS = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'gbraid',
  'wbraid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'igshid',
  'spm',
  'vd_source',
  'share_source',
  'from_spmid',
  'ref',
  'ref_src',
  'ref_url',
  'si',
  'feature',
]);

function isTrackingParam(key: string): boolean {
  const lower = key.toLowerCase();
  if (lower.startsWith('utm_')) {
    return true;
  }
  return TRACKING_EXACT_PARAMS.has(lower);
}

/**
 * Conservative, lossless CanonicalUrl normalizer (shared by UrlStats & local exact dedup).
 * - Normalizes http: -> https: while leaving non-HTTP protocols untouched
 * - Lowercases host, preserves port, www., #hash fragment, and non-tracking query params (sorted)
 * - Removes trailing slash on non-root paths and known tracking query parameters
 */
export function toCanonicalUrl(rawUrl: string): CanonicalUrl {
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    return '';
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return trimmed;
  }

  const protocol = parsed.protocol.toLowerCase();
  if (protocol !== 'http:' && protocol !== 'https:') {
    return trimmed;
  }

  const normalizedProtocol = 'https:';
  const host = parsed.hostname.toLowerCase();
  const isDefaultPort =
    parsed.port === '' ||
    (protocol === 'http:' && parsed.port === '80') ||
    (protocol === 'https:' && parsed.port === '443');
  const portSegment = isDefaultPort ? '' : `:${parsed.port}`;

  const rawPath = parsed.pathname || '/';
  const strippedPath = rawPath.replace(/\/+$/, '');
  const normalizedPath = strippedPath.length > 0 ? strippedPath : '/';

  const keptParams: [string, string][] = [];
  parsed.searchParams.forEach((value, key) => {
    if (!isTrackingParam(key)) {
      keptParams.push([key, value]);
    }
  });
  keptParams.sort(([aKey, aVal], [bKey, bVal]) => {
    const keyCmp = aKey.localeCompare(bKey);
    return keyCmp !== 0 ? keyCmp : aVal.localeCompare(bVal);
  });

  const sortedQuery = keptParams.length > 0 ? `?${new URLSearchParams(keptParams).toString()}` : '';
  const hashSegment = parsed.hash;

  return `${normalizedProtocol}//${host}${portSegment}${normalizedPath}${sortedQuery}${hashSegment}`;
}

export function extractOrigin(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

export function extractHostname(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return rawUrl;
  }
}
