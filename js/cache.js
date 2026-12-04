// The last loaded data for each Uzum key, kept in this browser (IndexedDB): the cabinet opens at once with it
// and refreshes from Uzum in the background. Logging out clears it.
const DB = 'hisob', STORE = 'cache';

function open() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function run(mode, fn) {
  const db = await open();
  return new Promise(res => {
    const t = db.transaction(STORE, mode), req = fn(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); res(req ? req.result : null); };
    t.onerror = t.onabort = () => { db.close(); res(null); };
  });
}

// The key itself is never stored: entries are found by a hash of it.
export async function keyFor(token) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('hisob:' + token));
  return [...new Uint8Array(b)].slice(0, 12).map(x => x.toString(16).padStart(2, '0')).join('');
}

export const cache = {
  async get(k) { try { return k ? await run('readonly', s => s.get(k)) : null; } catch { return null; } },
  async set(k, v) { try { if (k) await run('readwrite', s => s.put(v, k)); } catch { /* storage full or private mode: work without a cache */ } },
  async clear() { try { await run('readwrite', s => s.clear()); } catch { /* nothing to clear */ } },
};
