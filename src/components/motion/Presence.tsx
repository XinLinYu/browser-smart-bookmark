import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react';

export type MotionVariant =
  | 'view'
  | 'card'
  | 'backdrop'
  | 'modal'
  | 'dock'
  | 'banner'
  | 'popover'
  | 'flyout'
  | 'folder-dropdown'
  | 'dropdown';

export type PresenceState = 'entering' | 'entered' | 'exiting';

const DEFAULT_EXIT_MS: Record<MotionVariant, number> = {
  view: 130,
  card: 180,
  backdrop: 150,
  modal: 150,
  dock: 170,
  banner: 150,
  popover: 130,
  flyout: 130,
  'folder-dropdown': 130,
  dropdown: 140,
};

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Delays unmounting until the CSS Bezier exit animation finishes.
 * Rapid re-entry cancels the pending unmount immediately without queueing.
 */
export function usePresence(present: boolean, exitMs = 160): { mounted: boolean; state: PresenceState } {
  const [mounted, setMounted] = useState(present);
  const [state, setState] = useState<PresenceState>(present ? 'entering' : 'exiting');
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    if (present) {
      setMounted(true);
      setState('entering');
      return;
    }

    if (!mounted) {
      return;
    }

    if (exitMs <= 0 || prefersReducedMotion()) {
      setMounted(false);
      return;
    }

    setState('exiting');
    timerRef.current = window.setTimeout(() => {
      setMounted(false);
      timerRef.current = null;
    }, exitMs);

    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [exitMs, mounted, present]);

  return { mounted, state };
}

/**
 * Keeps the last non-null value alive while its exit animation plays so dialogs,
 * toasts, and flyouts never flash empty content while fading out.
 */
export function useRetainedValue<T>(value: T | null, mounted: boolean): T | null {
  const retainedRef = useRef<T | null>(value);
  if (value !== null) {
    retainedRef.current = value;
  }
  if (!mounted) {
    retainedRef.current = null;
    return null;
  }
  return value ?? retainedRef.current;
}

/**
 * Capped stagger style for grid/list entrances (caps at 12 visible items so large lists stay snappy).
 */
export function getStaggerStyle(index: number, stepMs = 24, maxItems = 12): CSSProperties {
  const delay = Math.min(index, maxItems) * stepMs;
  return { '--bsb-stagger': `${delay}ms` } as CSSProperties;
}

interface PresenceProps {
  readonly present: boolean;
  readonly variant: MotionVariant;
  readonly exitMs?: number;
  readonly className?: string;
  readonly style?: CSSProperties;
  readonly children: ReactNode;
}

export function Presence({ present, variant, exitMs, className, style, children }: PresenceProps) {
  const resolvedExit = exitMs ?? DEFAULT_EXIT_MS[variant];
  const { mounted, state } = usePresence(present, resolvedExit);
  if (!mounted) {
    return null;
  }
  return (
    <div
      data-bsb-motion={variant}
      data-bsb-state={state}
      style={style}
      className={className ? `bsb-motion ${className}` : 'bsb-motion'}
    >
      {children}
    </div>
  );
}

interface CollapseProps {
  readonly open: boolean;
  readonly unmountOnExit?: boolean;
  readonly durationMs?: number;
  readonly className?: string;
  readonly innerClassName?: string;
  readonly children: ReactNode;
}

/**
 * Smooth CSS Grid 0fr <-> 1fr expand/collapse with optional unmount after exit.
 */
export function Collapse({
  open,
  unmountOnExit = true,
  durationMs = 240,
  className,
  innerClassName,
  children,
}: CollapseProps) {
  const { mounted } = usePresence(open, unmountOnExit ? durationMs : 0);
  const [renderedOpen, setRenderedOpen] = useState(open);

  useEffect(() => {
    if (!open) {
      setRenderedOpen(false);
      return;
    }
    if (prefersReducedMotion()) {
      setRenderedOpen(true);
      return;
    }
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        setRenderedOpen(true);
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) {
        window.cancelAnimationFrame(raf2);
      }
    };
  }, [open, mounted]);

  if (unmountOnExit && !mounted) {
    return null;
  }

  return (
    <div
      data-collapsed={renderedOpen ? 'false' : 'true'}
      className={className ? `bsb-collapse ${className}` : 'bsb-collapse'}
    >
      <div className={innerClassName ? `bsb-collapse-inner ${innerClassName}` : 'bsb-collapse-inner'}>
        {children}
      </div>
    </div>
  );
}

/**
 * Interruptible tab/view key transition: plays a brief exit on the outgoing view,
 * then enters the newest requested key without ever queueing intermediate clicks.
 */
export function useAnimatedKey<K extends string>(
  targetKey: K,
  exitMs = 120,
): { renderedKey: K; state: PresenceState } {
  const [renderedKey, setRenderedKey] = useState<K>(targetKey);
  const [state, setState] = useState<PresenceState>('entering');
  const pendingRef = useRef<K>(targetKey);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    pendingRef.current = targetKey;
    if (targetKey === renderedKey) {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setState('entering');
      return;
    }

    if (exitMs <= 0 || prefersReducedMotion()) {
      setRenderedKey(targetKey);
      setState('entering');
      return;
    }

    setState('exiting');
    if (timerRef.current !== null) {
      return;
    }

    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setRenderedKey(pendingRef.current);
      setState('entering');
    }, exitMs);
  }, [exitMs, renderedKey, targetKey]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    },
    [],
  );

  return { renderedKey, state };
}
