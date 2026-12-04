import { CheckCircle2, Fingerprint, Loader2, ShieldAlert } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_PREFERENCES, type Preferences, type ThemeMode } from '../../src/domain/types';
import { getDict } from '../../src/i18n';
import { sendBackgroundRequest } from '../../src/infra/messaging';
import {
  isPlatformWebAuthnAvailable,
  registerPlatformWebAuthn,
  verifyPlatformWebAuthn,
} from '../../src/infra/privacy';
import { getPreferences } from '../../src/infra/storage';

function resolveTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'light' || mode === 'dark') {
    return mode;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function PrivacyAuthPopupApp() {
  const params = new URLSearchParams(window.location.search);
  const mode = params.get('mode') === 'register' ? 'register' : 'verify';
  const requestId = params.get('requestId') ?? '';

  const [prefs, setPrefs] = useState<Preferences>(DEFAULT_PREFERENCES);
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const [status, setStatus] = useState<'idle' | 'running' | 'success' | 'error' | 'unavailable'>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const completedRef = useRef(false);
  const inFlightRef = useRef(false);
  const autoTriggeredRef = useRef(false);

  const dict = getDict(prefs.locale);
  const theme = resolveTheme(prefs.theme);

  useEffect(() => {
    document.documentElement.setAttribute('data-bsb-theme', theme);
  }, [theme]);

  const finishAndClose = useCallback(
    async (ok: boolean, error?: string) => {
      if (completedRef.current) {
        return;
      }
      completedRef.current = true;
      if (requestId) {
        await sendBackgroundRequest({
          type: 'COMPLETE_PRIVACY_WEBAUTHN_POPUP',
          requestId,
          ok,
          ...(error ? { error } : {}),
        }).catch(() => undefined);
      }
      window.close();
    },
    [requestId],
  );

  const runPrompt = useCallback(async () => {
    if (inFlightRef.current || completedRef.current) {
      return;
    }
    inFlightRef.current = true;
    setStatus('running');
    setErrorMsg(null);
    try {
      const available = await isPlatformWebAuthnAvailable();
      if (!available) {
        setStatus('unavailable');
        return;
      }
      if (mode === 'register') {
        await registerPlatformWebAuthn();
      }
      if (mode === 'verify') {
        const verified = await verifyPlatformWebAuthn();
        if (!verified) {
          setStatus('error');
          setErrorMsg(dict.privacySystemPinFailed);
          return;
        }
      }
      setStatus('success');
      window.setTimeout(() => {
        finishAndClose(true).catch(() => undefined);
      }, 280);
    } catch (err) {
      setStatus('error');
      setErrorMsg(err instanceof Error && err.message ? err.message : dict.privacySystemPinFailed);
    } finally {
      inFlightRef.current = false;
    }
  }, [dict.privacySystemPinFailed, finishAndClose, mode]);

  useEffect(() => {
    getPreferences()
      .then((loaded) => setPrefs(loaded))
      .catch(() => undefined)
      .finally(() => setPrefsLoaded(true));
  }, []);

  useEffect(() => {
    if (!prefsLoaded || autoTriggeredRef.current) {
      return;
    }
    autoTriggeredRef.current = true;
    const timer = window.setTimeout(() => {
      runPrompt().catch(() => undefined);
    }, 80);
    return () => window.clearTimeout(timer);
  }, [prefsLoaded, runPrompt]);

  return (
    <div
      data-bsb-theme={theme}
      style={{ backgroundColor: 'var(--bsb-bg)', color: 'var(--bsb-fg)' }}
      className="bsb-root h-full w-full flex items-center justify-center p-5 select-none"
    >
      <div
        style={{
          backgroundColor: 'var(--bsb-surface-solid)',
          borderColor: 'var(--bsb-border-strong)',
          boxShadow: 'var(--bsb-shadow)',
        }}
        className="w-full max-w-[360px] rounded-2xl border p-6 space-y-5 text-center"
      >
        <div className="flex flex-col items-center gap-3">
          <span
            style={{
              backgroundColor:
                status === 'success'
                  ? 'var(--bsb-success-soft)'
                  : status === 'error' || status === 'unavailable'
                    ? 'var(--bsb-danger-soft)'
                    : 'var(--bsb-accent-soft)',
              color:
                status === 'success'
                  ? 'var(--bsb-success)'
                  : status === 'error' || status === 'unavailable'
                    ? 'var(--bsb-danger)'
                    : 'var(--bsb-accent)',
            }}
            className="w-12 h-12 rounded-2xl inline-flex items-center justify-center"
          >
            {status === 'running' ? (
              <Loader2 size={22} className="animate-spin" />
            ) : status === 'success' ? (
              <CheckCircle2 size={22} />
            ) : status === 'error' || status === 'unavailable' ? (
              <ShieldAlert size={22} />
            ) : (
              <Fingerprint size={22} />
            )}
          </span>
          <div className="space-y-1">
            <h1 className="m-0 text-[16px] font-semibold tracking-tight">{dict.privacyAuthPopupTitle}</h1>
            <p className="m-0 text-[12.5px] leading-relaxed text-[var(--bsb-muted)]">
              {status === 'success'
                ? dict.privacyAuthPopupSuccess
                : status === 'unavailable'
                  ? dict.privacySystemPinUnavailable
                  : mode === 'register'
                    ? dict.privacyAuthPopupRegisterDesc
                    : dict.privacyAuthPopupVerifyDesc}
            </p>
          </div>
        </div>

        {errorMsg ? (
          <div
            style={{
              backgroundColor: 'var(--bsb-danger-soft)',
              color: 'var(--bsb-danger)',
            }}
            className="rounded-xl px-3 py-2 text-[12px] leading-snug"
          >
            {errorMsg}
          </div>
        ) : null}

        <div className="flex items-center justify-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => {
              finishAndClose(false, errorMsg ?? undefined).catch(() => undefined);
            }}
            style={{ borderColor: 'var(--bsb-border-strong)' }}
            className="bsb-btn h-9 px-4 rounded-xl border text-[12.5px] font-medium text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] cursor-pointer"
          >
            {dict.cancel}
          </button>
          {status !== 'success' && status !== 'unavailable' ? (
            <button
              type="button"
              disabled={status === 'running'}
              onClick={() => {
                runPrompt().catch(() => undefined);
              }}
              style={{
                backgroundColor: 'var(--bsb-accent)',
                color: 'var(--bsb-accent-fg)',
              }}
              className="bsb-btn h-9 px-4 rounded-xl text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Fingerprint size={14} />
              <span>{dict.privacyAuthPopupTriggerBtn}</span>
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
