import { browser } from 'wxt/browser';
import type {
  CanonicalUrl,
  LocaleMode,
  PrivacyAuthPolicy,
  PrivacyClientSummary,
  PrivacyConfig,
  PrivacyMaskEntry,
  PrivacyPasswordHash,
  PrivacyWebAuthnCredential,
} from '../domain/types';
import { resolveLocale } from '../i18n';

const KEY_PRIVACY_CONFIG = 'bsb_privacy_config_private';
const KEY_PRIVACY_MASKS = 'bsb_privacy_masks_private';
const KEY_PRIVACY_GRACE_UNTIL = 'bsb_privacy_grace_until';

const PBKDF2_ITERATIONS = 120_000;
export const PRIVACY_GRACE_WINDOW_MS = 2 * 60 * 1000;

const PRIVACY_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const PRIVACY_COLORS = [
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

let memoryGraceUntil = 0;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary);
}

function base64ToBytes(encoded: string): Uint8Array<ArrayBuffer> {
  const binary = atob(encoded);
  const buffer = new ArrayBuffer(binary.length);
  const out = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

async function derivePbkdf2Hash(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const encoder = new TextEncoder();
  const baseKey = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    256,
  );
  return new Uint8Array(bits);
}

export async function createPasswordHash(password: string): Promise<PrivacyPasswordHash> {
  const saltBuffer = new ArrayBuffer(16);
  const salt = new Uint8Array(saltBuffer);
  crypto.getRandomValues(salt);
  const derived = await derivePbkdf2Hash(password, salt, PBKDF2_ITERATIONS);
  return {
    saltBase64: bytesToBase64(salt),
    hashBase64: bytesToBase64(derived),
    iterations: PBKDF2_ITERATIONS,
  };
}

export async function verifyPasswordAgainstHash(
  password: string,
  stored: PrivacyPasswordHash,
): Promise<boolean> {
  const salt = base64ToBytes(stored.saltBase64);
  const expected = base64ToBytes(stored.hashBase64);
  const derived = await derivePbkdf2Hash(password, salt, stored.iterations);
  return constantTimeEqual(derived, expected);
}

function normalizePrivacyConfig(raw: unknown): PrivacyConfig {
  if (typeof raw !== 'object' || raw === null) {
    return {
      passwordHash: null,
      webAuthn: null,
      authPolicy: 'always',
    };
  }
  const obj = raw as Record<string, unknown>;
  const rawHash = obj.passwordHash as Record<string, unknown> | null | undefined;
  const passwordHash: PrivacyPasswordHash | null =
    rawHash &&
    typeof rawHash.saltBase64 === 'string' &&
    typeof rawHash.hashBase64 === 'string' &&
    typeof rawHash.iterations === 'number' &&
    rawHash.iterations > 0
      ? {
          saltBase64: rawHash.saltBase64,
          hashBase64: rawHash.hashBase64,
          iterations: rawHash.iterations,
        }
      : null;

  const rawWebAuthn = obj.webAuthn as Record<string, unknown> | null | undefined;
  const webAuthn: PrivacyWebAuthnCredential | null =
    rawWebAuthn &&
    typeof rawWebAuthn.credentialIdBase64 === 'string' &&
    rawWebAuthn.credentialIdBase64.length > 0 &&
    typeof rawWebAuthn.createdAt === 'number'
      ? {
          credentialIdBase64: rawWebAuthn.credentialIdBase64,
          createdAt: rawWebAuthn.createdAt,
        }
      : null;

  const authPolicy: PrivacyAuthPolicy = obj.authPolicy === 'grace-2m' ? 'grace-2m' : 'always';
  return { passwordHash, webAuthn, authPolicy };
}

function normalizePrivacyMasks(raw: unknown): Record<CanonicalUrl, PrivacyMaskEntry> {
  if (typeof raw !== 'object' || raw === null) {
    return {};
  }
  const result: Record<CanonicalUrl, PrivacyMaskEntry> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value !== 'object' || value === null) {
      continue;
    }
    const item = value as Record<string, unknown>;
    if (
      typeof item.aliasTitle !== 'string' ||
      typeof item.letter !== 'string' ||
      typeof item.color !== 'string'
    ) {
      continue;
    }
    result[key] = {
      canonicalUrl: key,
      aliasTitle: item.aliasTitle,
      letter: item.letter,
      color: item.color,
      createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
      updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : Date.now(),
    };
  }
  return result;
}

