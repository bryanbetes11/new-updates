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
  const desktop = window.matchMedia('(min-width: 1024px)');
  const web = !isNativeApp() && !isDesktopApp() && root.dataset.ipadLayout !== 'true';
  const update = () => {
    root.toggleAttribute('data-phone-layout', root.hasAttribute('data-iphone-app') || (web && viewport.matches));
    root.toggleAttribute('data-desktop-layout', desktop.matches && !isNativeApp() && root.dataset.ipadLayout !== 'true');
    subscribers.forEach(notify => notify());
  };
  update();
  viewport.addEventListener('change', update);
  desktop.addEventListener('change', update);
  return () => {
    viewport.removeEventListener('change', update);
    desktop.removeEventListener('change', update);
  };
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

export function isDesktopLayout() {
  return typeof document !== 'undefined' && document.documentElement.hasAttribute('data-desktop-layout');
}

export function useDesktopLayout() {
  return useSyncExternalStore(subscribe, isDesktopLayout);
}
