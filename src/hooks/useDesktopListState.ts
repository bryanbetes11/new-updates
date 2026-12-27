import { useLayoutEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useDesktopLayout } from './usePhoneLayout';

// Keep list context only for a return to the same history entry. Search text
// and scroll offsets stay in memory, outside the URL and synced preferences.
const entries = new Map<string, Map<string, string | number>>();

function useListKey() {
  const desktop = useDesktopLayout();
  const { user, profile } = useAuth();
  const { pathname, key } = useLocation();
  return desktop && user && profile?.org_id ? JSON.stringify([user.id, profile.org_id, pathname, key]) : null;
}

function save(key: string, field: string, value: string | number) {
  const entry = entries.get(key) ?? new Map<string, string | number>();
  entry.set(field, value);
  entries.set(key, entry);
  if (entries.size > 20) entries.delete(entries.keys().next().value!);
}

export function useDesktopListState<T extends string>(field: string, fallback: T) {
  const key = useListKey();
  const state = useState<T>(() => {
    const saved = key ? entries.get(key)?.get(field) : undefined;
    return typeof saved === 'string' ? saved as T : fallback;
  });
  const [value] = state;
  useLayoutEffect(() => {
    if (key) save(key, field, value);
  }, [field, key, value]);
  return state;
}

export function useDesktopListScroll(ready: boolean) {
  const key = useListKey();
  useLayoutEffect(() => {
    if (!key || !ready) return;
    const top = entries.get(key)?.get('scroll');
    // A route's loading fallback can shorten the page before React cleans up
    // the list. Remember the last visible position while it is still mounted.
    const remember = () => save(key, 'scroll', window.scrollY);
    const frame = requestAnimationFrame(() => {
      if (typeof top === 'number') window.scrollTo({ top, behavior: 'instant' });
      window.addEventListener('scroll', remember, { passive: true });
    });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', remember);
    };
  }, [key, ready]);
}
