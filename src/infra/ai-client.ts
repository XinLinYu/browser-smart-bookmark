import { isByokConfigured } from '../domain/ai-providers';
import type {
  AiStreamDelta,
  ByokCredentials,
  FlatBookmarkEntry,
  SemanticDuplicateGroup,
} from '../domain/types';

export class OllamaCorsError extends Error {
  constructor() {
    super('Ollama rejected extension origin with 403 Forbidden. Configure OLLAMA_ORIGINS and restart Ollama.');
    this.name = 'OllamaCorsError';
  }
}

export interface AiRequestOptions {
  readonly signal?: AbortSignal;
  readonly onStreamDelta?: (delta: AiStreamDelta) => void;
}

function buildOpenAiEndpointUrl(creds: ByokCredentials): string {
  const base = creds.baseUrl.replace(/\/+$/, '');
  if (creds.protocol === 'ollama') {
    const root = base.replace(/\/v1$/, '');
    return `${root}/v1/chat/completions`;
  }
  if (base.endsWith('/chat/completions')) {
    return base;
  }
  return `${base}/chat/completions`;
}

function buildAnthropicEndpointUrl(baseUrl: string): string {
  const base = baseUrl.replace(/\/+$/, '');
  if (base.endsWith('/v1/messages')) {
    return base;
  }
  if (base.endsWith('/v1')) {
    return `${base}/messages`;
  }
  return `${base}/v1/messages`;
}

function isLocalOllamaUrl(baseUrl: string): boolean {
  return /:\/\/(localhost|127\.0\.0\.1)(:11434)?/i.test(baseUrl);
}

async function consumeSseLines(
  body: ReadableStream<Uint8Array>,
  onDataLine: (data: string) => void,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) {
          continue;
        }
        const data = line.slice(5).trim();
        if (data.length === 0 || data === '[DONE]') {
          continue;
        }
        onDataLine(data);
      }
    }

    const tail = buffer.trim();
    if (tail.startsWith('data:')) {
      const data = tail.slice(5).trim();
      if (data.length > 0 && data !== '[DONE]') {
        onDataLine(data);
      }
    }
  } finally {
    reader.releaseLock();
  }
}

async function readOpenAiStream(
  response: Response,
  onStreamDelta?: (delta: AiStreamDelta) => void,
): Promise<string> {
  if (!response.body) {
    throw new Error('LLM stream body is unavailable.');
  }

  let content = '';
  await consumeSseLines(response.body, (data) => {
    let chunk: {
      choices?: {
        delta?: {
          content?: string | null;
          reasoning_content?: string | null;
          reasoning?: string | null;
        };
      }[];
    };
    try {
      chunk = JSON.parse(data) as typeof chunk;
    } catch {
      return;
    }
    const delta = chunk.choices?.[0]?.delta;
    if (!delta) {
      return;
    }
    const thinking = delta.reasoning_content ?? delta.reasoning;
    if (typeof thinking === 'string' && thinking.length > 0) {
      onStreamDelta?.({ kind: 'thinking', text: thinking });
    }
    if (typeof delta.content === 'string' && delta.content.length > 0) {
      content += delta.content;
      onStreamDelta?.({ kind: 'content', text: delta.content });
    }
  });

  if (content.trim().length === 0) {
    throw new Error('LLM returned empty content.');
  }
  return content;
}

async function readAnthropicStream(
  response: Response,
  onStreamDelta?: (delta: AiStreamDelta) => void,
): Promise<string> {
  if (!response.body) {
    throw new Error('Claude stream body is unavailable.');
  }

  let content = '';
  await consumeSseLines(response.body, (data) => {
    let event: {
      type?: string;
      delta?: {
        type?: string;
        text?: string;
        thinking?: string;
      };
    };
    try {
      event = JSON.parse(data) as typeof event;
    } catch {
      return;
    }
    if (event.type !== 'content_block_delta' || !event.delta) {
      return;
    }
    if (event.delta.type === 'thinking_delta' && typeof event.delta.thinking === 'string' && event.delta.thinking.length > 0) {
      onStreamDelta?.({ kind: 'thinking', text: event.delta.thinking });
      return;
    }
    if (event.delta.type === 'text_delta' && typeof event.delta.text === 'string' && event.delta.text.length > 0) {
      content += event.delta.text;
      onStreamDelta?.({ kind: 'content', text: event.delta.text });
    }
  });

  if (content.trim().length === 0) {
    throw new Error('LLM returned empty content.');
  }
  return content;
}

function parseAnthropicJsonResponse(
  json: { content?: { type?: string; text?: string; thinking?: string }[] },
  onStreamDelta?: (delta: AiStreamDelta) => void,
): string {
  const thinking = json.content
    ?.filter((block) => block.type === 'thinking' && typeof block.thinking === 'string')
    .map((block) => block.thinking ?? '')
    .join('')
    .trim();
  if (thinking) {
    onStreamDelta?.({ kind: 'thinking', text: thinking });
  }

  const content = json.content
    ?.filter((block) => block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text ?? '')
    .join('')
    .trim();

  if (!content) {
    throw new Error('LLM returned empty content.');
  }
  onStreamDelta?.({ kind: 'content', text: content });
  return content;
}

