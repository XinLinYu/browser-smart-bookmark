import {
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Loader2,
  Plus,
  RotateCcw,
  Shield,
  ShieldOff,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  getModelProviderPreset,
  getProviderDisplayName,
  isByokConfigured,
  MODEL_PROVIDERS,
  resolveActiveByokCredentials,
  type ModelProviderPreset,
} from '../../domain/ai-providers';
import {
  HOTZONE_HEIGHT_MAX,
  HOTZONE_HEIGHT_MIN,
  HOTZONE_WIDTH_MAX,
  HOTZONE_WIDTH_MIN,
  type ByokStore,
  type ModelProviderId,
  type Preferences,
  type PrivacyAuthPolicy,
  type PrivacyClientSummary,
  type ProviderCredentialEntry,
} from '../../domain/types';
import { getDict, resolveLocale } from '../../i18n';
import { OllamaCorsError, testByokConnection } from '../../infra/ai-client';
import {
  changePrivacyPassword,
  getPrivacyClientSummary,
  isPlatformWebAuthnAvailable,
  overwritePrivacyPasswordAfterPlatformAuth,
  registerPlatformWebAuthn,
  removePrivacyWebAuthnCredential,
  resetAllPrivacyAndMasks,
  setupPrivacyPassword,
  updatePrivacyAuthPolicy,
  verifyPlatformWebAuthn,
} from '../../infra/privacy';
import { saveByokStore, setSiteBlocklist } from '../../infra/storage';
import { ProviderLogo } from '../ProviderLogo';
import { Collapse, Presence, usePresence, useRetainedValue } from '../motion/Presence';

interface SettingsViewProps {
  readonly preferences: Preferences;
  readonly byokStore: ByokStore;
  readonly siteBlocklist: readonly string[];
  readonly privacy: PrivacyClientSummary;
  readonly isFirefox: boolean;
  readonly onUpdatePreferences: (patch: Partial<Preferences>) => Promise<void>;
  readonly onByokStoreSaved: (store: ByokStore) => void;
  readonly onBlocklistSaved: (domains: string[]) => void;
  readonly onPrivacyChanged: (next: PrivacyClientSummary) => void;
  readonly onOpenWelcome: () => void;
}

const CUSTOM_MODEL_SENTINEL = '__custom__';

const FEATURED_PROVIDERS = MODEL_PROVIDERS.filter((p) => p.group === 'featured');
const ADVANCED_PROVIDERS = MODEL_PROVIDERS.filter((p) => p.group === 'advanced');

function isPresetModel(preset: ModelProviderPreset, model: string): boolean {
  return preset.presetModels.some((item) => item.id === model);
}

