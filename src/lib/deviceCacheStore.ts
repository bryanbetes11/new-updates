export interface DeviceSnapshotRow {
  key: string;
  scope: string;
  value: unknown;
  savedAt: number;
  bytes: number;
}

export interface DeviceSnapshotStorage {
  reset(scope: string, keys?: string[]): Promise<void>;
  rows(): Promise<DeviceSnapshotRow[]>;
  put(row: DeviceSnapshotRow, removeKeys: string[]): Promise<void>;
}

export const DEVICE_SNAPSHOT_MAX_BYTES = 32 * 1024 * 1024;
const MAX_ENTRY_BYTES = 8 * 1024 * 1024;
const MAX_ENTRIES = 512;

// iOS and the web use short-lived snapshots in the current app session only. Reuse the
// same size limits, request invalidation and account checks as the disk store.
export function createSessionSnapshotCache(now = Date.now) {
  const rows = new Map<string, DeviceSnapshotRow>();
  let owner: string | null = null;
  const store = createDeviceSnapshotCache({
    async rows() {
      const cutoff = now() - 5 * 60_000;
      for (const [key, row] of rows) if (row.savedAt < cutoff) rows.delete(key);
      return [...rows.values()];
    },
    async put(row, removeKeys) {
      if (row.scope !== owner) return;
      removeKeys.forEach(key => rows.delete(key));
      rows.set(row.key, row);
    },
    async reset(scope, keys) {
      if (scope !== owner) return;
      if (keys) keys.forEach(key => rows.delete(key));
      else rows.clear();
    },
  }, now);
  return {
    ...store,
    // The first render after a tab change can use the session copy. Invalidate
    // synchronously so a pending clear cannot expose an old value for one frame.
    peek<T>(scope: string | null, key: string): T | undefined {
      if (!scope || scope !== owner) return;
      const row = rows.get(JSON.stringify([scope, key]));
      const time = now();
      if (row && row.savedAt <= time && time - row.savedAt <= 5 * 60_000) return row.value as T;
    },
    clear(scope: string | null, keys?: string[]) {
      if (scope && scope === owner) {
        if (keys) keys.forEach(key => rows.delete(JSON.stringify([scope, key])));
        else rows.clear();
      }
      return store.clear(scope, keys);
    },
    activate(scope: string | null) {
      if (scope !== owner) rows.clear();
      owner = scope;
      return store.activate(scope);
    },
  };
}

/** Account namespaces persist across sign-out; a synchronous epoch revokes in-flight access. */
export function createDeviceSnapshotCache(storage: DeviceSnapshotStorage, now = Date.now) {
  let activeScope: string | null = null;
  let readyScope: string | null = null;
  let epoch = 0;
  let tail: Promise<unknown> = Promise.resolve();
  function queue<T>(operation: () => Promise<T>, fallback: T): Promise<T> {
    const result = tail.then(operation).catch(() => fallback);
    tail = result;
    return result;
  }
  function activate(scope: string | null) {
    if (scope === activeScope && scope === readyScope && scope !== null) return tail.then(() => undefined);
    activeScope = scope;
    readyScope = null;
    epoch += 1;
    const capturedEpoch = epoch;
    return queue(async () => {
      if (capturedEpoch === epoch) readyScope = scope;
    }, undefined);
  }
  function read<T>(scope: string | null, key: string): Promise<{ value: T; savedAt: number } | null> {
    const capturedEpoch = epoch;
    return queue(async () => {
      if (!scope || scope !== activeScope || scope !== readyScope || capturedEpoch !== epoch) return null;
      const row = (await storage.rows()).find(entry => entry.scope === scope && entry.key === JSON.stringify([scope, key]));
      if (scope !== activeScope || capturedEpoch !== epoch || !row || !Number.isFinite(row.savedAt)
        || row.savedAt > now()) return null;
      return { value: row.value as T, savedAt: row.savedAt };
    }, null);
  }
  function list<T>(scope: string | null, prefix: string): Promise<Array<{ key: string; value: T; savedAt: number }>> {
    const capturedEpoch = epoch;
    return queue(async () => {
      if (!scope || scope !== activeScope || scope !== readyScope || capturedEpoch !== epoch) return [];
      const rows = await storage.rows();
      if (scope !== activeScope || capturedEpoch !== epoch) return [];
      return rows.flatMap(row => {
        if (row.scope !== scope || !Number.isFinite(row.savedAt) || row.savedAt > now()) return [];
        try {
          const identity: unknown = JSON.parse(row.key);
          if (!Array.isArray(identity) || identity.length !== 2 || identity[0] !== scope || typeof identity[1] !== 'string' || !identity[1].startsWith(prefix)) return [];
          return [{ key: identity[1], value: row.value as T, savedAt: row.savedAt }];
        } catch { return []; }
      }).sort((a, b) => b.savedAt - a.savedAt);
    }, []);
  }
  function write<T>(scope: string | null, key: string, value: T) {
    const capturedEpoch = epoch;
    // Detach from caller-owned objects before entering the asynchronous queue.
    let row: DeviceSnapshotRow;
    if (!scope) return Promise.resolve();
    try {
      const json = JSON.stringify(value);
      const bytes = new TextEncoder().encode(json).byteLength;
      if (!json || bytes > MAX_ENTRY_BYTES) return Promise.resolve();
      row = { key: JSON.stringify([scope, key]), scope, value: JSON.parse(json), bytes, savedAt: now() };
    } catch { return Promise.resolve(); }
    return queue(async () => {
      if (!scope || scope !== activeScope || scope !== readyScope || capturedEpoch !== epoch) return;
      const rows = await storage.rows();
      if (scope !== activeScope || capturedEpoch !== epoch) return;
      const keep = rows.filter(entry => entry.key !== row.key && Number.isFinite(entry.savedAt))
        .sort((a, b) => b.savedAt - a.savedAt);
      let bytes = row.bytes;
      const retained = new Set<string>([row.key]);
      for (const entry of keep) {
        if (retained.size >= MAX_ENTRIES || bytes + entry.bytes > DEVICE_SNAPSHOT_MAX_BYTES) continue;
        bytes += entry.bytes;
        retained.add(entry.key);
      }
      await storage.put(row, rows.filter(entry => !retained.has(entry.key)).map(entry => entry.key));
    }, undefined);
  }
  function clear(scope: string | null, keys?: string[]) {
    if (!scope || scope !== activeScope) return Promise.resolve();
    epoch += 1;
    readyScope = null;
    const capturedEpoch = epoch;
    return queue(async () => {
      if (scope === activeScope) {
        await storage.reset(scope, keys?.map(key => JSON.stringify([scope, key])));
        if (capturedEpoch === epoch) readyScope = scope;
      }
      return true;
    }, false).then(success => { if (!success) throw new Error('Could not clear saved data'); });
  }
  return { activate, read, list, write, clear };
}
