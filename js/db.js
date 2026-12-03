// On-device storage (IndexedDB). Everything the app keeps lives here:
//   kv       : small settings (login, study list, selection, last sync)
//   studies  : imported studies, parsed into chapters
//   records  : right/wrong counts per position + move

import { positionKey } from './pgn.js';

const DB_NAME = 'drills';
const DB_VERSION = 1;
const STORES = ['kv', 'studies', 'records'];

let dbPromise;
function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        for (const name of STORES) {
          if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

async function run(store, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const get = (store, key) => run(store, 'readonly', (s) => s.get(key));
export const getAll = (store) => run(store, 'readonly', (s) => s.getAll());
export const put = (store, key, value) => run(store, 'readwrite', (s) => s.put(value, key));
export const del = (store, key) => run(store, 'readwrite', (s) => s.delete(key));
export const clear = (store) => run(store, 'readwrite', (s) => s.clear());

/** Ask the browser not to evict our data when the device is low on space. */
export async function requestPersistence() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch { /* not supported: fine */ }
}

// --- Practice record ---------------------------------------------------------
// Keyed by position + move (not by chapter), so editing or reordering studies
// on Lichess doesn't reset it.

export const recordKey = (fen, uci) => `${positionKey(fen)}|${uci}`;

export async function getRecord(fen, uci) {
  return (await get('records', recordKey(fen, uci))) || { right: 0, wrong: 0, last: null };
}

export async function addAttempt(fen, uci, correct) {
  const key = recordKey(fen, uci);
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('records', 'readwrite');
    const store = tx.objectStore('records');
    const req = store.get(key);
    let rec;
    req.onsuccess = () => {
      rec = req.result || { right: 0, wrong: 0, last: null };
      if (correct) rec.right++; else rec.wrong++;
      rec.last = Date.now();
      store.put(rec, key);
    };
    tx.oncomplete = () => resolve(rec);
    tx.onerror = () => reject(tx.error);
  });
}
