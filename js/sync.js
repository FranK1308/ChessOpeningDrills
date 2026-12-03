// Keeps the imported studies in step with Lichess.
//
// kv 'auth'      : { token, expiresAt, username }
// kv 'studyList' : { fetchedAt, studies: [{ id, name, createdAt, updatedAt }] }   (everything on Lichess)
// kv 'selected'  : [studyId, ...]                                                (what the user ticked)
// kv 'lastSync'  : { at, updated, error }
// studies/<id>   : { id, name, updatedAt, syncedAt, parserVersion, missing, chapters }

import * as db from './db.js';
import * as lichess from './lichess.js';
import { parseStudyPgn, PARSER_VERSION } from './pgn.js';

let running = null;

/**
 * Sync with Lichess. Every selected study is downloaded and compared with the saved copy
 * (Lichess's "updatedAt" doesn't reliably change on every edit, so it isn't trusted).
 * Only studies whose content changed are re-parsed and saved. Concurrent calls share one run.
 * onProgress({ done, total, name }) is called before each download.
 */
export function sync(opts = {}) {
  if (!running) running = doSync(opts).finally(() => { running = null; });
  return running;
}

export const isSyncing = () => running !== null;

async function doSync({ onProgress } = {}) {
  const auth = await db.get('kv', 'auth');
  if (!auth) throw new lichess.AuthError('Not logged in.');

  try {
    const list = await lichess.listStudies(auth.token, auth.username);
    await db.put('kv', 'studyList', { fetchedAt: Date.now(), studies: list });

    const selected = (await db.get('kv', 'selected')) || [];
    const onLichess = new Map(list.map((s) => [s.id, s]));
    const toCheck = [];

    for (const id of selected) {
      const meta = onLichess.get(id);
      if (meta) { toCheck.push(meta); continue; }
      // Deleted on Lichess (or made inaccessible): keep the last copy, but flag it.
      const cached = await db.get('studies', id);
      if (cached && !cached.missing) await db.put('studies', id, { ...cached, missing: true });
    }

    // One request at a time, as Lichess asks.
    let changed = 0;
    for (const [i, meta] of toCheck.entries()) {
      onProgress?.({ done: i, total: toCheck.length, name: meta.name });
      const pgn = await lichess.getStudyPgn(auth.token, meta.id);
      const hash = await sha256(pgn);
      const cached = await db.get('studies', meta.id);
      const same = cached && !cached.missing && cached.pgnHash === hash && cached.parserVersion === PARSER_VERSION;
      if (same) {
        await db.put('studies', meta.id, { ...cached, name: meta.name, updatedAt: meta.updatedAt, syncedAt: Date.now() });
        continue;
      }
      await db.put('studies', meta.id, {
        id: meta.id,
        name: meta.name,
        updatedAt: meta.updatedAt,
        syncedAt: Date.now(),
        parserVersion: PARSER_VERSION,
        pgnHash: hash,
        missing: false,
        chapters: parseStudyPgn(pgn),
      });
      changed++;
    }

    // Studies that were unticked: drop the local copy (practice records stay).
    const keep = new Set(selected);
    for (const s of await db.getAll('studies')) {
      if (!keep.has(s.id)) await db.del('studies', s.id);
    }

    const result = { at: Date.now(), updated: changed, error: null };
    await db.put('kv', 'lastSync', result);
    return result;
  } catch (err) {
    const prev = (await db.get('kv', 'lastSync')) || {};
    await db.put('kv', 'lastSync', { ...prev, error: err.message, errorAt: Date.now() });
    throw err;
  }
}

// --- Login / logout ----------------------------------------------------------

/** Called on app start: completes a login if we just came back from Lichess. */
export async function completeLoginIfReturning() {
  const url = new URL(location.href);
  let tokenInfo;
  try {
    tokenInfo = await lichess.finishLogin(url);
  } finally {
    if (url.searchParams.has('code') || url.searchParams.has('error')) {
      history.replaceState(null, '', url.pathname + url.hash); // tidy the address bar
    }
  }
  if (!tokenInfo) return false;
  const account = await lichess.getAccount(tokenInfo.token);
  await db.put('kv', 'auth', { ...tokenInfo, username: account.username });
  return true;
}

async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Log out: revoke the token and remove imported studies. Practice records stay. */
export async function logout() {
  const auth = await db.get('kv', 'auth');
  if (auth) await lichess.revokeToken(auth.token);
  for (const key of ['auth', 'studyList', 'selected', 'lastSync']) await db.del('kv', key);
  await db.clear('studies');
}
