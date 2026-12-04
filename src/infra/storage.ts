import { browser } from 'wxt/browser';
import {
  createDefaultByokStore,
  createDefaultProviderEntry,
  getDefaultProviderForLocale,
  getModelProviderPreset,
  isModelProviderId,
  MODEL_PROVIDER_IDS,
  resolveActiveByokCredentials,
} from '../domain/ai-providers';
import {
  DEFAULT_PREFERENCES,
  HOTZONE_HEIGHT_MAX,
  HOTZONE_HEIGHT_MIN,
  HOTZONE_WIDTH_MAX,
  HOTZONE_WIDTH_MIN,
  type ByokCredentials,
  type ByokStore,
  type LocaleMode,
  type ModelProviderId,
  type Preferences,
  type ProviderCredentialEntry,
} from '../domain/types';
import { resolveLocale } from '../i18n';

const KEY_PREFERENCES = 'bsb_preferences';
const KEY_BLOCKLIST = 'bsb_site_blocklist';
const KEY_CLIENT_ID = 'bsb_client_id';
const KEY_BYOK_SECRETS = 'bsb_byok_credentials_private';
const KEY_ONBOARDING_NATIVE_BAR = 'bsb_onboarding_native_bar_confirmed';

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, Math.round(value)));
}

function normalizePreferences(raw: Partial<Preferences>): Preferences {
  const merged = { ...DEFAULT_PREFERENCES, ...raw };
  return {
    ...merged,
    hotzoneHeightPx: clampInt(
      merged.hotzoneHeightPx,
      HOTZONE_HEIGHT_MIN,
      HOTZONE_HEIGHT_MAX,
      DEFAULT_PREFERENCES.hotzoneHeightPx,
    ),
    hotzoneWidthPercent: clampInt(
      merged.hotzoneWidthPercent,
      HOTZONE_WIDTH_MIN,
      HOTZONE_WIDTH_MAX,
      DEFAULT_PREFERENCES.hotzoneWidthPercent,
    ),
  };
}

export async function getPreferences(): Promise<Preferences> {
  const res = await browser.storage.local.get(KEY_PREFERENCES);
  const raw = res[KEY_PREFERENCES];
  if (typeof raw !== 'object' || raw === null) {
    return DEFAULT_PREFERENCES;
  }
  return normalizePreferences(raw as Partial<Preferences>);
}

export async function updatePreferences(patch: Partial<Preferences>): Promise<Preferences> {
  const current = await getPreferences();
  const next = normalizePreferences({ ...current, ...patch });
  await browser.storage.local.set({ [KEY_PREFERENCES]: next });
  return next;
}

export async function getSiteBlocklist(): Promise<string[]> {
  const res = await browser.storage.local.get(KEY_BLOCKLIST);
  const raw = res[KEY_BLOCKLIST];
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter((item): item is string => typeof item === 'string');
}

export async function setSiteBlocklist(domains: readonly string[]): Promise<string[]> {
  const normalized = Array.from(
    new Set(
      domains
        .map((d) => d.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, ''))
        .filter((d) => d.length > 0),
    ),
  ).sort();
  await browser.storage.local.set({ [KEY_BLOCKLIST]: normalized });
  return normalized;
}

export async function toggleBlockedDomain(domain: string): Promise<string[]> {
  const target = domain.trim().toLowerCase();
  const list = await getSiteBlocklist();
  const exists = list.includes(target);
  const next = exists ? list.filter((item) => item !== target) : [...list, target];
  return setSiteBlocklist(next);
}

let pendingClientIdPromise: Promise<string> | null = null;

export async function getOrCreateClientId(): Promise<string> {
  if (pendingClientIdPromise) {
    return pendingClientIdPromise;
  }
  pendingClientIdPromise = (async () => {
    const res = await browser.storage.local.get(KEY_CLIENT_ID);
    const existing = res[KEY_CLIENT_ID];
    if (typeof existing === 'string' && existing.length > 0) {
      return existing;
    }
    const created = crypto.randomUUID();
    await browser.storage.local.set({ [KEY_CLIENT_ID]: created });
    return created;
  })().finally(() => {
    pendingClientIdPromise = null;
  });
  return pendingClientIdPromise;
}

interface LegacyByokCredentials {
  readonly providerKind?: unknown;
  readonly baseUrl?: unknown;
  readonly apiKey?: unknown;
  readonly model?: unknown;
}

function detectLegacyProvider(providerKind: unknown, baseUrl: string): ModelProviderId {
  const lower = baseUrl.toLowerCase();
  if (providerKind === 'ollama' || /:\/\/(localhost|127\.0\.0\.1)(:11434)?\b/.test(lower)) {
    return 'ollama';
  }
  if (lower.includes('dashscope') || lower.includes('aliyuncs.com')) {
    return 'qwen';
  }
  if (lower.includes('volces.com') || lower.includes('volcengine')) {
    return 'doubao';
  }
  if (lower.includes('deepseek.com')) {
    return 'deepseek';
  }
  if (lower.includes('anthropic.com')) {
    return 'claude';
  }
  if (lower.includes('api.openai.com')) {
    return 'openai';
  }
  return 'custom';
}

