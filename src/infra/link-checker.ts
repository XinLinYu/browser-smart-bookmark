import { toCanonicalUrl } from '../domain/canonical-url';
import type { LinkHealthRecord, LinkHealthStatus } from '../domain/types';

const AUTH_HOST_PREFIXES = [
  'login.',
  'signin.',
  'sign-in.',
  'auth.',
  'oauth.',
  'sso.',
  'accounts.',
  'account.',
  'passport.',
  'id.',
  'cas.',
];

const AUTH_PATH_REGEX =
  /(?:^|\/)(?:login|log-in|signin|sign-in|sign_in|auth|authenticate|oauth2?|sso|passport|cas|session\/new|users\/sign_in)(?:\/|$|\.)/i;

const AUTH_QUERY_KEYS = new Set([
  'redirect',
  'redirect_uri',
  'redirect_url',
  'return',
  'returnurl',
  'return_url',
  'returnto',
  'return_to',
  'next',
  'continue',
  'callback',
  'goto',
  'service',
  'from',
]);

const LOCALE_ROOT_REGEX = /^\/[a-z]{2}(?:-[a-z]{2,4})?\/?$/i;

function isLocaleOrEmptyPath(pathname: string): boolean {
  const normalized = pathname.trim();
  return normalized === '' || normalized === '/' || LOCALE_ROOT_REGEX.test(normalized);
}

function looksLikeAuthEndpoint(parsed: URL): boolean {
  const host = parsed.hostname.toLowerCase();
  if (AUTH_HOST_PREFIXES.some((prefix) => host.startsWith(prefix))) {
    return true;
  }
  return AUTH_PATH_REGEX.test(parsed.pathname);
}

/**
 * Guards one-click redirect replacement against unauthenticated probes (credentials: 'omit')
 * that bounce to login/SSO walls or downgrade deep URLs back to a site's root/locale homepage.
 */
export function detectSuspiciousRedirectReason(rawUrl: string, finalUrl: string): string | null {
  let originUrl: URL;
  let targetUrl: URL;
  try {
    originUrl = new URL(rawUrl);
    targetUrl = new URL(finalUrl);
  } catch {
    return null;
  }

  const originWasAuth = looksLikeAuthEndpoint(originUrl);
  if (!originWasAuth && looksLikeAuthEndpoint(targetUrl)) {
    return `Suspected login/auth redirect (${targetUrl.hostname}${targetUrl.pathname})`;
  }

  if (!originWasAuth) {
    for (const key of targetUrl.searchParams.keys()) {
      if (AUTH_QUERY_KEYS.has(key.toLowerCase())) {
        return `Suspected auth callback redirect (${targetUrl.hostname}${targetUrl.pathname})`;
      }
    }
  }

  const originHadDeepPath = !isLocaleOrEmptyPath(originUrl.pathname);
  const targetIsRootFallback =
    isLocaleOrEmptyPath(targetUrl.pathname) && targetUrl.search === '' && targetUrl.hash === '';
  if (originHadDeepPath && targetIsRootFallback) {
    return `Deep path redirected to site root (${targetUrl.origin}${targetUrl.pathname})`;
  }

  return null;
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (lower === 'localhost' || lower === '::1' || lower === '[::1]' || lower.endsWith('.local') || lower.endsWith('.internal')) {
    return true;
  }
  if (/^127\./.test(lower) || /^10\./.test(lower) || /^192\.168\./.test(lower) || /^169\.254\./.test(lower)) {
    return true;
  }
  const match172 = /^172\.(\d+)\./.exec(lower);
  if (match172) {
    const secondOctet = Number.parseInt(match172[1] ?? '0', 10);
    return secondOctet >= 16 && secondOctet <= 31;
  }
  return false;
}

