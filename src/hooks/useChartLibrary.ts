import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import type { LibraryPage } from '../lib/chartLibrary';
import { searchLibrary } from '../lib/chartLibraryApi';

export function useLibraryScope() {
  const { user, profile, loading, offlineMode } = useAuth();
  const userId = user?.id;
  const orgId = profile?.org_id;
  return useMemo(() => !loading && !offlineMode && userId && orgId && profile?.id === userId
    ? { userId, orgId } : null, [userId, orgId, profile?.id, loading, offlineMode]);
}

export function useChartLibrary(query: string, enabled: boolean, page = 0) {
  const scope = useLibraryScope();
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<LibraryPage & { identity: string; error?: string }>();
  const identity = JSON.stringify([scope, query, page, revision, enabled]);
  useEffect(() => {
    if (!enabled || !scope) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void searchLibrary(scope, query, page).then(data => {
        if (active) setResult({ ...data, identity });
      }, () => {
        if (active) setResult({ items: [], total: 0, identity, error: 'Could not load uploaded charts.' });
      });
    }, query.trim() ? 180 : 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [enabled, identity, page, query, scope]);
  const current = result?.identity === identity ? result : undefined;
  return { scope, items: current?.items || [], total: current?.total ?? 0, error: current?.error,
    loading: !!(scope && enabled && !current), refresh: () => setRevision(value => value + 1) };
}