export async function getPrivacyConfig(): Promise<PrivacyConfig> {
  const res = await browser.storage.local.get(KEY_PRIVACY_CONFIG);
  return normalizePrivacyConfig(res[KEY_PRIVACY_CONFIG]);
}

async function savePrivacyConfig(config: PrivacyConfig): Promise<void> {
  await browser.storage.local.set({ [KEY_PRIVACY_CONFIG]: config });
}

export async function getPrivacyMasks(): Promise<Record<CanonicalUrl, PrivacyMaskEntry>> {
  const res = await browser.storage.local.get(KEY_PRIVACY_MASKS);
  return normalizePrivacyMasks(res[KEY_PRIVACY_MASKS]);
}

async function savePrivacyMasks(masks: Record<CanonicalUrl, PrivacyMaskEntry>): Promise<void> {
  await browser.storage.local.set({ [KEY_PRIVACY_MASKS]: masks });
}

export async function getPrivacyGraceUntil(): Promise<number> {
  const sessionStorage = browser.storage?.session;
  if (sessionStorage && typeof sessionStorage.get === 'function') {
    try {
      const res = await sessionStorage.get(KEY_PRIVACY_GRACE_UNTIL);
      const val = res[KEY_PRIVACY_GRACE_UNTIL];
      return typeof val === 'number' && Number.isFinite(val) ? val : 0;
    } catch {
      return memoryGraceUntil;
    }
  }
  return memoryGraceUntil;
}

export async function setPrivacyGraceUntil(untilMs: number): Promise<void> {
  memoryGraceUntil = untilMs;
  const sessionStorage = browser.storage?.session;
  if (sessionStorage && typeof sessionStorage.set === 'function') {
    try {
      await sessionStorage.set({ [KEY_PRIVACY_GRACE_UNTIL]: untilMs });
    } catch {
      // Fallback already stored in memoryGraceUntil
    }
  }
}

export async function clearPrivacyGrace(): Promise<void> {
  await setPrivacyGraceUntil(0);
}

export async function markPrivacyAuthenticated(): Promise<number> {
  const config = await getPrivacyConfig();
  if (config.authPolicy !== 'grace-2m') {
    await clearPrivacyGrace();
    return 0;
  }
  const until = Date.now() + PRIVACY_GRACE_WINDOW_MS;
  await setPrivacyGraceUntil(until);
  return until;
}

export async function isPrivacyGraceCurrentlyActive(): Promise<boolean> {
  const [config, until] = await Promise.all([getPrivacyConfig(), getPrivacyGraceUntil()]);
  return config.authPolicy === 'grace-2m' && until > Date.now();
}

export async function getPrivacyClientSummary(): Promise<PrivacyClientSummary> {
  const [config, masks, graceUntil] = await Promise.all([
    getPrivacyConfig(),
    getPrivacyMasks(),
    getPrivacyGraceUntil(),
  ]);
  return {
    configured: config.passwordHash !== null,
    webAuthnBound: config.webAuthn !== null,
    authPolicy: config.authPolicy,
    graceUntil: config.authPolicy === 'grace-2m' ? graceUntil : 0,
    masks,
  };
}

