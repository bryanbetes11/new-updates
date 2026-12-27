import { isDesktopLayout } from './usePhoneLayout';
import { useLayoutEffect, useRef, type RefObject } from 'react';
import { usePresence } from 'framer-motion';

type Origin = { element: HTMLElement; rect: DOMRect; radius: number };
let launch: Origin | undefined;
let expiry: number;

// Capture before the React handler can unmount a menu or replace a route.
// A keyboard activation also dispatches a click on its button.
export function captureGlassOrigin(event: MouseEvent) {
  const element = event.target instanceof Element
    ? event.target.closest<HTMLElement>('button, [role="button"], [aria-haspopup="dialog"]')
    : null;
  rememberGlassOrigin(element);
}

export function rememberGlassOrigin(element: HTMLElement | null) {
  window.clearTimeout(expiry);
  launch = undefined;
  if (isDesktopLayout() || !element || element.matches(':disabled, [aria-disabled="true"]')) return;
  const rect = element.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const radius = Math.min(parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0, rect.height / 2, rect.width / 2);
  launch = { element, rect, radius };
  // Allow route transitions and asynchronous button handlers to settle.
  expiry = window.setTimeout(() => { launch = undefined; }, element.matches('[aria-haspopup="dialog"]') ? 1200 : 350);
}

export const glassExitMs = 250;
export function glassExitDuration() {
  return isDesktopLayout() || window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : glassExitMs;
}

export function useGlassOrigin(ref: RefObject<HTMLElement>, phase?: 'open' | 'closing') {
  const source = useRef<Origin>();
  useLayoutEffect(() => {
    const panel = ref.current;
    if (isDesktopLayout() || !phase || !panel) {
      source.current = undefined;
      return;
    }
    // Keep one origin per dialog, including while a child dialog is open.
    if (phase === 'open') {
      source.current = launch ?? source.current;
      launch = undefined;
    }
    const origin = source.current;
    let resize: ResizeObserver | undefined;
    if (origin) {
      const live = origin.element.isConnected && origin.element.getBoundingClientRect();
      const button = live && live.width && live.height && live.bottom > 0 && live.top < window.innerHeight
        ? live : origin.rect;
      // Async content can change the final size during the spring. Subtract
      // the current translation so a resize never measures the animation itself.
      const measure = () => {
        const bounds = panel.getBoundingClientRect();
        const { offsetWidth: width, offsetHeight: height } = panel;
        if (!width || !height) return;
        const [tx, ty] = (getComputedStyle(panel).translate || '').split(' ').map(parseFloat);
        const dx = button.left - bounds.left + (button.width - bounds.width) / 2 + (tx || 0);
        const dy = button.top - bounds.top + (button.height - bounds.height) / 2 + (ty || 0);
        panel.style.setProperty('--launch-offset', dx + 'px ' + dy + 'px');
        panel.style.setProperty('--launch-scale', button.width / width + ' ' + button.height / height);
      };
      measure();
      panel.style.setProperty('--launch-radius', (100 * origin.radius / button.width) + '% / ' + (100 * origin.radius / button.height) + '%');
      panel.dataset.fromButton = '';
      if (phase === 'open' && typeof ResizeObserver !== 'undefined') {
        resize = new ResizeObserver(measure);
        resize.observe(panel);
      }
    }
    panel.style.setProperty('--glass-exit', glassExitMs + 'ms');
    panel.dataset.glassPhase = phase;
    return () => {
      resize?.disconnect();
      delete panel.dataset.glassPhase;
      delete panel.dataset.fromButton;
      panel.style.removeProperty('--launch-offset');
      panel.style.removeProperty('--launch-scale');
      panel.style.removeProperty('--launch-radius');
    };
  }, [ref, phase]);
}

// Standalone popovers use AnimatePresence instead of the shared modal stack.
export function useGlassPresence(ref: RefObject<HTMLElement>, positioned = true) {
  const [present, remove] = usePresence();
  const removeRef = useRef(remove);
  useLayoutEffect(() => { removeRef.current = remove; });
  useGlassOrigin(ref, !positioned ? undefined : present ? 'open' : 'closing');
  useLayoutEffect(() => {
    if (present) return;
    const timer = window.setTimeout(() => removeRef.current?.(), glassExitDuration());
    return () => window.clearTimeout(timer);
  }, [present]);
}