function normalizeProviderEntry(id: ModelProviderId, raw: unknown): ProviderCredentialEntry {
  const defaults = createDefaultProviderEntry(id);
  if (typeof raw !== 'object' || raw === null) {
    return defaults;
  }
  const obj = raw as Record<string, unknown>;
  const baseUrl = typeof obj.baseUrl === 'string' ? obj.baseUrl.trim().replace(/\/+$/, '') : defaults.baseUrl;
  const apiKey = typeof obj.apiKey === 'string' ? obj.apiKey.trim() : defaults.apiKey;
  const model = typeof obj.model === 'string' ? obj.model.trim() : defaults.model;
  return {
    baseUrl: baseUrl.length > 0 ? baseUrl : defaults.baseUrl,
    apiKey,
    model: model.length > 0 ? model : defaults.model,
  };
}

function normalizeByokStore(raw: unknown, fallbackProvider: ModelProviderId): ByokStore {
  const base = createDefaultByokStore(fallbackProvider);
  if (typeof raw !== 'object' || raw === null) {
    return base;
  }

  const record = raw as Record<string, unknown>;
  if (typeof record.providers === 'object' && record.providers !== null) {
    const rawProviders = record.providers as Record<string, unknown>;
    const providers = { ...base.providers };
    for (const id of MODEL_PROVIDER_IDS) {
      providers[id] = normalizeProviderEntry(id, rawProviders[id]);
    }
    const activeProvider = isModelProviderId(record.activeProvider)
      ? record.activeProvider
      : fallbackProvider;
    return { activeProvider, providers };
  }

  // Migrate legacy single-slot credentials without losing user keys
  const legacy = record as LegacyByokCredentials;
  const legacyBaseUrl = typeof legacy.baseUrl === 'string' ? legacy.baseUrl.trim().replace(/\/+$/, '') : '';
  const legacyApiKey = typeof legacy.apiKey === 'string' ? legacy.apiKey.trim() : '';
  const legacyModel = typeof legacy.model === 'string' ? legacy.model.trim() : '';

  const isUntouchedLegacyDefault =
    legacy.providerKind !== 'ollama' &&
    legacyApiKey.length === 0 &&
    (legacyBaseUrl.length === 0 || legacyBaseUrl === 'https://api.openai.com/v1');
  if (isUntouchedLegacyDefault) {
    return base;
  }

  const migratedId = detectLegacyProvider(legacy.providerKind, legacyBaseUrl);
  const preset = getModelProviderPreset(migratedId);
  return {
    activeProvider: migratedId,
    providers: {
      ...base.providers,
      [migratedId]: {
        baseUrl: legacyBaseUrl || preset.defaultBaseUrl,
        apiKey: legacyApiKey,
        model: legacyModel || preset.defaultModel,
      },
    },
  };
}

/**
 * Isolated local-only storage for per-provider BYOK credentials (ADR-0004: never exported or synced).
 */
export async function getByokStore(locale: LocaleMode = 'auto'): Promise<ByokStore> {
  const fallbackProvider = getDefaultProviderForLocale(resolveLocale(locale));
  const res = await browser.storage.local.get(KEY_BYOK_SECRETS);
  return normalizeByokStore(res[KEY_BYOK_SECRETS], fallbackProvider);
}

export async function saveByokStore(store: ByokStore): Promise<ByokStore> {
  const normalized = normalizeByokStore(store, store.activeProvider);
  await browser.storage.local.set({ [KEY_BYOK_SECRETS]: normalized });
  return normalized;
}

export async function getActiveByokCredentials(locale: LocaleMode = 'auto'): Promise<ByokCredentials> {
  const store = await getByokStore(locale);
  return resolveActiveByokCredentials(store);
}

export async function getOnboardingNativeBarConfirmed(): Promise<boolean> {
  const res = await browser.storage.local.get(KEY_ONBOARDING_NATIVE_BAR);
  return res[KEY_ONBOARDING_NATIVE_BAR] === true;
}

export async function setOnboardingNativeBarConfirmed(confirmed: boolean): Promise<void> {
  await browser.storage.local.set({ [KEY_ONBOARDING_NATIVE_BAR]: confirmed });
}

export function onPreferencesOrBlocklistChanged(callback: () => void): () => void {
  const listener = (changes: Record<string, unknown>, areaName: string) => {
    if (areaName !== 'local') {
      return;
    }
    if (KEY_PREFERENCES in changes || KEY_BLOCKLIST in changes) {
      callback();
    }
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
