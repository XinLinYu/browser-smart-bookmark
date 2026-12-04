import { pinyin } from 'pinyin-pro';
import { getTotalVisits } from './stats';
import type { CanonicalUrl, FlatBookmarkEntry, PrivacyMaskEntry, UrlStats } from './types';

interface PinyinCacheEntry {
  readonly title: string;
  readonly full: string;
  readonly initials: string;
}

const pinyinCache = new Map<string, PinyinCacheEntry>();

function containsCjk(text: string): boolean {
  return /[\u3400-\u9fff]/.test(text);
}

function getPinyinForText(cacheKey: string, text: string): PinyinCacheEntry | null {
  if (!containsCjk(text)) {
    return null;
  }
  const cached = pinyinCache.get(cacheKey);
  if (cached && cached.title === text) {
    return cached;
  }

  const full = pinyin(text, { toneType: 'none', pattern: 'pinyin', type: 'string' })
    .replace(/\s+/g, '')
    .toLowerCase();
  const initials = pinyin(text, { toneType: 'none', pattern: 'first', type: 'string' })
    .replace(/\s+/g, '')
    .toLowerCase();

  const created: PinyinCacheEntry = { title: text, full, initials };
  pinyinCache.set(cacheKey, created);
  return created;
}

export interface SearchMatch {
  readonly entry: FlatBookmarkEntry;
  readonly score: number;
}

export function searchBookmarks(
  entries: readonly FlatBookmarkEntry[],
  rawQuery: string,
  statsMap: Record<CanonicalUrl, UrlStats>,
  limit: number = 200,
  privacyMasks?: Record<CanonicalUrl, PrivacyMaskEntry>,
): SearchMatch[] {
  const query = rawQuery.trim().toLowerCase();
  if (query.length === 0) {
    return [];
  }

  const tokens = query.split(/\s+/).filter((t) => t.length > 0);
  const matches: SearchMatch[] = [];

  for (const entry of entries) {
    const mask = privacyMasks?.[entry.bookmark.canonicalUrl];
    const searchableTitle = mask ? mask.aliasTitle : entry.bookmark.title;
    const titleLower = searchableTitle.toLowerCase();
    const urlLower = mask ? '' : entry.bookmark.url.toLowerCase();
    const folderLower = entry.folderLabel.toLowerCase();
    const titlePinyin = getPinyinForText(`t:${entry.bookmark.id}:${mask ? 'm' : 'n'}`, searchableTitle);
    const folderPinyin = getPinyinForText(`f:${entry.folderLabel}`, entry.folderLabel);

    let score = 0;
    let allMatched = true;

    for (const token of tokens) {
      if (titleLower.startsWith(token)) {
        score += 120;
        continue;
      }
      if (titleLower.includes(token)) {
        score += 90;
        continue;
      }
      if (titlePinyin && (titlePinyin.initials.includes(token) || titlePinyin.full.includes(token))) {
        score += 75;
        continue;
      }
      if (folderLower.includes(token) || (folderPinyin && (folderPinyin.initials.includes(token) || folderPinyin.full.includes(token)))) {
        score += 55;
        continue;
      }
      if (urlLower.length > 0 && urlLower.includes(token)) {
        score += 45;
        continue;
      }
      allMatched = false;
      break;
    }

    if (!allMatched) {
      continue;
    }

    const stats = statsMap[entry.bookmark.canonicalUrl];
    const visitBonus = Math.min(35, getTotalVisits(stats) * 1.5);
    matches.push({ entry, score: score + visitBonus });
  }

  matches.sort((a, b) => {
    const scoreDiff = b.score - a.score;
    if (scoreDiff !== 0) {
      return scoreDiff;
    }
    const statsA = statsMap[a.entry.bookmark.canonicalUrl];
    const statsB = statsMap[b.entry.bookmark.canonicalUrl];
    return (statsB?.lastVisitedAt ?? 0) - (statsA?.lastVisitedAt ?? 0);
  });

  return matches.slice(0, limit);
}