function classifyHttpStatus(
  rawUrl: string,
  response: Response,
  canonicalUrl: string,
  now: number,
): LinkHealthRecord {
  const code = response.status;

  if (code === 404 || code === 410) {
    return {
      canonicalUrl,
      url: rawUrl,
      status: 'dead',
      httpStatus: code,
      finalUrl: response.url || null,
      checkedAt: now,
      reason: `HTTP ${code}`,
    };
  }

  if (code >= 200 && code < 300) {
    const finalCanonical = response.url ? toCanonicalUrl(response.url) : canonicalUrl;
    const isMeaningfulRedirect = response.redirected && finalCanonical !== canonicalUrl;

    if (isMeaningfulRedirect && response.url) {
      const suspiciousReason = detectSuspiciousRedirectReason(rawUrl, response.url);
      if (suspiciousReason) {
        return {
          canonicalUrl,
          url: rawUrl,
          status: 'uncertain',
          httpStatus: code,
          finalUrl: response.url,
          checkedAt: now,
          reason: suspiciousReason,
        };
      }
    }

    const status: LinkHealthStatus = isMeaningfulRedirect ? 'redirected' : 'alive';
    return {
      canonicalUrl,
      url: rawUrl,
      status,
      httpStatus: code,
      finalUrl: response.url || null,
      checkedAt: now,
      reason: isMeaningfulRedirect ? `Redirected to ${response.url}` : null,
    };
  }

  return {
    canonicalUrl,
    url: rawUrl,
    status: 'uncertain',
    httpStatus: code,
    finalUrl: response.url || null,
    checkedAt: now,
    reason: `HTTP ${code}`,
  };
}

function combineSignals(parentSignal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!parentSignal) {
    return timeoutSignal;
  }
  return AbortSignal.any([parentSignal, timeoutSignal]);
}

/**
 * 5-state LinkHealth probe: Alive / Redirected / Uncertain / Dead / Skipped.
 * Never flags 403 WAF, 401 auth, 429 rate-limit, timeouts, or private/localhost URLs as Dead.
 */
export async function probeLinkHealth(
  rawUrl: string,
  options: { readonly timeoutMs?: number; readonly signal?: AbortSignal } = {},
): Promise<LinkHealthRecord> {
  const now = Date.now();
  const canonicalUrl = toCanonicalUrl(rawUrl);
  const timeoutMs = options.timeoutMs ?? 8000;

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return {
      canonicalUrl,
      url: rawUrl,
      status: 'skipped',
      httpStatus: null,
      finalUrl: null,
      checkedAt: now,
      reason: 'Invalid URL syntax',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      canonicalUrl,
      url: rawUrl,
      status: 'skipped',
      httpStatus: null,
      finalUrl: null,
      checkedAt: now,
      reason: `Non-HTTP protocol (${parsed.protocol})`,
    };
  }

  if (isPrivateOrLocalHostname(parsed.hostname)) {
    return {
      canonicalUrl,
      url: rawUrl,
      status: 'skipped',
      httpStatus: null,
      finalUrl: null,
      checkedAt: now,
      reason: 'Local or private network address',
    };
  }

  try {
    const headRes = await fetch(rawUrl, {
      method: 'HEAD',
      redirect: 'follow',
      credentials: 'omit',
      signal: combineSignals(options.signal, timeoutMs),
    });

    if (headRes.status !== 405 && headRes.status !== 501 && headRes.status !== 403 && headRes.status !== 400) {
      return classifyHttpStatus(rawUrl, headRes, canonicalUrl, Date.now());
    }

    const getRes = await fetch(rawUrl, {
      method: 'GET',
      redirect: 'follow',
      credentials: 'omit',
      signal: combineSignals(options.signal, timeoutMs),
    });
    return classifyHttpStatus(rawUrl, getRes, canonicalUrl, Date.now());
  } catch (err) {
    if (options.signal?.aborted) {
      throw err;
    }
    const isTimeout = err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError');
    const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    const reason = isTimeout
      ? 'Request timeout'
      : isOffline
        ? 'Offline'
        : err instanceof Error
          ? err.message
          : 'Network or connection failure';

    return {
      canonicalUrl,
      url: rawUrl,
      status: 'uncertain',
      httpStatus: null,
      finalUrl: null,
      checkedAt: Date.now(),
      reason,
    };
  }
}