function parseOpenAiJsonResponse(
  json: {
    choices?: {
      message?: {
        content?: string;
        reasoning_content?: string;
        reasoning?: string;
      };
    }[];
  },
  onStreamDelta?: (delta: AiStreamDelta) => void,
): string {
  const message = json.choices?.[0]?.message;
  const thinking = message?.reasoning_content ?? message?.reasoning;
  if (typeof thinking === 'string' && thinking.trim().length > 0) {
    onStreamDelta?.({ kind: 'thinking', text: thinking });
  }
  const content = message?.content;
  if (typeof content !== 'string' || content.trim().length === 0) {
    throw new Error('LLM returned empty content.');
  }
  onStreamDelta?.({ kind: 'content', text: content });
  return content;
}

async function callAnthropicMessages(
  creds: ByokCredentials,
  systemPrompt: string,
  userPrompt: string,
  maxTokens: number,
  options: AiRequestOptions,
  allowStream: boolean,
): Promise<string> {
  const endpoint = buildAnthropicEndpointUrl(creds.baseUrl);
  const useStream = allowStream && Boolean(options.onStreamDelta);

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': creds.apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    signal: options.signal,
    body: JSON.stringify({
      model: creds.model,
      max_tokens: maxTokens,
      temperature: 0.2,
      stream: useStream,
      system: systemPrompt,
      messages: [{ role: 'user', content: userPrompt }],
    }),
  });

  if (!response.ok) {
    if (useStream && (response.status === 400 || response.status === 422 || response.status === 501)) {
      return callAnthropicMessages(creds, systemPrompt, userPrompt, maxTokens, options, false);
    }
    const bodyText = await response.text().catch(() => '');
    throw new Error(`Claude API error (${response.status}): ${bodyText.slice(0, 200)}`);
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (useStream && contentType.includes('text/event-stream')) {
    return readAnthropicStream(response, options.onStreamDelta);
  }

  const json = (await response.json()) as {
    content?: { type?: string; text?: string; thinking?: string }[];
  };
  return parseAnthropicJsonResponse(json, options.onStreamDelta);
}

