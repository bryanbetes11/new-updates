import { matchesLibraryQuery, pageSize, type LibraryChart, type LibraryInput, type LibraryScope } from './chartLibrary';

// Local review runs alongside an authenticated, read-only production session.
// Keep even large .sbp imports in a separate, account-scoped browser database.
function localRows<T>(scope: LibraryScope, write: boolean, apply: (rows: LibraryChart[]) => T) {
  const key = JSON.stringify([scope.orgId, scope.userId]);
  return new Promise<T>((resolve, reject) => {
    const request = indexedDB.open('servesync-chart-preview', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('collections');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('collections', write ? 'readwrite' : 'readonly');
      db.close();
      const store = tx.objectStore('collections');
      const read = store.get(key);
      let result: T;
      read.onsuccess = () => {
        const rows: LibraryChart[] = read.result || [];
        result = apply(rows);
        if (write) store.put(rows, key);
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(new Error('Could not open or save local charts. Check browser storage.'));
    };
  });
}

export function searchLocal(scope: LibraryScope, query: string, page: number) {
  return localRows(scope, false, rows => {
    const matches = rows.filter(row => matchesLibraryQuery(row, query));
    const items = matches.slice(page * pageSize, (page + 1) * pageSize)
      .map(({ id, title, artist, song_key, created_at }) => ({ id, title, artist, song_key, created_at }));
    return { items, total: matches.length };
  });
}

export function getLocal(scope: LibraryScope, id: string) {
  return localRows(scope, false, rows => rows.find(row => row.id === id));
}

export function addLocal(scope: LibraryScope, batch: LibraryInput[]) {
  return localRows(scope, true, rows => {
    const identity = (row: LibraryInput) => JSON.stringify([row.title, row.artist, row.song_key, row.chordpro_text]);
    const seen = new Set(rows.map(identity));
    const fresh = batch.filter(row => {
      const key = identity(row);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    rows.unshift(...fresh.map(row => ({ ...row, id: crypto.randomUUID(), created_at: new Date().toISOString() })));
    return fresh.length;
  });
}

export function removeLocal(scope: LibraryScope, id: string) {
  return localRows(scope, true, rows => {
    const index = rows.findIndex(row => row.id === id);
    if (index >= 0) rows.splice(index, 1);
    return index >= 0;
  });
}
