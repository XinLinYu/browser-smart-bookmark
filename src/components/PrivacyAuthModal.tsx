import { Fingerprint, KeyRound, Loader2, Shield } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { LocaleMode } from '../domain/types';
import { getDict } from '../i18n';
import { usePresence, useRetainedValue } from './motion/Presence';

export type PrivacyAuthModalMode = 'setup' | 'verify-unmask' | 'verify-edit';

export interface PrivacyAuthModalProps {
  readonly open: boolean;
  readonly mode: PrivacyAuthModalMode;
  readonly locale: LocaleMode;
  readonly webAuthnBound: boolean;
  readonly showBindPinOption?: boolean;
  readonly onSetupPassword: (password: string, bindPin: boolean) => Promise<void>;
  readonly onVerifyPassword: (password: string) => Promise<boolean>;
  readonly onTriggerSystemPin?: () => Promise<{ readonly ok: boolean; readonly error?: string }>;
  readonly onClose: () => void;
  readonly onMouseEnter?: () => void;
}

export function PrivacyAuthModal({
  open,
  mode,
  locale,
  webAuthnBound,
  showBindPinOption = true,
  onSetupPassword,
  onVerifyPassword,
  onTriggerSystemPin,
  onClose,
  onMouseEnter,
}: PrivacyAuthModalProps) {
  const dict = getDict(locale);
  const presence = usePresence(open, 150);
  const retainedMode = useRetainedValue(mode, presence.mounted);

  const [password, setPassword] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [bindPin, setBindPin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pinBusy, setPinBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setPassword('');
    setConfirmPwd('');
    setBindPin(false);
    setError(null);
    setBusy(false);
    setPinBusy(false);
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open, mode]);

  if (!presence.mounted) {
    return null;
  }

  const isSetup = retainedMode === 'setup';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || pinBusy) {
      return;
    }
    const trimmed = password.trim();
    if (isSetup) {
      if (trimmed.length < 4) {
        setError(dict.privacyPasswordTooShort);
        return;
      }
      if (trimmed !== confirmPwd.trim()) {
        setError(dict.privacyPasswordMismatch);
        return;
      }
      setBusy(true);
      setError(null);
      try {
        await onSetupPassword(trimmed, bindPin);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(false);
      }
      return;
    }

    if (trimmed.length === 0) {
      setError(dict.privacyPasswordWrong);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const ok = await onVerifyPassword(trimmed);
      if (!ok) {
        setError(dict.privacyPasswordWrong);
        inputRef.current?.select();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : dict.privacyPasswordWrong);
    } finally {
      setBusy(false);
    }
  };

  const handleSystemPin = async () => {
    if (!onTriggerSystemPin || busy || pinBusy) {
      return;
    }
    setPinBusy(true);
    setError(null);
    try {
      const res = await onTriggerSystemPin();
      if (!res.ok) {
        setError(res.error || dict.privacySystemPinFailed);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : dict.privacySystemPinFailed);
    } finally {
      setPinBusy(false);
    }
  };

  return (
    <div
      data-bsb-motion="backdrop"
      data-bsb-state={presence.state}
      onMouseEnter={onMouseEnter}
      onClick={onClose}
      style={{ zIndex: 2147483647 }}
      className="bsb-motion pointer-events-auto fixed inset-0 flex items-center justify-center bg-black/40 backdrop-blur-xs"
    >
      <form
        data-bsb-motion="modal"
        data-bsb-state={presence.state}
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        style={{
          backgroundColor: 'var(--bsb-surface-solid)',
          borderColor: 'var(--bsb-border-strong)',
          boxShadow: 'var(--bsb-shadow)',
        }}
        className="bsb-motion w-[390px] max-w-[calc(100vw-24px)] rounded-2xl border p-5 space-y-3.5 text-[12.5px] text-[var(--bsb-fg)]"
      >
        <div className="flex items-start gap-2.5">
          <span
            style={{ backgroundColor: 'var(--bsb-accent-soft)', color: 'var(--bsb-accent)' }}
            className="w-8 h-8 rounded-xl inline-flex items-center justify-center shrink-0 mt-0.5"
          >
            {isSetup ? <Shield size={16} /> : <KeyRound size={16} />}
          </span>
          <div className="space-y-0.5">
            <div className="font-semibold text-[14.5px]">
              {isSetup ? dict.privacySetupTitle : dict.privacyVerifyTitle}
            </div>
            <div className="text-[12px] text-[var(--bsb-muted)] leading-relaxed">
              {isSetup
                ? dict.privacySetupDesc
                : retainedMode === 'verify-edit'
                  ? dict.privacyVerifyEditDesc
                  : dict.privacyVerifyUnmaskDesc}
            </div>
          </div>
        </div>

        <label className="block space-y-1">
          <span className="text-[11.5px] text-[var(--bsb-muted)]">{dict.privacyPasswordLabel}</span>
          <input
            ref={inputRef}
            type="password"
            autoComplete={isSetup ? 'new-password' : 'current-password'}
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              if (error) {
                setError(null);
              }
            }}
            placeholder={dict.privacyPasswordPlaceholder}
            style={{
              backgroundColor: 'var(--bsb-surface-subtle)',
              borderColor: 'var(--bsb-border-strong)',
            }}
            className="bsb-input w-full h-9 px-3 rounded-lg border text-[var(--bsb-fg)] outline-none"
          />
        </label>

        {isSetup ? (
          <>
            <label className="block space-y-1">
              <span className="text-[11.5px] text-[var(--bsb-muted)]">
                {dict.privacyPasswordConfirmLabel}
              </span>
              <input
                type="password"
                autoComplete="new-password"
                value={confirmPwd}
                onChange={(e) => {
                  setConfirmPwd(e.target.value);
                  if (error) {
                    setError(null);
                  }
                }}
                placeholder={dict.privacyPasswordPlaceholder}
                style={{
                  backgroundColor: 'var(--bsb-surface-subtle)',
                  borderColor: 'var(--bsb-border-strong)',
                }}
                className="bsb-input w-full h-9 px-3 rounded-lg border text-[var(--bsb-fg)] outline-none"
              />
            </label>

            {showBindPinOption ? (
              <label className="flex items-center gap-2 text-[12px] text-[var(--bsb-muted)] cursor-pointer select-none pt-0.5">
                <input
                  type="checkbox"
                  checked={bindPin}
                  onChange={(e) => setBindPin(e.target.checked)}
                  className="accent-[var(--bsb-accent)] cursor-pointer"
                />
                <span>{dict.privacySetupBindPinOption}</span>
              </label>
            ) : null}
          </>
        ) : null}

        {error ? (
          <div
            style={{ backgroundColor: 'var(--bsb-danger-soft)', color: 'var(--bsb-danger)' }}
            className="rounded-lg px-3 py-2 text-[11.5px] leading-snug"
          >
            {error}
          </div>
        ) : null}

        {!isSetup && webAuthnBound && onTriggerSystemPin ? (
          <button
            type="button"
            disabled={busy || pinBusy}
            onClick={handleSystemPin}
            style={{
              backgroundColor: 'var(--bsb-surface-subtle)',
              borderColor: 'var(--bsb-border-strong)',
            }}
            className="bsb-btn w-full h-9 px-3 rounded-xl border text-[12.5px] font-medium inline-flex items-center justify-center gap-2 cursor-pointer hover:border-[var(--bsb-accent)] disabled:opacity-50"
          >
            {pinBusy ? <Loader2 size={14} className="animate-spin" /> : <Fingerprint size={15} className="text-[var(--bsb-accent)]" />}
            <span>{pinBusy ? dict.privacySystemPinChecking : dict.privacyUseSystemPin}</span>
          </button>
        ) : null}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            style={{ borderColor: 'var(--bsb-border-strong)' }}
            className="bsb-btn px-3.5 py-1.5 rounded-lg border text-[12.5px] text-[var(--bsb-muted)] hover:text-[var(--bsb-fg)] cursor-pointer"
          >
            {dict.cancel}
          </button>
          <button
            type="submit"
            disabled={busy || pinBusy}
            style={{
              backgroundColor: 'var(--bsb-accent)',
              color: 'var(--bsb-accent-fg)',
            }}
            className="bsb-btn px-4 py-1.5 rounded-lg text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {busy ? <Loader2 size={13} className="animate-spin" /> : null}
            <span>{isSetup ? dict.privacySetupAndMark : dict.privacyVerifyBtn}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
