import { useSyncExternalStore } from 'react';
import { isNativeApp } from '../lib/nativePlatform';
import { isDesktopApp } from '../lib/desktopPlatform';

// Installed PWAs and browser tabs share the same responsive layout. A short
// landscape phone keeps its controls when it crosses the tablet breakpoint.
const phoneQuery = '(max-width: 767px), (max-width: 1023px) and (max-height: 600px) and (pointer: coarse)';
const subscribers = new Set<() => void>();

export function initializePhoneLayout() {
  const root = document.documentElement;
  const viewport = window.matchMedia(phoneQuery);
  const web = !isNativeApp() && !isDesktopApp() && root.dataset.ipadLayout !== 'true';
  const update = () => {
    root.toggleAttribute('data-phone-layout', root.hasAttribute('data-iphone-app') || (web && viewport.matches));
    subscribers.forEach(notify => notify());
  };
  update();
  viewport.addEventListener('change', update);
  return () => viewport.removeEventListener('change', update);
}

function subscribe(notify: () => void) {
  subscribers.add(notify);
  return () => { subscribers.delete(notify); };
}

function phoneLayout() {
  return document.documentElement.hasAttribute('data-phone-layout');
}

export function usePhoneLayout() {
  return useSyncExternalStore(subscribe, phoneLayout);
}
