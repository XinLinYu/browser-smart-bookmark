import type {
  ByokCredentials,
  ByokStore,
  ModelProtocol,
  ModelProviderId,
  ProviderCredentialEntry,
  ResolvedLocale,
} from './types';

export interface ModelPresetOption {
  readonly id: string;
  readonly labelZh: string;
  readonly labelEn: string;
}

export interface ModelProviderPreset {
  readonly id: ModelProviderId;
  readonly group: 'featured' | 'advanced';
  readonly protocol: ModelProtocol;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly subtitleZh: string;
  readonly subtitleEn: string;
  readonly defaultBaseUrl: string;
  readonly defaultModel: string;
  readonly presetModels: readonly ModelPresetOption[];
  readonly apiKeyUrlZh: string | null;
  readonly apiKeyUrlEn: string | null;
  readonly apiKeyPlaceholder: string;
  readonly requiresApiKey: boolean;
  readonly baseUrlVisibleByDefault: boolean;
  readonly modelHintZh: string | null;
  readonly modelHintEn: string | null;
}

export const MODEL_PROVIDERS: readonly ModelProviderPreset[] = [
  {
    id: 'qwen',
    group: 'featured',
    protocol: 'openai-compatible',
    nameZh: 'Qwen（千问）',
    nameEn: 'Qwen',
    subtitleZh: '阿里云百炼',
    subtitleEn: 'Alibaba Cloud',
    defaultBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
    presetModels: [
      { id: 'qwen-plus', labelZh: 'qwen-plus（推荐）', labelEn: 'qwen-plus (Recommended)' },
      { id: 'qwen-flash', labelZh: 'qwen-flash（极速轻量）', labelEn: 'qwen-flash (Fast)' },
      { id: 'qwen-max', labelZh: 'qwen-max（旗舰）', labelEn: 'qwen-max (Flagship)' },
    ],
    apiKeyUrlZh: 'https://bailian.console.aliyun.com/',
    apiKeyUrlEn: 'https://bailian.console.alibabacloud.com/',
    apiKeyPlaceholder: 'sk-...',
    requiresApiKey: true,
    baseUrlVisibleByDefault: false,
    modelHintZh: null,
    modelHintEn: null,
  },
  {
    id: 'doubao',
    group: 'featured',
    protocol: 'openai-compatible',
    nameZh: 'Doubao（豆包）',
    nameEn: 'Doubao',
    subtitleZh: '火山方舟',
    subtitleEn: 'Volcengine Ark',
    defaultBaseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    defaultModel: 'doubao-seed-2-0-lite-260428',
    presetModels: [
      { id: 'doubao-seed-2-0-lite-260428', labelZh: 'doubao-seed-2-0-lite（推荐）', labelEn: 'doubao-seed-2-0-lite (Recommended)' },
      { id: 'doubao-seed-2-0-pro', labelZh: 'doubao-seed-2-0-pro（旗舰）', labelEn: 'doubao-seed-2-0-pro (Flagship)' },
      { id: 'doubao-1-5-pro-32k-250115', labelZh: 'doubao-1-5-pro-32k（经典）', labelEn: 'doubao-1-5-pro-32k (Classic)' },
    ],
    apiKeyUrlZh: 'https://console.volcengine.com/ark',
    apiKeyUrlEn: 'https://console.volcengine.com/ark',
    apiKeyPlaceholder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx',
    requiresApiKey: true,
    baseUrlVisibleByDefault: false,
    modelHintZh: '若使用自定义部署，也可在手动输入中直接填写火山方舟推理接入点 ID（以 ep- 开头）。',
    modelHintEn: 'Also accepts Volcengine Ark custom Endpoint IDs starting with ep-.',
  },
  {
    id: 'deepseek',
    group: 'featured',
    protocol: 'openai-compatible',
    nameZh: 'DeepSeek',
    nameEn: 'DeepSeek',
    subtitleZh: '深度求索',
    subtitleEn: 'DeepSeek',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-flash',
    presetModels: [
      { id: 'deepseek-flash', labelZh: 'deepseek-flash（推荐）', labelEn: 'deepseek-flash (Recommended)' },
      { id: 'deepseek-v4-pro', labelZh: 'deepseek-v4-pro（深度分析）', labelEn: 'deepseek-v4-pro (Pro)' },
    ],
    apiKeyUrlZh: 'https://platform.deepseek.com/api_keys',
    apiKeyUrlEn: 'https://platform.deepseek.com/api_keys',
    apiKeyPlaceholder: 'sk-...',
    requiresApiKey: true,
    baseUrlVisibleByDefault: false,
    modelHintZh: null,
    modelHintEn: null,
  },
  {
    id: 'openai',
    group: 'featured',
    protocol: 'openai-compatible',
    nameZh: 'OpenAI',
    nameEn: 'OpenAI',
    subtitleZh: 'GPT 系列',
    subtitleEn: 'GPT Series',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-6-luna',
    presetModels: [
      { id: 'gpt-6-luna', labelZh: 'gpt-6-luna（推荐）', labelEn: 'gpt-6-luna (Recommended)' },
      { id: 'gpt-6.2-sol', labelZh: 'gpt-6.2-sol（均衡）', labelEn: 'gpt-6.2-sol (Balanced)' },
      { id: 'gpt-6.2-astra', labelZh: 'gpt-6.2-astra（旗舰）', labelEn: 'gpt-6.2-astra (Flagship)' },
      { id: 'gpt-4o-mini', labelZh: 'gpt-4o-mini（经典轻量）', labelEn: 'gpt-4o-mini (Classic)' },
    ],
    apiKeyUrlZh: 'https://platform.openai.com/api-keys',
    apiKeyUrlEn: 'https://platform.openai.com/api-keys',
    apiKeyPlaceholder: 'sk-...',
    requiresApiKey: true,
    baseUrlVisibleByDefault: false,
    modelHintZh: null,
    modelHintEn: null,
  },
  {
    id: 'claude',
    group: 'featured',
    protocol: 'anthropic',
    nameZh: 'Claude',
    nameEn: 'Claude',
    subtitleZh: 'Anthropic 官方',
    subtitleEn: 'Anthropic',
    defaultBaseUrl: 'https://api.anthropic.com',
    defaultModel: 'claude-haiku-5-5',
    presetModels: [
      { id: 'claude-haiku-5-5', labelZh: 'claude-haiku-5-5（推荐）', labelEn: 'claude-haiku-5-5 (Recommended)' },
      { id: 'claude-sonnet-5-5', labelZh: 'claude-sonnet-5-5（均衡）', labelEn: 'claude-sonnet-5-5 (Balanced)' },
      { id: 'claude-opus-5-5', labelZh: 'claude-opus-5-5（旗舰）', labelEn: 'claude-opus-5-5 (Flagship)' },
    ],
    apiKeyUrlZh: 'https://platform.claude.com/settings/keys',
    apiKeyUrlEn: 'https://platform.claude.com/settings/keys',
    apiKeyPlaceholder: 'sk-ant-...',
    requiresApiKey: true,
    baseUrlVisibleByDefault: false,
    modelHintZh: null,
    modelHintEn: null,
  },
  {
    id: 'ollama',
    group: 'advanced',
    protocol: 'ollama',
    nameZh: '本地 Ollama',
    nameEn: 'Local Ollama',
    subtitleZh: '离线隐私运行',
    subtitleEn: 'Offline Local',
    defaultBaseUrl: 'http://localhost:11434',
    defaultModel: 'qwen2.5:7b',
    presetModels: [
      { id: 'qwen2.5:7b', labelZh: 'qwen2.5:7b（本地推荐）', labelEn: 'qwen2.5:7b (Recommended)' },
      { id: 'llama3.2:latest', labelZh: 'llama3.2:latest', labelEn: 'llama3.2:latest' },
    ],
    apiKeyUrlZh: 'https://ollama.com/',
    apiKeyUrlEn: 'https://ollama.com/',
    apiKeyPlaceholder: '',
    requiresApiKey: false,
    baseUrlVisibleByDefault: true,
    modelHintZh: null,
    modelHintEn: null,
  },
  {
    id: 'custom',
    group: 'advanced',
    protocol: 'openai-compatible',
    nameZh: '自定义服务',
    nameEn: 'Custom Service',
    subtitleZh: '中转站 / 兼容接口',
    subtitleEn: 'Relay / Compatible',
    defaultBaseUrl: '',
    defaultModel: '',
    presetModels: [],
    apiKeyUrlZh: null,
    apiKeyUrlEn: null,
    apiKeyPlaceholder: 'sk-...',
    requiresApiKey: true,
    baseUrlVisibleByDefault: true,
    modelHintZh: null,
    modelHintEn: null,
  },
];