export function SettingsView({
  preferences,
  byokStore,
  siteBlocklist,
  privacy,
  isFirefox,
  onUpdatePreferences,
  onByokStoreSaved,
  onBlocklistSaved,
  onPrivacyChanged,
  onOpenWelcome,
}: SettingsViewProps) {
  const dict = getDict(preferences.locale);
  const resolvedLocale = resolveLocale(preferences.locale);
  const isZh = resolvedLocale === 'zh-CN';

  const [draftStore, setDraftStore] = useState<ByokStore>(byokStore);
  const [customModelMode, setCustomModelMode] = useState<boolean>(() => {
    const preset = getModelProviderPreset(byokStore.activeProvider);
    const currentModel = byokStore.providers[byokStore.activeProvider].model;
    return preset.presetModels.length === 0 || (currentModel.length > 0 && !isPresetModel(preset, currentModel));
  });
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testOk, setTestOk] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);
  const [ollamaCors, setOllamaCors] = useState(false);
  const testErrorPresence = usePresence(Boolean(testError), 150);
  const retainedTestError = useRetainedValue(testError, testErrorPresence.mounted);
  const [newDomain, setNewDomain] = useState('');
  const [exitingDomains, setExitingDomains] = useState<Set<string>>(new Set());
  const [previewVisible, setPreviewVisible] = useState(false);
  const [platformPinAvailable, setPlatformPinAvailable] = useState(false);
  const [pinBusy, setPinBusy] = useState(false);
  const [privacyPwdCurrent, setPrivacyPwdCurrent] = useState('');
  const [privacyPwdNew, setPrivacyPwdNew] = useState('');
  const [privacyPwdConfirm, setPrivacyPwdConfirm] = useState('');
  const [privacyPinResetReady, setPrivacyPinResetReady] = useState(false);
  const [privacyMsg, setPrivacyMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [confirmingPrivacyReset, setConfirmingPrivacyReset] = useState(false);
  const previewTimerRef = useRef<number | null>(null);
  const savedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (isFirefox) {
      setPlatformPinAvailable(false);
      return;
    }
    isPlatformWebAuthnAvailable()
      .then((ok) => setPlatformPinAvailable(ok))
      .catch(() => setPlatformPinAvailable(false));
  }, [isFirefox]);

  useEffect(() => {
    setDraftStore(byokStore);
    const preset = getModelProviderPreset(byokStore.activeProvider);
    const currentModel = byokStore.providers[byokStore.activeProvider].model;
    setCustomModelMode(
      preset.presetModels.length === 0 || (currentModel.length > 0 && !isPresetModel(preset, currentModel)),
    );
  }, [byokStore]);

  const showViewportPreview = (persistMs: number) => {
    setPreviewVisible(true);
    if (previewTimerRef.current !== null) {
      window.clearTimeout(previewTimerRef.current);
    }
    previewTimerRef.current = window.setTimeout(() => {
      setPreviewVisible(false);
      previewTimerRef.current = null;
    }, persistMs);
  };

  useEffect(
    () => () => {
      if (previewTimerRef.current !== null) {
        window.clearTimeout(previewTimerRef.current);
      }
      if (savedTimerRef.current !== null) {
        window.clearTimeout(savedTimerRef.current);
      }
    },
    [],
  );

  const activeId = draftStore.activeProvider;
  const activePreset = getModelProviderPreset(activeId);
  const activeEntry = draftStore.providers[activeId];
  const resolvedActiveCreds = resolveActiveByokCredentials(draftStore);
  const activeReady = isByokConfigured(resolvedActiveCreds);

  const updateActiveEntry = (patch: Partial<ProviderCredentialEntry>) => {
    setSavedNotice(false);
    setTestOk(false);
    setTestError(null);
    setOllamaCors(false);
    setDraftStore((prev) => ({
      ...prev,
      providers: {
        ...prev.providers,
        [prev.activeProvider]: {
          ...prev.providers[prev.activeProvider],
          ...patch,
        },
      },
    }));
  };

  const handleSelectProvider = (id: ModelProviderId) => {
    if (id === activeId) {
      return;
    }
    const nextPreset = getModelProviderPreset(id);
    const nextEntry = draftStore.providers[id];
    setDraftStore((prev) => ({
      ...prev,
      activeProvider: id,
    }));
    setCustomModelMode(
      nextPreset.presetModels.length === 0 ||
        (nextEntry.model.length > 0 && !isPresetModel(nextPreset, nextEntry.model)),
    );
    setAdvancedOpen(false);
    setShowKey(false);
    setSavedNotice(false);
    setTestOk(false);
    setTestError(null);
    setOllamaCors(false);
  };

  const flashSavedNotice = () => {
    setSavedNotice(true);
    if (savedTimerRef.current !== null) {
      window.clearTimeout(savedTimerRef.current);
    }
    savedTimerRef.current = window.setTimeout(() => {
      setSavedNotice(false);
      savedTimerRef.current = null;
    }, 2200);
  };

  const handleSaveByok = async (e: React.FormEvent) => {
    e.preventDefault();
    const saved = await saveByokStore(draftStore);
    setDraftStore(saved);
    onByokStoreSaved(saved);
    flashSavedNotice();
  };

  const handleTest = async () => {
    setTesting(true);
    setTestOk(false);
    setTestError(null);
    setOllamaCors(false);
    try {
      const saved = await saveByokStore(draftStore);
      setDraftStore(saved);
      onByokStoreSaved(saved);
      const creds = resolveActiveByokCredentials(saved);
      await testByokConnection(creds);
      setTestOk(true);
    } catch (err) {
      if (err instanceof OllamaCorsError) {
        setOllamaCors(true);
      }
      setTestError(err instanceof Error ? err.message : String(err));
    } finally {
      setTesting(false);
    }
  };

  const handleAddDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDomain.trim()) {
      return;
    }
    const next = await setSiteBlocklist([...siteBlocklist, newDomain]);
    setNewDomain('');
    onBlocklistSaved(next);
  };

  const handleRemoveDomain = async (domain: string) => {
    setExitingDomains((prev) => new Set(prev).add(domain));
    await new Promise((resolve) => window.setTimeout(resolve, 170));
    try {
      const next = await setSiteBlocklist(siteBlocklist.filter((d) => d !== domain));
      onBlocklistSaved(next);
    } finally {
      setExitingDomains((prev) => {
        const next = new Set(prev);
        next.delete(domain);
        return next;
      });
    }
  };

  const apiKeyUrl = isZh ? activePreset.apiKeyUrlZh : activePreset.apiKeyUrlEn;
  const modelHint = isZh ? activePreset.modelHintZh : activePreset.modelHintEn;
  const baseUrlCustomized =
    activePreset.defaultBaseUrl.length > 0 &&
    activeEntry.baseUrl.trim().replace(/\/+$/, '') !== activePreset.defaultBaseUrl;
  const selectModelValue =
    !customModelMode && isPresetModel(activePreset, activeEntry.model)
      ? activeEntry.model
      : CUSTOM_MODEL_SENTINEL;

  const renderProviderCard = (preset: ModelProviderPreset) => {
    const selected = preset.id === activeId;
    const entry = draftStore.providers[preset.id];
    const hasSavedKey = preset.requiresApiKey ? entry.apiKey.trim().length > 0 : false;
    const displayName = isZh ? preset.nameZh : preset.nameEn;
    const subtitle = isZh ? preset.subtitleZh : preset.subtitleEn;

    return (
      <button
        key={preset.id}
        type="button"
        onClick={() => handleSelectProvider(preset.id)}
        style={{
          backgroundColor: selected ? 'var(--bsb-accent-soft)' : 'var(--bsb-surface-subtle)',
          borderColor: selected ? 'var(--bsb-accent)' : 'var(--bsb-border)',
        }}
        className="bsb-card-interactive bsb-btn group relative flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-left cursor-pointer"
      >
        <span
          style={{
            backgroundColor: 'var(--bsb-surface-solid)',
            borderColor: selected ? 'var(--bsb-accent)' : 'var(--bsb-border)',
          }}
          className="w-8 h-8 rounded-lg border inline-flex items-center justify-center shrink-0 transition-colors duration-200"
        >
          <ProviderLogo id={preset.id} size={18} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[12.5px] font-semibold text-[var(--bsb-fg)] truncate leading-tight">
            {displayName}
          </span>
          <span className="block text-[11px] text-[var(--bsb-muted)] truncate mt-0.5 leading-tight">
            {subtitle}
          </span>
        </span>
        {hasSavedKey ? (
          <span
            style={{ backgroundColor: 'var(--bsb-success)' }}
            title={dict.settingsStatusReady}
            className="w-2 h-2 rounded-full shrink-0"
          />
        ) : null}
      </button>
    );
  };

  return (
    <div className="bsb-scroll h-full overflow-y-auto p-6 space-y-6 max-w-[840px]">
      {/* AI Model Provider Settings */}
      <form
        onSubmit={handleSaveByok}
        style={{ backgroundColor: 'var(--bsb-surface-solid)', borderColor: 'var(--bsb-border)' }}
        className="rounded-2xl border p-5 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold text-[14px]">
            <KeyRound size={16} className="text-[var(--bsb-accent)]" />
            <span>{dict.settingsByokTitle}</span>
          </div>
          <span
            style={{
              backgroundColor: activeReady ? 'var(--bsb-success-soft)' : 'var(--bsb-surface-subtle)',
              color: activeReady ? 'var(--bsb-success)' : 'var(--bsb-muted)',
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11.5px] font-medium"
          >
            <span
              style={{ backgroundColor: activeReady ? 'var(--bsb-success)' : 'var(--bsb-muted)' }}
              className="w-1.5 h-1.5 rounded-full"
            />
            <span>
              {activeReady
                ? `${dict.settingsStatusReady} · ${getProviderDisplayName(activeId, resolvedLocale)}`
                : dict.settingsStatusPending}
            </span>
          </span>
        </div>

        {/* Mainstream Provider Cards */}
        <div className="space-y-3">
          <div className="text-[12px] font-medium text-[var(--bsb-muted)]">{dict.settingsProvider}</div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {FEATURED_PROVIDERS.map(renderProviderCard)}
          </div>

          <div className="pt-1 space-y-2">
            <div className="text-[11px] font-medium text-[var(--bsb-muted)]">
              {dict.settingsProviderAdvancedGroup}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {ADVANCED_PROVIDERS.map(renderProviderCard)}
            </div>
          </div>
        </div>

        {/* Simplified Per-Provider Form */}
        <div
          style={{ borderColor: 'var(--bsb-border)' }}
          className="pt-4 border-t space-y-4 text-[12.5px]"
        >
          {/* Model Selection */}
          <div className="space-y-2">
            <label className="block space-y-1.5">
              <span className="block text-[var(--bsb-muted)]">{dict.settingsModel}</span>
              {activePreset.presetModels.length > 0 ? (
                <select
                  value={selectModelValue}
                  onChange={(e) => {
                    const value = e.target.value;
                    if (value === CUSTOM_MODEL_SENTINEL) {
                      setCustomModelMode(true);
                      return;
                    }
                    setCustomModelMode(false);
                    updateActiveEntry({ model: value });
                  }}
                  style={{
                    backgroundColor: 'var(--bsb-surface-subtle)',
                    borderColor: 'var(--bsb-border-strong)',
                    color: 'var(--bsb-fg)',
                  }}
                  className="w-full h-9 px-3 rounded-lg border text-[12.5px] outline-none focus:border-[var(--bsb-accent)]"
                >
                  {activePreset.presetModels.map((item) => (
                    <option key={item.id} value={item.id}>
                      {isZh ? item.labelZh : item.labelEn}
                    </option>
                  ))}
                  <option value={CUSTOM_MODEL_SENTINEL}>{dict.settingsModelCustomOption}</option>
                </select>
              ) : null}
            </label>

            <Collapse open={customModelMode || activePreset.presetModels.length === 0}>
              <input
                type="text"
                value={activeEntry.model}
                onChange={(e) => updateActiveEntry({ model: e.target.value })}
                placeholder={
                  activeId === 'doubao'
                    ? 'ep-2025xxxx-xxxxx / doubao-seed-2-0-pro'
                    : dict.settingsModelCustomPlaceholder
                }
                style={{
                  backgroundColor: 'var(--bsb-surface-subtle)',
                  borderColor: 'var(--bsb-border-strong)',
                  color: 'var(--bsb-fg)',
                }}
                className="bsb-input w-full h-9 px-3 rounded-lg border font-mono text-[12px] outline-none"
              />
            </Collapse>

            {modelHint ? <p className="text-[11.5px] text-[var(--bsb-muted)] m-0">{modelHint}</p> : null}
          </div>

          {/* API Key */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--bsb-muted)]">{dict.settingsApiKey}</span>
              {apiKeyUrl ? (
                <a
                  href={apiKeyUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--bsb-accent)] hover:underline"
                >
                  <span>{dict.settingsGetApiKey}</span>
                  <ExternalLink size={12} />
                </a>
              ) : null}
            </div>
            <div className="relative">
              <input
                type={showKey ? 'text' : 'password'}
                value={activeEntry.apiKey}
                onChange={(e) => updateActiveEntry({ apiKey: e.target.value })}
                placeholder={
                  activePreset.requiresApiKey
                    ? activePreset.apiKeyPlaceholder
                    : dict.settingsApiKeyOptional
                }
                style={{
                  backgroundColor: 'var(--bsb-surface-subtle)',
                  borderColor: 'var(--bsb-border-strong)',
                  color: 'var(--bsb-fg)',
                }}
                className="w-full h-9 pl-3 pr-9 rounded-lg border font-mono text-[12px] outline-none focus:border-[var(--bsb-accent)]"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                className="absolute right-2.5 top-2 text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] cursor-pointer"
              >
                {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </div>

          {/* Service URL: visible directly for Ollama/Custom, folded under Advanced for official brands */}
          {activePreset.baseUrlVisibleByDefault ? (
            <label className="block space-y-1.5">
              <span className="block text-[var(--bsb-muted)]">{dict.settingsBaseUrl}</span>
              <input
                type="url"
                value={activeEntry.baseUrl}
                onChange={(e) => updateActiveEntry({ baseUrl: e.target.value })}
                placeholder={
                  activeId === 'ollama'
                    ? 'http://localhost:11434'
                    : 'https://your-relay.example.com/v1'
                }
                style={{
                  backgroundColor: 'var(--bsb-surface-subtle)',
                  borderColor: 'var(--bsb-border-strong)',
                  color: 'var(--bsb-fg)',
                }}
                className="w-full h-9 px-3 rounded-lg border font-mono text-[12px] outline-none focus:border-[var(--bsb-accent)]"
              />
            </label>
          ) : (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setAdvancedOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 text-[12px] text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] cursor-pointer transition-colors"
              >
                <ChevronDown
                  size={14}
                  className={`transition-transform duration-200 ${advancedOpen ? 'rotate-180' : ''}`}
                />
                <span>{dict.settingsAdvancedToggle}</span>
                {baseUrlCustomized ? (
                  <span
                    style={{ backgroundColor: 'var(--bsb-accent)' }}
                    className="w-1.5 h-1.5 rounded-full"
                  />
                ) : null}
              </button>

              <Collapse open={advancedOpen}>
                <div
                  style={{ backgroundColor: 'var(--bsb-surface-subtle)', borderColor: 'var(--bsb-border)' }}
                  className="rounded-xl border p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11.5px] text-[var(--bsb-muted)]">{dict.settingsBaseUrl}</span>
                    {baseUrlCustomized ? (
                      <button
                        type="button"
                        onClick={() => updateActiveEntry({ baseUrl: activePreset.defaultBaseUrl })}
                        className="bsb-btn inline-flex items-center gap-1 text-[11.5px] text-[var(--bsb-accent)] hover:underline cursor-pointer"
                      >
                        <RotateCcw size={11} />
                        <span>{dict.settingsBaseUrlReset}</span>
                      </button>
                    ) : null}
                  </div>
                  <input
                    type="url"
                    value={activeEntry.baseUrl}
                    onChange={(e) => updateActiveEntry({ baseUrl: e.target.value })}
                    placeholder={activePreset.defaultBaseUrl}
                    style={{
                      backgroundColor: 'var(--bsb-surface-solid)',
                      borderColor: 'var(--bsb-border-strong)',
                      color: 'var(--bsb-fg)',
                    }}
                    className="bsb-input w-full h-9 px-3 rounded-lg border font-mono text-[12px] outline-none"
                  />
                  {activeId === 'claude' ? (
                    <p className="text-[11.5px] text-[var(--bsb-muted)] m-0">
                      {dict.settingsClaudeRelayHint}
                    </p>
                  ) : null}
                </div>
              </Collapse>
            </div>
          )}
        </div>

        <Presence present={testOk} variant="banner">
          <div
            style={{ backgroundColor: 'var(--bsb-success-soft)', color: 'var(--bsb-success)' }}
            className="rounded-xl px-3 py-2 text-[12px] inline-flex items-center gap-1.5"
          >
            <CheckCircle2 size={14} />
            <span>{dict.settingsConnOk}</span>
          </div>
        </Presence>

        {testErrorPresence.mounted && retainedTestError ? (
          <div
            data-bsb-motion="banner"
            data-bsb-state={testErrorPresence.state}
            style={{
              backgroundColor: 'var(--bsb-danger-soft)',
              borderColor: 'var(--bsb-danger)',
              color: 'var(--bsb-danger)',
            }}
            className="bsb-motion rounded-xl border p-3 text-[12px] space-y-2"
          >
            <div>{retainedTestError}</div>
            {ollamaCors ? (
              <div className="text-[var(--bsb-fg)] space-y-1">
                <div>{dict.settingsOllamaGuide}</div>
                <pre
                  style={{ backgroundColor: 'var(--bsb-surface-solid)', borderColor: 'var(--bsb-border)' }}
                  className="p-2 rounded-lg border font-mono text-[11px] overflow-x-auto"
                >
                  {`# macOS\nlaunchctl setenv OLLAMA_ORIGINS "chrome-extension://*,moz-extension://*"\n\n# Windows (PowerShell)\n[Environment]::SetEnvironmentVariable("OLLAMA_ORIGINS", "chrome-extension://*,moz-extension://*", "User")`}
                </pre>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="submit"
            style={{ backgroundColor: 'var(--bsb-accent)', color: 'var(--bsb-accent-fg)' }}
            className="bsb-btn h-9 px-4 rounded-xl text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            {savedNotice ? <Check size={14} /> : null}
            <span>{savedNotice ? dict.settingsSavedFeedback : dict.save}</span>
          </button>
          <button
            type="button"
            disabled={testing}
            onClick={handleTest}
            style={{ backgroundColor: 'var(--bsb-surface-subtle)', borderColor: 'var(--bsb-border-strong)' }}
            className="bsb-btn h-9 px-4 rounded-xl border text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {testing ? <Loader2 size={14} className="animate-spin" /> : null}
            <span>{testing ? dict.settingsTesting : dict.settingsTestConn}</span>
          </button>
        </div>
      </form>

      {/* Behavior Preferences */}
      <section
        style={{ backgroundColor: 'var(--bsb-surface-solid)', borderColor: 'var(--bsb-border)' }}
        className="rounded-2xl border p-5 space-y-3.5 text-[12.5px]"
      >
        <div className="flex items-center gap-2 font-semibold text-[14px]">
          <SlidersHorizontal size={16} className="text-[var(--bsb-accent)]" />
          <span>{dict.navSettings}</span>
        </div>

        <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
          <span>{dict.settingsFullscreenSilence}</span>
          <input
            type="checkbox"
            checked={preferences.silenceInFullscreen}
            onChange={(e) => onUpdatePreferences({ silenceInFullscreen: e.target.checked })}
            className="accent-[var(--bsb-accent)]"
          />
        </label>

        <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
          <span>{dict.settingsRestrictedDirect}</span>
          <input
            type="checkbox"
            checked={preferences.restrictedPopupOpensWorkbench}
            onChange={(e) => onUpdatePreferences({ restrictedPopupOpensWorkbench: e.target.checked })}
            className="accent-[var(--bsb-accent)]"
          />
        </label>

        <div
          style={{ borderColor: 'var(--bsb-border)' }}
          className="pt-3.5 mt-1 border-t space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-[var(--bsb-fg)]">{dict.hotzoneTitle}</span>
            <span className="font-mono text-[12px] text-[var(--bsb-muted)] tabular-nums">
              {preferences.hotzoneHeightPx}px × {preferences.hotzoneWidthPercent}%
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <div className="flex items-center justify-between text-[12px] text-[var(--bsb-muted)]">
                <span>{dict.hotzoneHeight}</span>
                <span className="font-mono tabular-nums">{preferences.hotzoneHeightPx}px</span>
              </div>
              <input
                type="range"
                min={HOTZONE_HEIGHT_MIN}
                max={HOTZONE_HEIGHT_MAX}
                step={1}
                value={preferences.hotzoneHeightPx}
                onPointerDown={() => showViewportPreview(3000)}
                onChange={(e) => {
                  showViewportPreview(2200);
                  onUpdatePreferences({ hotzoneHeightPx: Number(e.target.value) }).catch(() => undefined);
                }}
                onPointerUp={() => showViewportPreview(1000)}
                onKeyUp={() => showViewportPreview(1000)}
                className="w-full accent-[var(--bsb-accent)] cursor-pointer"
              />
            </label>

            <label className="block space-y-1.5">
              <div className="flex items-center justify-between text-[12px] text-[var(--bsb-muted)]">
                <span>{dict.hotzoneWidth}</span>
                <span className="font-mono tabular-nums">{preferences.hotzoneWidthPercent}%</span>
              </div>
              <input
                type="range"
                min={HOTZONE_WIDTH_MIN}
                max={HOTZONE_WIDTH_MAX}
                step={1}
                value={preferences.hotzoneWidthPercent}
                onPointerDown={() => showViewportPreview(3000)}
                onChange={(e) => {
                  showViewportPreview(2200);
                  onUpdatePreferences({ hotzoneWidthPercent: Number(e.target.value) }).catch(() => undefined);
                }}
                onPointerUp={() => showViewportPreview(1000)}
                onKeyUp={() => showViewportPreview(1000)}
                className="w-full accent-[var(--bsb-accent)] cursor-pointer"
              />
            </label>
          </div>
        </div>

        <div
          style={{ borderColor: 'var(--bsb-border)' }}
          className="pt-3.5 mt-1 border-t flex items-center justify-between gap-4"
        >
          <span className="font-medium text-[var(--bsb-fg)]">{dict.settingsReopenGuide}</span>
          <button
            type="button"
            onClick={onOpenWelcome}
            style={{ backgroundColor: 'var(--bsb-surface-subtle)', borderColor: 'var(--bsb-border-strong)' }}
            className="bsb-btn h-8 px-3 rounded-lg border text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer hover:border-[var(--bsb-accent)] hover:text-[var(--bsb-accent)]"
          >
            <BookOpen size={13} />
            <span>{dict.settingsReopenGuideBtn}</span>
          </button>
        </div>
      </section>

      <Presence present={previewVisible} variant="dropdown" className="pointer-events-none fixed top-0 left-0 right-0 z-50">
        <div>
          <div
            style={{
              height: `${preferences.hotzoneHeightPx}px`,
              width: `${preferences.hotzoneWidthPercent}%`,
              left: `${(100 - preferences.hotzoneWidthPercent) / 2}%`,
              transition: 'all 120ms var(--bsb-ease-quart)',
            }}
            className="bsb-hotzone-band fixed top-0"
          />
          <div
            style={{
              top: `${preferences.hotzoneHeightPx + 8}px`,
              backgroundColor: 'rgba(20, 23, 29, 0.92)',
              borderColor: 'rgba(245, 158, 11, 0.45)',
              color: '#f8fafc',
              transition: 'all 120ms var(--bsb-ease-quart)',
            }}
            className="fixed left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-full border font-mono text-[11px] shadow-lg tabular-nums whitespace-nowrap"
          >
            {dict.hotzonePreviewLabel(preferences.hotzoneHeightPx, preferences.hotzoneWidthPercent)} (
            {Math.round((window.innerWidth * preferences.hotzoneWidthPercent) / 100)}px)
          </div>
        </div>
      </Presence>

      {/* Privacy Mask & Password Manager */}
      <section
        style={{ backgroundColor: 'var(--bsb-surface-solid)', borderColor: 'var(--bsb-border)' }}
        className="rounded-2xl border p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold text-[14px]">
            <Shield size={16} className="text-[var(--bsb-accent)]" />
            <span>{dict.privacySettingsTitle}</span>
          </div>
          <div className="flex items-center gap-2 text-[11.5px]">
            <span className="text-[var(--bsb-muted)] tabular-nums">
              {dict.privacySettingsMaskedCount(Object.keys(privacy.masks).length)}
            </span>
            <span
              style={{
                backgroundColor: privacy.configured ? 'var(--bsb-success-soft)' : 'var(--bsb-surface-subtle)',
                color: privacy.configured ? 'var(--bsb-success)' : 'var(--bsb-muted)',
              }}
              className="px-2 py-0.5 rounded-full font-medium"
            >
              {privacy.configured
                ? dict.privacySettingsStatusConfigured
                : dict.privacySettingsStatusUnconfigured}
            </span>
          </div>
        </div>

        {privacyMsg ? (
          <div
            style={{
              backgroundColor:
                privacyMsg.tone === 'ok' ? 'var(--bsb-success-soft)' : 'var(--bsb-danger-soft)',
              color: privacyMsg.tone === 'ok' ? 'var(--bsb-success)' : 'var(--bsb-danger)',
            }}
            className="rounded-xl px-3 py-2 text-[12px]"
          >
            {privacyMsg.text}
          </div>
        ) : null}

        {!privacy.configured ? (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setPrivacyMsg(null);
              const nextPwd = privacyPwdNew.trim();
              if (nextPwd.length < 4) {
                setPrivacyMsg({ tone: 'err', text: dict.privacyPasswordTooShort });
                return;
              }
              if (nextPwd !== privacyPwdConfirm.trim()) {
                setPrivacyMsg({ tone: 'err', text: dict.privacyPasswordMismatch });
                return;
              }
              const summary = await setupPrivacyPassword(nextPwd);
              onPrivacyChanged(summary);
              setPrivacyPwdNew('');
              setPrivacyPwdConfirm('');
              setPrivacyMsg({ tone: 'ok', text: dict.settingsSavedFeedback });
            }}
            className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end"
          >
            <label className="block space-y-1 text-[12px]">
              <span className="text-[var(--bsb-muted)]">{dict.privacyPasswordLabel}</span>
              <input
                type="password"
                value={privacyPwdNew}
                onChange={(e) => setPrivacyPwdNew(e.target.value)}
                placeholder={dict.privacyPasswordPlaceholder}
                style={{ backgroundColor: 'var(--bsb-surface-subtle)', borderColor: 'var(--bsb-border-strong)' }}
                className="bsb-input w-full h-9 px-3 rounded-xl border outline-none"
              />
            </label>
            <label className="block space-y-1 text-[12px]">
              <span className="text-[var(--bsb-muted)]">{dict.privacyPasswordConfirmLabel}</span>
              <input
                type="password"
                value={privacyPwdConfirm}
                onChange={(e) => setPrivacyPwdConfirm(e.target.value)}
                placeholder={dict.privacyPasswordPlaceholder}
                style={{ backgroundColor: 'var(--bsb-surface-subtle)', borderColor: 'var(--bsb-border-strong)' }}
                className="bsb-input w-full h-9 px-3 rounded-xl border outline-none"
              />
            </label>
            <button
              type="submit"
              style={{ backgroundColor: 'var(--bsb-accent)', color: 'var(--bsb-accent-fg)' }}
              className="bsb-btn h-9 px-4 rounded-xl text-[12.5px] font-medium cursor-pointer"
            >
              {dict.save}
            </button>
          </form>
        ) : (
          <div className="space-y-4 text-[12.5px]">
            {/* Verification Frequency Policy */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="font-medium text-[var(--bsb-fg)]">{dict.privacySettingsPolicyLabel}</span>
              <div className="flex items-center gap-1.5">
                {(
                  [
                    ['always', dict.privacySettingsPolicyAlways],
                    ['grace-2m', dict.privacySettingsPolicyGrace],
                  ] as const
                ).map(([policy, label]) => {
                  const active = privacy.authPolicy === policy;
                  return (
                    <button
                      key={policy}
                      type="button"
                      onClick={async () => {
                        const summary = await updatePrivacyAuthPolicy(policy as PrivacyAuthPolicy);
                        onPrivacyChanged(summary);
                      }}
                      style={{
                        backgroundColor: active ? 'var(--bsb-accent-soft)' : 'transparent',
                        borderColor: active ? 'var(--bsb-accent)' : 'var(--bsb-border)',
                        color: active ? 'var(--bsb-accent)' : 'var(--bsb-muted)',
                      }}
                      className="bsb-btn h-8 px-3 rounded-lg border text-[12px] font-medium cursor-pointer hover:text-[var(--bsb-fg)]"
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Windows Hello / System PIN WebAuthn Binding */}
            <div
              style={{ borderColor: 'var(--bsb-border)' }}
              className="pt-3.5 border-t flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2">
                <Fingerprint size={15} className="text-[var(--bsb-accent)]" />
                <span className="font-medium text-[var(--bsb-fg)]">{dict.privacySettingsPinLabel}</span>
                <span className="text-[11.5px] text-[var(--bsb-muted)]">
                  {!platformPinAvailable
                    ? dict.privacySystemPinUnavailable
                    : privacy.webAuthnBound
                      ? dict.privacySettingsPinBound
                      : dict.privacySettingsPinUnbound}
                </span>
              </div>
              {platformPinAvailable ? (
                privacy.webAuthnBound ? (
                  <button
                    type="button"
                    disabled={pinBusy}
                    onClick={async () => {
                      setPinBusy(true);
                      setPrivacyMsg(null);
                      try {
                        const summary = await removePrivacyWebAuthnCredential();
                        onPrivacyChanged(summary);
                      } finally {
                        setPinBusy(false);
                      }
                    }}
                    style={{ borderColor: 'var(--bsb-border-strong)' }}
                    className="bsb-btn h-8 px-3 rounded-lg border text-[12px] text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] cursor-pointer disabled:opacity-50"
                  >
                    {dict.privacySettingsUnbindPin}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={pinBusy}
                    onClick={async () => {
                      setPinBusy(true);
                      setPrivacyMsg(null);
                      try {
                        await registerPlatformWebAuthn();
                        const summary = await getPrivacyClientSummary();
                        onPrivacyChanged(summary);
                        setPrivacyMsg({ tone: 'ok', text: dict.privacySettingsPinBound });
                      } catch (err) {
                        setPrivacyMsg({
                          tone: 'err',
                          text: err instanceof Error ? err.message : dict.privacySystemPinFailed,
                        });
                      } finally {
                        setPinBusy(false);
                      }
                    }}
                    style={{ backgroundColor: 'var(--bsb-accent-soft)', color: 'var(--bsb-accent)', borderColor: 'var(--bsb-accent)' }}
                    className="bsb-btn h-8 px-3 rounded-lg border text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {pinBusy ? <Loader2 size={13} className="animate-spin" /> : <Fingerprint size={13} />}
                    <span>{dict.privacySettingsBindPin}</span>
                  </button>
                )
              ) : null}
            </div>

            {/* Change Master Password */}
            <form
              style={{ borderColor: 'var(--bsb-border)' }}
              className="pt-3.5 border-t space-y-2.5"
              onSubmit={async (e) => {
                e.preventDefault();
                setPrivacyMsg(null);
                const nextPwd = privacyPwdNew.trim();
                if (nextPwd.length < 4) {
                  setPrivacyMsg({ tone: 'err', text: dict.privacyPasswordTooShort });
                  return;
                }
                if (nextPwd !== privacyPwdConfirm.trim()) {
                  setPrivacyMsg({ tone: 'err', text: dict.privacyPasswordMismatch });
                  return;
                }
                if (privacyPinResetReady) {
                  const summary = await overwritePrivacyPasswordAfterPlatformAuth(nextPwd);
                  onPrivacyChanged(summary);
                  setPrivacyPinResetReady(false);
                  setPrivacyPwdCurrent('');
                  setPrivacyPwdNew('');
                  setPrivacyPwdConfirm('');
                  setPrivacyMsg({ tone: 'ok', text: dict.privacySettingsPwdUpdated });
                  return;
                }
                const ok = await changePrivacyPassword(privacyPwdCurrent, nextPwd);
                if (!ok) {
                  setPrivacyMsg({ tone: 'err', text: dict.privacyPasswordWrong });
                  return;
                }
                const summary = await getPrivacyClientSummary();
                onPrivacyChanged(summary);
                setPrivacyPwdCurrent('');
                setPrivacyPwdNew('');
                setPrivacyPwdConfirm('');
                setPrivacyMsg({ tone: 'ok', text: dict.privacySettingsPwdUpdated });
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-[var(--bsb-fg)]">{dict.privacySettingsChangePwdTitle}</span>
                {platformPinAvailable && privacy.webAuthnBound && !privacyPinResetReady ? (
                  <button
                    type="button"
                    disabled={pinBusy}
                    onClick={async () => {
                      setPinBusy(true);
                      setPrivacyMsg(null);
                      try {
                        const verified = await verifyPlatformWebAuthn();
                        if (verified) {
                          setPrivacyPinResetReady(true);
                        }
                      } catch (err) {
                        setPrivacyMsg({
                          tone: 'err',
                          text: err instanceof Error ? err.message : dict.privacySystemPinFailed,
                        });
                      } finally {
                        setPinBusy(false);
                      }
                    }}
                    className="text-[12px] text-[var(--bsb-accent)] hover:underline cursor-pointer"
                  >
                    {dict.privacySettingsForgotPinReset}
                  </button>
                ) : null}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
                {!privacyPinResetReady ? (
                  <input
                    type="password"
                    value={privacyPwdCurrent}
                    onChange={(e) => setPrivacyPwdCurrent(e.target.value)}
                    placeholder={dict.privacySettingsCurrentPwd}
                    style={{ backgroundColor: 'var(--bsb-surface-subtle)', borderColor: 'var(--bsb-border-strong)' }}
                    className="bsb-input h-9 px-3 rounded-xl border outline-none"
                  />
                ) : null}
                <input
                  type="password"
                  value={privacyPwdNew}
                  onChange={(e) => setPrivacyPwdNew(e.target.value)}
                  placeholder={dict.privacySettingsNewPwd}
                  style={{ backgroundColor: 'var(--bsb-surface-subtle)', borderColor: 'var(--bsb-border-strong)' }}
                  className="bsb-input h-9 px-3 rounded-xl border outline-none"
                />
                <input
                  type="password"
                  value={privacyPwdConfirm}
                  onChange={(e) => setPrivacyPwdConfirm(e.target.value)}
                  placeholder={dict.privacyPasswordConfirmLabel}
                  style={{ backgroundColor: 'var(--bsb-surface-subtle)', borderColor: 'var(--bsb-border-strong)' }}
                  className="bsb-input h-9 px-3 rounded-xl border outline-none"
                />
                <button
                  type="submit"
                  style={{ backgroundColor: 'var(--bsb-accent)', color: 'var(--bsb-accent-fg)' }}
                  className="bsb-btn h-9 px-3.5 rounded-xl text-[12px] font-medium cursor-pointer"
                >
                  {dict.privacySettingsUpdatePwdBtn}
                </button>
              </div>
            </form>

            {/* Destructive Local-Only Fallback Reset */}
            <div
              style={{ borderColor: 'var(--bsb-border)' }}
              className="pt-3.5 border-t flex flex-wrap items-center justify-between gap-3"
            >
              <div className="space-y-0.5">
                <div className="font-medium text-[var(--bsb-fg)]">{dict.privacySettingsResetTitle}</div>
                <div className="text-[11.5px] text-[var(--bsb-muted)]">{dict.privacySettingsResetDesc}</div>
              </div>
              {confirmingPrivacyReset ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmingPrivacyReset(false)}
                    style={{ borderColor: 'var(--bsb-border-strong)' }}
                    className="bsb-btn h-8 px-3 rounded-lg border text-[12px] text-[var(--bsb-muted)] cursor-pointer"
                  >
                    {dict.cancel}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const summary = await resetAllPrivacyAndMasks();
                      onPrivacyChanged(summary);
                      setConfirmingPrivacyReset(false);
                      setPrivacyPinResetReady(false);
                      setPrivacyMsg({ tone: 'ok', text: dict.settingsSavedFeedback });
                    }}
                    style={{ backgroundColor: 'var(--bsb-danger)', color: '#ffffff' }}
                    className="bsb-btn h-8 px-3 rounded-lg text-[12px] font-medium cursor-pointer"
                  >
                    {dict.privacySettingsResetConfirmBtn}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmingPrivacyReset(true)}
                  style={{ color: 'var(--bsb-danger)', borderColor: 'var(--bsb-danger)' }}
                  className="bsb-btn h-8 px-3 rounded-lg border text-[12px] font-medium cursor-pointer hover:bg-[var(--bsb-danger-soft)]"
                >
                  {dict.privacySettingsResetBtn}
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {/* SiteBlocklist Manager */}
      <section
        style={{ backgroundColor: 'var(--bsb-surface-solid)', borderColor: 'var(--bsb-border)' }}
        className="rounded-2xl border p-5 space-y-4"
      >
        <div className="flex items-center gap-2 font-semibold text-[14px]">
          <ShieldOff size={16} className="text-[var(--bsb-accent)]" />
          <span>{dict.settingsBlocklistTitle}</span>
        </div>

        <form onSubmit={handleAddDomain} className="flex gap-2">
          <input
            type="text"
            value={newDomain}
            onChange={(e) => setNewDomain(e.target.value)}
            placeholder={dict.settingsAddDomainPlaceholder}
            style={{ backgroundColor: 'var(--bsb-surface-subtle)', borderColor: 'var(--bsb-border-strong)' }}
            className="bsb-input flex-1 h-9 px-3 rounded-xl border text-[12.5px] font-mono outline-none"
          />
          <button
            type="submit"
            style={{ backgroundColor: 'var(--bsb-accent)', color: 'var(--bsb-accent-fg)' }}
            className="bsb-btn h-9 px-3.5 rounded-xl text-[12.5px] font-medium inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus size={14} />
            <span>{dict.settingsAdd}</span>
          </button>
        </form>

        {siteBlocklist.length === 0 ? (
          <div className="text-[12.5px] text-[var(--bsb-muted)]">{dict.settingsBlocklistEmpty}</div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {siteBlocklist.map((domain) => {
              const exiting = exitingDomains.has(domain);
              return (
                <span
                  key={domain}
                  data-bsb-motion="card"
                  data-bsb-state={exiting ? 'exiting' : 'entering'}
                  style={{ backgroundColor: 'var(--bsb-surface-subtle)', borderColor: 'var(--bsb-border-strong)' }}
                  className="bsb-motion bsb-chip inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-mono text-[12px]"
                >
                  <span>{domain}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveDomain(domain)}
                    className="bsb-btn text-[var(--bsb-muted)] hover:text-[var(--bsb-danger)] cursor-pointer"
                  >
                    <X size={12} />
                  </button>
                </span>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
