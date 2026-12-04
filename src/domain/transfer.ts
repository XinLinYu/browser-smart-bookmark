import { toCanonicalUrl } from './canonical-url';
import { ROOT_SLOTS } from './types';
import type {
  BookmarkTreeNode,
  CanonicalUrl,
  ExportPayloadV1,
  ExportTreeNode,
  Preferences,
  RootSlot,
  RootTreeMap,
  UrlStats,
} from './types';

export function toExportNodes(nodes: readonly BookmarkTreeNode[]): ExportTreeNode[] {
  return nodes.map((node) => {
    if (node.kind === 'folder') {
      return {
        kind: 'folder',
        title: node.title,
        dateAdded: node.dateAdded,
        children: toExportNodes(node.children),
      };
    }
    return {
      kind: 'bookmark',
      title: node.title,
      url: node.url,
      dateAdded: node.dateAdded,
    };
  });
}

export interface BuildExportOptions {
  readonly includePreferences?: boolean;
  readonly preferences?: Preferences;
  readonly siteBlocklist?: readonly string[];
}

function getExportOwnLastVisitedAt(value: UrlStats): number | undefined {
  if (typeof value.ownLastVisitedAt === 'number') {
    return value.ownLastVisitedAt;
  }
  if (!value.appliedMergeIds || value.appliedMergeIds.length === 0) {
    return value.lastVisitedAt;
  }
  return undefined;
}

export function buildExportPayload(
  roots: RootTreeMap,
  statsMap: Record<CanonicalUrl, UrlStats>,
  options: BuildExportOptions = {},
): ExportPayloadV1 {
  const exportedRoots: Record<RootSlot, ExportTreeNode[]> = {
    toolbar: [],
    other: [],
    menu: [],
    mobile: [],
  };

  for (const slot of ROOT_SLOTS) {
    for (const folder of roots[slot]) {
      exportedRoots[slot].push(...toExportNodes(folder.children));
    }
  }

  const exportedStats: Record<CanonicalUrl, Omit<UrlStats, 'canonicalUrl'>> = {};
  for (const [key, value] of Object.entries(statsMap)) {
    const ownLastVisitedAt = getExportOwnLastVisitedAt(value);
    exportedStats[key] = {
      visitsByClient: { ...value.visitsByClient },
      lastVisitedAt: value.lastVisitedAt,
      ...(ownLastVisitedAt !== undefined ? { ownLastVisitedAt } : {}),
      updatedAt: value.updatedAt,
    };
  }

  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    roots: exportedRoots,
    urlStats: exportedStats,
    ...(options.includePreferences && options.preferences ? { preferences: options.preferences } : {}),
    ...(options.includePreferences && options.siteBlocklist ? { siteBlocklist: [...options.siteBlocklist] } : {}),
  };
}

const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
const NETWORK_SCHEMES = new Set(['http:', 'https:', 'ftp:', 'ws:', 'wss:']);
const BROWSER_HOST_SCHEMES = new Set([
  'chrome:',
  'edge:',
  'brave:',
  'vivaldi:',
  'opera:',
  'chrome-extension:',
  'moz-extension:',
]);

/**
 * Validates that a bookmark URL is well-formed and acceptable to browser bookmark APIs.
 */