export const MODEL_PROVIDER_IDS: readonly ModelProviderId[] = MODEL_PROVIDERS.map((p) => p.id);

const PROVIDER_MAP: ReadonlyMap<ModelProviderId, ModelProviderPreset> = new Map(
  MODEL_PROVIDERS.map((p) => [p.id, p]),
);

const FALLBACK_PRESET: ModelProviderPreset = MODEL_PROVIDERS[0] as ModelProviderPreset;

export function isModelProviderId(value: unknown): value is ModelProviderId {
  return typeof value === 'string' && PROVIDER_MAP.has(value as ModelProviderId);
}

export function getModelProviderPreset(id: ModelProviderId): ModelProviderPreset {
  return PROVIDER_MAP.get(id) ?? FALLBACK_PRESET;
}

export function getDefaultProviderForLocale(locale: ResolvedLocale): ModelProviderId {
  return locale === 'zh-CN' ? 'qwen' : 'openai';
}

export function createDefaultProviderEntry(id: ModelProviderId): ProviderCredentialEntry {
  const preset = getModelProviderPreset(id);
  return {
    baseUrl: preset.defaultBaseUrl,
    apiKey: '',
    model: preset.defaultModel,
  };
}

export function createDefaultByokStore(activeProvider: ModelProviderId = 'qwen'): ByokStore {
  return {
    activeProvider,
    providers: {
      qwen: createDefaultProviderEntry('qwen'),
      doubao: createDefaultProviderEntry('doubao'),
      deepseek: createDefaultProviderEntry('deepseek'),
      openai: createDefaultProviderEntry('openai'),
      claude: createDefaultProviderEntry('claude'),
      ollama: createDefaultProviderEntry('ollama'),
      custom: createDefaultProviderEntry('custom'),
    },
  };
}

export function resolveActiveByokCredentials(store: ByokStore): ByokCredentials {
  const preset = getModelProviderPreset(store.activeProvider);
  const entry = store.providers[store.activeProvider];
  return {
    providerId: preset.id,
    protocol: preset.protocol,
    baseUrl: entry.baseUrl.trim() || preset.defaultBaseUrl,
    apiKey: entry.apiKey.trim(),
    model: entry.model.trim() || preset.defaultModel,
  };
}

export function isByokConfigured(creds: ByokCredentials): boolean {
  if (!creds.baseUrl.trim() || !creds.model.trim()) {
    return false;
  }
  const preset = getModelProviderPreset(creds.providerId);
  if (preset.requiresApiKey && !creds.apiKey.trim()) {
    return false;
  }
  return true;
}

export function getProviderDisplayName(id: ModelProviderId, locale: ResolvedLocale): string {
  const preset = getModelProviderPreset(id);
  return locale === 'zh-CN' ? preset.nameZh : preset.nameEn;
}