async function callOpenAiCompatible(
  creds: ByokCredentials,
  systemPrompt: string,
  userPrompt: string,
  options: AiRequestOptions,
  allowStream: boolean,
): Promise<string> {
  const endpoint = buildOpenAiEndpointUrl(creds);
  const useStream = allowStream && Boolean(options.onStreamDelta);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (creds.apiKey.length > 0) {
    headers.Authorization = `Bearer ${creds.apiKey}`;
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers,
    signal: options.signal,
    body: JSON.stringify({
      model: creds.model,
      temperature: 0.2,
      stream: useStream,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });

  if (response.status === 403 && (creds.protocol === 'ollama' || isLocalOllamaUrl(creds.baseUrl))) {
    throw new OllamaCorsError();
  }

  if (!response.ok) {
    if (useStream && (response.status === 400 || response.status === 422 || response.status === 501)) {
      return callOpenAiCompatible(creds, systemPrompt, userPrompt, options, false);
    }
    const bodyText = await response.text().catch(() => '');
    throw new Error(`LLM API error (${response.status}): ${bodyText.slice(0, 200)}`);
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (useStream && contentType.includes('text/event-stream')) {
    return readOpenAiStream(response, options.onStreamDelta);
  }

  const json = (await response.json()) as {
    choices?: { message?: { content?: string; reasoning_content?: string; reasoning?: string } }[];
  };
  return parseOpenAiJsonResponse(json, options.onStreamDelta);
}

async function callChatCompletion(
  creds: ByokCredentials,
  systemPrompt: string,
  userPrompt: string,
  options: AiRequestOptions = {},
  maxTokens = 4096,
): Promise<string> {
  if (creds.protocol === 'anthropic') {
    return callAnthropicMessages(creds, systemPrompt, userPrompt, maxTokens, options, true);
  }
  return callOpenAiCompatible(creds, systemPrompt, userPrompt, options, true);
}

function extractJsonObject(raw: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
  const candidate = fenced?.[1]?.trim() ?? raw.trim();
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  const slice = firstBrace >= 0 && lastBrace > firstBrace ? candidate.slice(firstBrace, lastBrace + 1) : candidate;
  return JSON.parse(slice);
}

export async function testByokConnection(creds: ByokCredentials, signal?: AbortSignal): Promise<void> {
  if (!isByokConfigured(creds)) {
    throw new Error('Please enter your API Key, service URL, and model name first.');
  }
  await callChatCompletion(
    creds,
    'Reply with strictly {"ok":true}.',
    'ping',
    { signal: signal ?? AbortSignal.timeout(15000) },
    64,
  );
}

/**
 * Privacy-first BYOK semantic dedup: sends ONLY id, title, url, and folder label.
 */
export async function requestSemanticDedupBatch(
  creds: ByokCredentials,
  entries: readonly FlatBookmarkEntry[],
  locale: 'zh-CN' | 'en',
  options: AiRequestOptions = {},
): Promise<SemanticDuplicateGroup[]> {
  const minimalItems = entries.map((e) => ({
    id: e.bookmark.id,
    title: e.bookmark.title,
    url: e.bookmark.url,
    folder: e.folderLabel,
  }));

  const validIds = new Set(entries.map((e) => e.bookmark.id));
  const langRule = locale === 'zh-CN' ? 'Write reasons in concise Chinese.' : 'Write reasons in concise English.';

  const systemPrompt = [
    'You analyze browser bookmarks to identify SEMANTIC duplicates (different URLs serving the same tool, documentation topic, or redundant resource).',
    'Only group bookmarks that are genuinely redundant. Do not group merely related items.',
    langRule,
    'Respond ONLY with valid JSON: {"groups":[{"reason":"...","bookmarkIds":["id1","id2"],"recommendedKeepId":"id1"}]}',
  ].join(' ');

  const raw = await callChatCompletion(
    creds,
    systemPrompt,
    JSON.stringify({ bookmarks: minimalItems }),
    options,
  );
  const parsed = extractJsonObject(raw) as { groups?: unknown[] };
  if (!Array.isArray(parsed.groups)) {
    return [];
  }

  const out: SemanticDuplicateGroup[] = [];
  for (let i = 0; i < parsed.groups.length; i += 1) {
    const item = parsed.groups[i] as Record<string, unknown> | null;
    if (!item || typeof item !== 'object') {
      continue;
    }
    const ids = Array.isArray(item.bookmarkIds)
      ? Array.from(new Set(item.bookmarkIds.filter((id): id is string => typeof id === 'string' && validIds.has(id))))
      : [];
    if (ids.length < 2) {
      continue;
    }
    const keepId =
      typeof item.recommendedKeepId === 'string' && ids.includes(item.recommendedKeepId)
        ? item.recommendedKeepId
        : (ids[0] ?? '');
    const reason =
      typeof item.reason === 'string' && item.reason.trim().length > 0 ? item.reason.trim() : 'Semantic overlap';
    out.push({
      groupId: `${keepId}-${ids.join('_')}`,
      reason,
      bookmarkIds: ids,
      recommendedKeepId: keepId,
    });
  }
  return out;
}

export interface RawRecommendationCandidate {
  readonly title: string;
  readonly url: string;
  readonly reason: string;
}

export interface RecommendationRequestInput {
  readonly folderName: string;
  readonly folderEntries: readonly FlatBookmarkEntry[];
  readonly focusedEntries: readonly FlatBookmarkEntry[];
  readonly excludeUrls: readonly string[];
}

export async function requestSimilarRecommendations(
  creds: ByokCredentials,
  input: RecommendationRequestInput,
  locale: 'zh-CN' | 'en',
  options: AiRequestOptions = {},
): Promise<RawRecommendationCandidate[]> {
  const sample = input.folderEntries.slice(0, 60).map((e) => ({
    title: e.bookmark.title,
    url: e.bookmark.url,
  }));
  const focused = input.focusedEntries.slice(0, 12).map((e) => ({
    title: e.bookmark.title,
    url: e.bookmark.url,
  }));
  const excluded = input.excludeUrls.slice(0, 60);

  const langRule = locale === 'zh-CN' ? 'Write reasons in concise Chinese.' : 'Write reasons in concise English.';
  const focusRule =
    focused.length > 0
      ? 'Prioritize close alternatives, direct peers, and complementary tools specifically matching the focusedBookmarks list within this folder context.'
      : 'Recommend high-signal, real, active websites complementary to the overall theme of this bookmark folder.';

  const systemPrompt = [
    focusRule,
    'Do not repeat any URL already in bookmarks or excludeUrls. Recommend 6 well-known, real, reachable HTTPS root or official documentation URLs.',
    langRule,
    'Respond ONLY with valid JSON: {"recommendations":[{"title":"...","url":"https://...","reason":"..."}]}',
  ].join(' ');

  const payload =
    focused.length > 0
      ? {
          folder: input.folderName,
          focusedBookmarks: focused,
          folderContextBookmarks: sample.slice(0, 30),
          excludeUrls: excluded,
        }
      : {
          folder: input.folderName,
          bookmarks: sample,
          excludeUrls: excluded,
        };

  const raw = await callChatCompletion(creds, systemPrompt, JSON.stringify(payload), options);
  const parsed = extractJsonObject(raw) as { recommendations?: unknown[] };
  if (!Array.isArray(parsed.recommendations)) {
    return [];
  }

  const out: RawRecommendationCandidate[] = [];
  for (const item of parsed.recommendations) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const rec = item as Record<string, unknown>;
    if (typeof rec.title !== 'string' || typeof rec.url !== 'string' || !/^https?:\/\//i.test(rec.url.trim())) {
      continue;
    }
    out.push({
      title: rec.title.trim(),
      url: rec.url.trim(),
      reason: typeof rec.reason === 'string' ? rec.reason.trim() : '',
    });
  }
  return out;
}