export function isValidBookmarkUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0 || CONTROL_CHAR_RE.test(trimmed)) {
    return false;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  const protocol = parsed.protocol.toLowerCase();
  if (NETWORK_SCHEMES.has(protocol) || BROWSER_HOST_SCHEMES.has(protocol)) {
    return trimmed.slice(protocol.length).startsWith('//') && parsed.hostname.length > 0;
  }
  if (protocol === 'file:') {
    const rest = trimmed.slice(protocol.length);
    return rest.startsWith('///') || rest.replace(/^\/+/, '').length > 0;
  }
  return trimmed.slice(protocol.length).replace(/^\/\//, '').trim().length > 0;
}

export function assertValidExportPayloadUrls(payload: ExportPayloadV1): void {
  const walk = (nodes: readonly ExportTreeNode[], path: string): void => {
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      if (!node) {
        continue;
      }
      const itemPath = `${path}[${i}]`;
      if (node.kind === 'folder') {
        walk(node.children, `${itemPath}.children`);
        continue;
      }
      if (!isValidBookmarkUrl(node.url)) {
        throw new Error(`Invalid bookmark URL at ${itemPath}: "${node.url}".`);
      }
    }
  };

  for (const slot of ROOT_SLOTS) {
    walk(payload.roots[slot], `roots.${slot}`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseExportNodesStrict(raw: unknown, path: string): ExportTreeNode[] {
  if (!Array.isArray(raw)) {
    throw new Error(`Invalid bookmark JSON payload: ${path} must be an array.`);
  }

  const result: ExportTreeNode[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    const itemPath = `${path}[${i}]`;
    if (!isRecord(item)) {
      throw new Error(`Invalid bookmark JSON payload: ${itemPath} must be an object.`);
    }

    if (item.dateAdded !== undefined && (typeof item.dateAdded !== 'number' || !Number.isFinite(item.dateAdded))) {
      throw new Error(`Invalid bookmark JSON payload: ${itemPath}.dateAdded must be a finite number.`);
    }
    const dateAdded = typeof item.dateAdded === 'number' ? item.dateAdded : Date.now();

    if (item.kind === 'folder') {
      if (typeof item.title !== 'string') {
        throw new Error(`Invalid bookmark JSON payload: ${itemPath}.title must be a string.`);
      }
      result.push({
        kind: 'folder',
        title: item.title,
        dateAdded,
        children: parseExportNodesStrict(item.children, `${itemPath}.children`),
      });
      continue;
    }

    if (item.kind === 'bookmark') {
      if (typeof item.url !== 'string' || item.url.trim().length === 0) {
        throw new Error(`Invalid bookmark JSON payload: ${itemPath}.url must be a non-empty string.`);
      }
      if (item.title !== undefined && typeof item.title !== 'string') {
        throw new Error(`Invalid bookmark JSON payload: ${itemPath}.title must be a string.`);
      }
      const trimmedUrl = item.url.trim();
      if (!isValidBookmarkUrl(trimmedUrl)) {
        throw new Error(`Invalid bookmark JSON payload: ${itemPath}.url is not a valid URL ("${trimmedUrl}").`);
      }
      result.push({
        kind: 'bookmark',
        title: item.title && item.title.length > 0 ? item.title : trimmedUrl,
        url: trimmedUrl,
        dateAdded,
      });
      continue;
    }

    throw new Error(`Invalid bookmark JSON payload: ${itemPath}.kind must be "folder" or "bookmark".`);
  }
  return result;
}

function parseUrlStatsMapStrict(raw: unknown): Record<CanonicalUrl, Omit<UrlStats, 'canonicalUrl'>> {
  if (raw === undefined) {
    return {};
  }
  if (!isRecord(raw)) {
    throw new Error('Invalid bookmark JSON payload: urlStats must be an object.');
  }

  const result: Record<CanonicalUrl, Omit<UrlStats, 'canonicalUrl'>> = {};
  for (const [rawKey, entry] of Object.entries(raw)) {
    if (!isRecord(entry)) {
      throw new Error(`Invalid bookmark JSON payload: urlStats["${rawKey}"] must be an object.`);
    }
    const canonicalKey = toCanonicalUrl(rawKey);
    if (!canonicalKey) {
      continue;
    }

    if (entry.visitsByClient !== undefined && !isRecord(entry.visitsByClient)) {
      throw new Error(`Invalid bookmark JSON payload: urlStats["${rawKey}"].visitsByClient must be an object.`);
    }

    const visitsByClient: Record<string, number> = {};
    if (isRecord(entry.visitsByClient)) {
      for (const [clientId, count] of Object.entries(entry.visitsByClient)) {
        if (typeof count !== 'number' || !Number.isFinite(count) || count < 0) {
          throw new Error(
            `Invalid bookmark JSON payload: urlStats["${rawKey}"].visitsByClient["${clientId}"] must be a non-negative number.`,
          );
        }
        visitsByClient[clientId] = Math.floor(count);
      }
    }

    if (entry.lastVisitedAt !== undefined && (typeof entry.lastVisitedAt !== 'number' || !Number.isFinite(entry.lastVisitedAt))) {
      throw new Error(`Invalid bookmark JSON payload: urlStats["${rawKey}"].lastVisitedAt must be a finite number.`);
    }
    if (
      entry.ownLastVisitedAt !== undefined &&
      (typeof entry.ownLastVisitedAt !== 'number' || !Number.isFinite(entry.ownLastVisitedAt) || entry.ownLastVisitedAt < 0)
    ) {
      throw new Error(
        `Invalid bookmark JSON payload: urlStats["${rawKey}"].ownLastVisitedAt must be a non-negative finite number.`,
      );
    }
    if (entry.updatedAt !== undefined && (typeof entry.updatedAt !== 'number' || !Number.isFinite(entry.updatedAt))) {
      throw new Error(`Invalid bookmark JSON payload: urlStats["${rawKey}"].updatedAt must be a finite number.`);
    }

    const lastVisitedAt = typeof entry.lastVisitedAt === 'number' ? entry.lastVisitedAt : 0;
    const updatedAt = typeof entry.updatedAt === 'number' ? entry.updatedAt : lastVisitedAt;

    result[canonicalKey] = {
      visitsByClient,
      lastVisitedAt,
      ...(typeof entry.ownLastVisitedAt === 'number' ? { ownLastVisitedAt: entry.ownLastVisitedAt } : {}),
      updatedAt,
    };
  }
  return result;
}

/**
 * Single boundary validation for imported unified JSON v1 payloads.
 */
export function parseExportPayload(rawText: string): ExportPayloadV1 {
  const parsed: unknown = JSON.parse(rawText);
  if (!isRecord(parsed) || parsed.schemaVersion !== 1 || !isRecord(parsed.roots)) {
    throw new Error('Invalid bookmark JSON payload: expected schemaVersion 1 and roots object.');
  }

  const roots: Record<RootSlot, ExportTreeNode[]> = {
    toolbar: parseExportNodesStrict(parsed.roots.toolbar, 'roots.toolbar'),
    other: parseExportNodesStrict(parsed.roots.other, 'roots.other'),
    menu: parseExportNodesStrict(parsed.roots.menu, 'roots.menu'),
    mobile: parseExportNodesStrict(parsed.roots.mobile, 'roots.mobile'),
  };

  const urlStats = parseUrlStatsMapStrict(parsed.urlStats);
  if (parsed.preferences !== undefined && !isRecord(parsed.preferences)) {
    throw new Error('Invalid bookmark JSON payload: preferences must be an object.');
  }
  if (
    parsed.siteBlocklist !== undefined &&
    (!Array.isArray(parsed.siteBlocklist) || !parsed.siteBlocklist.every((item) => typeof item === 'string'))
  ) {
    throw new Error('Invalid bookmark JSON payload: siteBlocklist must be a string array.');
  }

  const exportedAt = typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString();
  const siteBlocklist = Array.isArray(parsed.siteBlocklist)
    ? parsed.siteBlocklist.map((d) => d.trim()).filter((d) => d.length > 0)
    : undefined;

  return {
    schemaVersion: 1,
    exportedAt,
    roots,
    urlStats,
    ...(isRecord(parsed.preferences) ? { preferences: parsed.preferences as unknown as Preferences } : {}),
    ...(siteBlocklist ? { siteBlocklist } : {}),
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function unescapeHtml(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function renderNetscapeNodes(nodes: readonly BookmarkTreeNode[], indent: string): string {
  const lines: string[] = [];
  for (const node of nodes) {
    const addDateSec = Math.floor(node.dateAdded / 1000);
    if (node.kind === 'folder') {
      lines.push(`${indent}<DT><H3 ADD_DATE="${addDateSec}">${escapeHtml(node.title)}</H3>`);
      lines.push(`${indent}<DL><p>`);
      lines.push(renderNetscapeNodes(node.children, `${indent}    `));
      lines.push(`${indent}</DL><p>`);
      continue;
    }
    lines.push(`${indent}<DT><A HREF="${escapeHtml(node.url)}" ADD_DATE="${addDateSec}">${escapeHtml(node.title)}</A>`);
  }
  return lines.join('\n');
}

export function exportToNetscapeHtml(roots: RootTreeMap): string {
  const sections: string[] = [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>Bookmarks</TITLE>',
    '<H1>Bookmarks</H1>',
    '<DL><p>',
  ];

  const toolbarChildren = roots.toolbar.flatMap((folder) => folder.children);
  if (toolbarChildren.length > 0) {
    const primaryToolbar = roots.toolbar[0];
    const ts = Math.floor((primaryToolbar?.dateAdded ?? Date.now()) / 1000);
    const title = primaryToolbar?.title || 'Bookmarks Bar';
    sections.push(`    <DT><H3 ADD_DATE="${ts}" PERSONAL_TOOLBAR_FOLDER="true">${escapeHtml(title)}</H3>`);
    sections.push('    <DL><p>');
    sections.push(renderNetscapeNodes(toolbarChildren, '        '));
    sections.push('    </DL><p>');
  }

  for (const slot of ['menu', 'other', 'mobile'] as const) {
    const slotChildren = roots[slot].flatMap((folder) => folder.children);
    if (slotChildren.length === 0) {
      continue;
    }
    const primaryRoot = roots[slot][0];
    const ts = Math.floor((primaryRoot?.dateAdded ?? Date.now()) / 1000);
    const title = primaryRoot?.title || slot;
    sections.push(`    <DT><H3 ADD_DATE="${ts}">${escapeHtml(title)}</H3>`);
    sections.push('    <DL><p>');
    sections.push(renderNetscapeNodes(slotChildren, '        '));
    sections.push('    </DL><p>');
  }

  sections.push('</DL><p>');
  return sections.join('\n');
}

function readAttr(attrs: string, name: string): string | null {
  const regex = new RegExp(`${name}\\s*=\\s*"([^"]*)"`, 'i');
  const match = regex.exec(attrs);
  return match?.[1] ?? null;
}

interface MutableFolder {
  kind: 'folder';
  title: string;
  dateAdded: number;
  isToolbar: boolean;
  children: (MutableFolder | { kind: 'bookmark'; title: string; url: string; dateAdded: number })[];
}

const NETSCAPE_DOCTYPE_RE = /<!doctype\s+netscape-bookmark-file-1\b/i;
const NETSCAPE_DL_RE = /<dl\b/i;

/**
 * Pure synchronous Netscape HTML bookmark parser with strict format signature check
 * so arbitrary webpage HTML is rejected at the preview boundary.
 */
export function parseNetscapeHtml(rawHtml: string): ExportPayloadV1 {
  if (!NETSCAPE_DOCTYPE_RE.test(rawHtml) || !NETSCAPE_DL_RE.test(rawHtml)) {
    throw new Error('Invalid Netscape bookmark HTML: expected NETSCAPE-Bookmark-file-1 header and <DL> list.');
  }

  const tokenRegex = /<(\/?)(dl|h3|a)\b([^>]*)>([^<]*)/gi;
  const syntheticRoot: MutableFolder = {
    kind: 'folder',
    title: '',
    dateAdded: Date.now(),
    isToolbar: false,
    children: [],
  };

  const stack: MutableFolder[] = [syntheticRoot];
  let pendingFolder: MutableFolder | null = null;

  let match = tokenRegex.exec(rawHtml);
  while (match !== null) {
    const isClosing = match[1] === '/';
    const tag = (match[2] ?? '').toLowerCase();
    const attrs = match[3] ?? '';
    const innerText = unescapeHtml((match[4] ?? '').trim());
    const current = stack[stack.length - 1] ?? syntheticRoot;

    if (tag === 'h3' && !isClosing) {
      const addDateRaw = readAttr(attrs, 'ADD_DATE');
      const addDateSec = addDateRaw ? Number.parseInt(addDateRaw, 10) : Number.NaN;
      const folder: MutableFolder = {
        kind: 'folder',
        title: innerText || 'Untitled Folder',
        dateAdded: Number.isFinite(addDateSec) ? addDateSec * 1000 : Date.now(),
        isToolbar: readAttr(attrs, 'PERSONAL_TOOLBAR_FOLDER')?.toLowerCase() === 'true',
        children: [],
      };
      current.children.push(folder);
      pendingFolder = folder;
    }

    if (tag === 'dl' && !isClosing && pendingFolder) {
      stack.push(pendingFolder);
      pendingFolder = null;
    }

    if (tag === 'dl' && isClosing && stack.length > 1) {
      stack.pop();
      pendingFolder = null;
    }

    if (tag === 'a' && !isClosing) {
      const href = readAttr(attrs, 'HREF');
      const unescapedHref = href !== null ? unescapeHtml(href.trim()) : '';
      if (!isValidBookmarkUrl(unescapedHref)) {
        throw new Error(`Invalid Netscape bookmark HTML: invalid bookmark URL "${unescapedHref}".`);
      }
      const addDateRaw = readAttr(attrs, 'ADD_DATE');
      const addDateSec = addDateRaw ? Number.parseInt(addDateRaw, 10) : Number.NaN;
      current.children.push({
        kind: 'bookmark',
        title: innerText || unescapedHref,
        url: unescapedHref,
        dateAdded: Number.isFinite(addDateSec) ? addDateSec * 1000 : Date.now(),
      });
      pendingFolder = null;
    }

    match = tokenRegex.exec(rawHtml);
  }

  const stripMeta = (nodes: MutableFolder['children']): ExportTreeNode[] =>
    nodes.map((node) => {
      if (node.kind === 'folder') {
        return {
          kind: 'folder',
          title: node.title,
          dateAdded: node.dateAdded,
          children: stripMeta(node.children),
        };
      }
      return node;
    });

  const toolbarNodes: ExportTreeNode[] = [];
  const otherNodes: ExportTreeNode[] = [];

  for (const child of syntheticRoot.children) {
    if (child.kind === 'folder' && child.isToolbar) {
      toolbarNodes.push(...stripMeta(child.children));
      continue;
    }
    if (child.kind === 'folder') {
      otherNodes.push({
        kind: 'folder',
        title: child.title,
        dateAdded: child.dateAdded,
        children: stripMeta(child.children),
      });
      continue;
    }
    otherNodes.push(child);
  }

  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    roots: {
      toolbar: toolbarNodes,
      other: otherNodes,
      menu: [],
      mobile: [],
    },
    urlStats: {},
  };
}

export function countExportNodes(payload: ExportPayloadV1): { bookmarks: number; folders: number } {
  let bookmarks = 0;
  let folders = 0;
  const walk = (nodes: readonly ExportTreeNode[]): void => {
    for (const node of nodes) {
      if (node.kind === 'folder') {
        folders += 1;
        walk(node.children);
        continue;
      }
      bookmarks += 1;
    }
  };

  for (const slot of ROOT_SLOTS) {
    walk(payload.roots[slot]);
  }
  return { bookmarks, folders };
}

export function countExportBookmarks(payload: ExportPayloadV1): number {
  return countExportNodes(payload).bookmarks;
}
