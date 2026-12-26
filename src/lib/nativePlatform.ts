import { Capacitor } from '@capacitor/core';

export function isNativeApp() {
  return Capacitor.isNativePlatform();
}

// Android uses its existing offline store and loading flow.
export function usesSessionLists() {
  return Capacitor.getPlatform() !== 'android';
}
