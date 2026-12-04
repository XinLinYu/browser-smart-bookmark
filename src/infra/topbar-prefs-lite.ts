import { browser } from 'wxt/browser';
import {
  DEFAULT_PREFERENCES,
  HOTZONE_HEIGHT_MAX,
  HOTZONE_HEIGHT_MIN,
  HOTZONE_WIDTH_MAX,
  HOTZONE_WIDTH_MIN,
  type Preferences,
} from '../domain/types';

const KEY_PREFERENCES = 'bsb_preferences';
const KEY_BLOCKLIST = 'bsb_site_blocklist';

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, Math.round(value)));
}

export async function getTopBarHotzoneConfig(): Promise<{
  readonly preferences: Preferences;
  readonly blocklist: readonly string[];
}> {
  const res = await browser.storage.local.get([KEY_PREFERENCES, KEY_BLOCKLIST]);
  const rawPrefs = res[KEY_PREFERENCES];
  const merged =
    typeof rawPrefs === 'object' && rawPrefs !== null
      ? { ...DEFAULT_PREFERENCES, ...(rawPrefs as Partial<Preferences>) }
      : DEFAULT_PREFERENCES;

  const preferences: Preferences = {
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

  const rawBlocklist = res[KEY_BLOCKLIST];
  const blocklist = Array.isArray(rawBlocklist)
    ? rawBlocklist.filter((item): item is string => typeof item === 'string')
    : [];

  return { preferences, blocklist };
}

export function onTopBarHotzoneConfigChanged(callback: () => void): () => void {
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
