const LINE_HEIGHT_PX = 32;
const DAMPING_TIME_CONSTANT_MS = 65;
const WHEEL_GAIN = 1.15;

function normalizeWheelDelta(delta: number, deltaMode: number, pageSize: number): number {
  if (deltaMode === WheelEvent.DOM_DELTA_LINE) {
    return delta * LINE_HEIGHT_PX;
  }
  if (deltaMode === WheelEvent.DOM_DELTA_PAGE) {
    return delta * Math.max(240, pageSize * 0.8);
  }
  return delta;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export interface HorizontalWheelOptions {
  readonly getScrollElement: () => HTMLElement | null;
  readonly canScrollHorizontally?: () => boolean;
}

/**
 * Attaches a non-passive wheel listener to containerEl that unconditionally blocks
 * wheel pass-through to the host page and applies damped rAF smoothing for horizontal scrolling.
 */
export function attachSmoothHorizontalWheel(
  containerEl: HTMLElement,
  options: HorizontalWheelOptions,
): () => void {
  let targetScrollLeft = 0;
  let rafId: number | null = null;
  let lastFrameTime = 0;

  const stopAnimation = () => {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const stepAnimation = (now: number) => {
    const el = options.getScrollElement();
    if (!el) {
      rafId = null;
      return;
    }
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const clampedTarget = Math.max(0, Math.min(maxScroll, targetScrollLeft));
    const current = el.scrollLeft;
    const diff = clampedTarget - current;

    if (Math.abs(diff) < 0.6) {
      el.scrollLeft = clampedTarget;
      rafId = null;
      return;
    }

    const dt = Math.min(48, Math.max(4, now - lastFrameTime));
    lastFrameTime = now;
    const factor = 1 - Math.exp(-dt / DAMPING_TIME_CONSTANT_MS);
    el.scrollLeft = current + diff * factor;
    rafId = window.requestAnimationFrame(stepAnimation);
  };

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (options.canScrollHorizontally && !options.canScrollHorizontally()) {
      return;
    }

    const el = options.getScrollElement();
    if (!el) {
      return;
    }
    const maxScroll = el.scrollWidth - el.clientWidth;
    if (maxScroll <= 0) {
      return;
    }

    const horizontalDominant = Math.abs(e.deltaX) > Math.abs(e.deltaY);
    const rawDelta = horizontalDominant ? e.deltaX : e.deltaY;
    if (rawDelta === 0) {
      return;
    }

    const delta = normalizeWheelDelta(rawDelta, e.deltaMode, el.clientWidth);
    const isFineTrackpadHorizontal =
      horizontalDominant && e.deltaMode === WheelEvent.DOM_DELTA_PIXEL && Math.abs(e.deltaX) < 40;

    if (prefersReducedMotion() || isFineTrackpadHorizontal) {
      stopAnimation();
      const next = Math.max(0, Math.min(maxScroll, el.scrollLeft + delta));
      el.scrollLeft = next;
      targetScrollLeft = next;
      return;
    }

    const base = rafId !== null ? targetScrollLeft : el.scrollLeft;
    targetScrollLeft = Math.max(0, Math.min(maxScroll, base + delta * WHEEL_GAIN));

    if (rafId === null) {
      lastFrameTime = performance.now();
      rafId = window.requestAnimationFrame(stepAnimation);
    }
  };

  containerEl.addEventListener('wheel', onWheel, { passive: false });
  return () => {
    stopAnimation();
    containerEl.removeEventListener('wheel', onWheel);
  };
}