export function onPrivacyStateChanged(callback: () => void): () => void {
  const listener = (changes: Record<string, unknown>, areaName: string) => {
    if (
      (areaName === 'local' && (KEY_PRIVACY_CONFIG in changes || KEY_PRIVACY_MASKS in changes)) ||
      (areaName === 'session' && KEY_PRIVACY_GRACE_UNTIL in changes)
    ) {
      callback();
    }
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}

export function generateRandomPrivacyBadge(): { letter: string; color: string } {
  const rand = new Uint32Array(2);
  crypto.getRandomValues(rand);
  const letter = PRIVACY_LETTERS[(rand[0] ?? 0) % PRIVACY_LETTERS.length] ?? 'A';
  const color = PRIVACY_COLORS[(rand[1] ?? 0) % PRIVACY_COLORS.length] ?? '#334155';
  return { letter, color };
}

export function buildNextDefaultPrivacyAlias(
  existingMasks: Record<CanonicalUrl, PrivacyMaskEntry>,
  locale: LocaleMode,
): string {
  const isZh = resolveLocale(locale) === 'zh-CN';
  const prefix = isZh ? '收藏网址' : 'Saved Site ';
  const used = new Set(Object.values(existingMasks).map((m) => m.aliasTitle.trim()));
  let index = 1;
  while (used.has(`${prefix}${index}`)) {
    index += 1;
  }
  return `${prefix}${index}`;
}

export async function setupPrivacyPassword(
  password: string,
  authPolicy?: PrivacyAuthPolicy,
): Promise<PrivacyClientSummary> {
  const trimmed = password.trim();
  if (trimmed.length < 4) {
    throw new Error('Password must be at least 4 characters.');
  }
  const current = await getPrivacyConfig();
  const passwordHash = await createPasswordHash(trimmed);
  await savePrivacyConfig({
    ...current,
    passwordHash,
    ...(authPolicy ? { authPolicy } : {}),
  });
  return getPrivacyClientSummary();
}

export async function verifyPrivacyPassword(password: string): Promise<boolean> {
  const config = await getPrivacyConfig();
  if (!config.passwordHash) {
    return false;
  }
  const ok = await verifyPasswordAgainstHash(password.trim(), config.passwordHash);
  if (ok) {
    await markPrivacyAuthenticated();
  }
  return ok;
}

export async function changePrivacyPassword(
  currentPassword: string,
  nextPassword: string,
): Promise<boolean> {
  const config = await getPrivacyConfig();
  if (!config.passwordHash) {
    return false;
  }
  const valid = await verifyPasswordAgainstHash(currentPassword.trim(), config.passwordHash);
  if (!valid) {
    return false;
  }
  const trimmedNext = nextPassword.trim();
  if (trimmedNext.length < 4) {
    throw new Error('Password must be at least 4 characters.');
  }
  const passwordHash = await createPasswordHash(trimmedNext);
  await savePrivacyConfig({
    ...config,
    passwordHash,
  });
  await clearPrivacyGrace();
  return true;
}

export async function overwritePrivacyPasswordAfterPlatformAuth(
  nextPassword: string,
): Promise<PrivacyClientSummary> {
  const trimmedNext = nextPassword.trim();
  if (trimmedNext.length < 4) {
    throw new Error('Password must be at least 4 characters.');
  }
  const config = await getPrivacyConfig();
  const passwordHash = await createPasswordHash(trimmedNext);
  await savePrivacyConfig({
    ...config,
    passwordHash,
  });
  await clearPrivacyGrace();
  return getPrivacyClientSummary();
}

export async function updatePrivacyAuthPolicy(
  authPolicy: PrivacyAuthPolicy,
): Promise<PrivacyClientSummary> {
  const config = await getPrivacyConfig();
  await savePrivacyConfig({
    ...config,
    authPolicy,
  });
  if (authPolicy === 'always') {
    await clearPrivacyGrace();
  }
  return getPrivacyClientSummary();
}

export async function savePrivacyWebAuthnCredential(
  credentialIdBase64: string,
): Promise<PrivacyClientSummary> {
  const config = await getPrivacyConfig();
  await savePrivacyConfig({
    ...config,
    webAuthn: {
      credentialIdBase64,
      createdAt: Date.now(),
    },
  });
  return getPrivacyClientSummary();
}

export async function removePrivacyWebAuthnCredential(): Promise<PrivacyClientSummary> {
  const config = await getPrivacyConfig();
  await savePrivacyConfig({
    ...config,
    webAuthn: null,
  });
  return getPrivacyClientSummary();
}

export async function resetAllPrivacyAndMasks(): Promise<PrivacyClientSummary> {
  await savePrivacyConfig({
    passwordHash: null,
    webAuthn: null,
    authPolicy: 'always',
  });
  await savePrivacyMasks({});
  await clearPrivacyGrace();
  return getPrivacyClientSummary();
}

export async function maskBookmarkUrl(
  canonicalUrl: CanonicalUrl,
  locale: LocaleMode,
): Promise<{ readonly entry: PrivacyMaskEntry; readonly summary: PrivacyClientSummary }> {
  const masks = await getPrivacyMasks();
  const existing = masks[canonicalUrl];
  if (existing) {
    return {
      entry: existing,
      summary: await getPrivacyClientSummary(),
    };
  }
  const badge = generateRandomPrivacyBadge();
  const aliasTitle = buildNextDefaultPrivacyAlias(masks, locale);
  const now = Date.now();
  const entry: PrivacyMaskEntry = {
    canonicalUrl,
    aliasTitle,
    letter: badge.letter,
    color: badge.color,
    createdAt: now,
    updatedAt: now,
  };
  await savePrivacyMasks({
    ...masks,
    [canonicalUrl]: entry,
  });
  return {
    entry,
    summary: await getPrivacyClientSummary(),
  };
}

export async function renamePrivacyMaskAlias(
  canonicalUrl: CanonicalUrl,
  nextAlias: string,
): Promise<PrivacyClientSummary> {
  const masks = await getPrivacyMasks();
  const existing = masks[canonicalUrl];
  if (!existing) {
    return getPrivacyClientSummary();
  }
  const trimmed = nextAlias.trim();
  if (trimmed.length === 0) {
    return getPrivacyClientSummary();
  }
  await savePrivacyMasks({
    ...masks,
    [canonicalUrl]: {
      ...existing,
      aliasTitle: trimmed,
      updatedAt: Date.now(),
    },
  });
  return getPrivacyClientSummary();
}

export async function unmaskBookmarkUrl(
  canonicalUrl: CanonicalUrl,
): Promise<PrivacyClientSummary> {
  const masks = await getPrivacyMasks();
  if (canonicalUrl in masks) {
    const next = { ...masks };
    delete next[canonicalUrl];
    await savePrivacyMasks(next);
  }
  return getPrivacyClientSummary();
}

// --- WebAuthn Platform Authenticator (Windows Hello / macOS Touch ID) ---
// Must be invoked from an extension page (e.g. workbench.html or privacy-auth.html), never a webpage content script.

export async function isPlatformWebAuthnAvailable(): Promise<boolean> {
  if (
    typeof window === 'undefined' ||
    typeof navigator === 'undefined' ||
    typeof PublicKeyCredential === 'undefined' ||
    typeof navigator.credentials?.create !== 'function'
  ) {
    return false;
  }
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export async function registerPlatformWebAuthn(): Promise<string> {
  const challenge = new Uint8Array(new ArrayBuffer(32));
  crypto.getRandomValues(challenge);
  const userId = new Uint8Array(new ArrayBuffer(16));
  crypto.getRandomValues(userId);

  const credential = (await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: {
        name: 'Browser Smart Bookmark',
      },
      user: {
        id: userId,
        name: 'privacy-owner@local',
        displayName: 'Smart Bookmark Owner',
      },
      pubKeyCredParams: [
        { alg: -7, type: 'public-key' },
        { alg: -257, type: 'public-key' },
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'preferred',
      },
      timeout: 60_000,
      attestation: 'none',
    },
  })) as PublicKeyCredential | null;

  if (!credential) {
    throw new Error('Platform authentication was cancelled.');
  }
  const credentialIdBase64 = bytesToBase64(new Uint8Array(credential.rawId));
  await savePrivacyWebAuthnCredential(credentialIdBase64);
  return credentialIdBase64;
}

export async function verifyPlatformWebAuthn(): Promise<boolean> {
  const config = await getPrivacyConfig();
  if (!config.webAuthn) {
    return false;
  }
  const challenge = new Uint8Array(new ArrayBuffer(32));
  crypto.getRandomValues(challenge);
  const allowId = base64ToBytes(config.webAuthn.credentialIdBase64);

  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge,
      allowCredentials: [
        {
          id: allowId,
          type: 'public-key',
          transports: ['internal'],
        },
      ],
      userVerification: 'required',
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null;

  if (!assertion) {
    return false;
  }
  await markPrivacyAuthenticated();
  return true;
}
