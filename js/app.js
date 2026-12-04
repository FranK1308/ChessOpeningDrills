// Drills: app shell, screens and navigation.
// Screens (hash routes): #/ home · #/choose study picker · #/account · #/preview… (see preview.js)
// · #/sets and #/set/<id|new> (practice sets, see sets.js)

import * as db from './db.js';
import * as syncer from './sync.js';
import * as preview from './preview.js';
import * as sets from './sets.js';
import { renderLines, leaveLines } from './lines.js';
import { renderPositions, renderStreaks, leavePositions } from './positions.js';
import { startLogin, AuthError, OfflineError } from './lichess.js';
import { esc, plural, initial, ago, ICONS, topbar } from './ui.js';
import { soundOn, setSoundOn, playMoveSound } from './sound.js';

const root = document.getElementById('app');

const state = {
  auth: null,          // { token, expiresAt, username }
  studyList: null,     // { fetchedAt, studies } everything on Lichess
  selected: [],        // ids the user ticked
  studies: [],         // imported studies (parsed)
  lastSync: null,
  syncing: null,       // { done, total, name } while a sync runs
  syncError: null,
  loginError: null,
  draft: null,         // Set of ids while the picker is open
  query: '',
  mySets: [],          // my own practice sets (recipes, see sets.js)
  activeSets: ['all'], // the selection Lines and Positions practice
};

// --- Boot ----------------------------------------------------------------------

async function boot() {
  let justLoggedIn = false;
  try {
    justLoggedIn = await syncer.completeLoginIfReturning();
  } catch (err) {
    state.loginError = err.message;
  }
  await loadState();
  if (justLoggedIn && state.selected.length === 0) location.hash = '#/choose';
  render();

  initHistory();
  // popstate also fires when stepping back to an entry with the same address (no hashchange then);
  // both can fire for one move, so onHashChange skips the second.
  window.addEventListener('hashchange', onHashChange);
  window.addEventListener('popstate', onHashChange);
  document.addEventListener('visibilitychange', () => {
    // A pinned app often resumes instead of reloading: sync again when it comes back.
    const stale = Date.now() - (state.lastSync?.at || 0) > 60_000;
    if (document.visibilityState === 'visible' && stale) runSync();
  });

  db.requestPersistence();
  if (state.auth) runSync();
  registerServiceWorker();
}

async function loadState() {
  state.auth = (await db.get('kv', 'auth')) || null;
  state.studyList = (await db.get('kv', 'studyList')) || null;
  state.selected = (await db.get('kv', 'selected')) || [];
  state.lastSync = (await db.get('kv', 'lastSync')) || null;
  state.studies = (await db.getAll('studies'))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  state.mySets = (await db.get('kv', 'mySets')) || [];
  const active = sets.cleanRefs((await db.get('kv', 'activeSets')) || ['all'], state.studies, state.mySets);
  state.activeSets = active.length ? active : ['all'];
}

const setsCtx = () => ({
  studies: state.studies,
  mySets: state.mySets,
  active: state.activeSets,
  saveActive: (refs) => { state.activeSets = refs; db.put('kv', 'activeSets', refs); },
  saveMySets: (list) => { state.mySets = list; db.put('kv', 'mySets', list); },
  removeActiveRef: (ref) => {
    const left = state.activeSets.filter((r) => r !== ref);
    state.activeSets = left.length ? left : ['all'];
    db.put('kv', 'activeSets', state.activeSets);
  },
});

async function runSync() {
  if (!state.auth || syncer.isSyncing()) return;
  state.syncing = { done: 0, total: 0, name: '' };
  state.syncError = null;
  render();
  try {
    await syncer.sync({ onProgress: (p) => { state.syncing = p; render(); } });
  } catch (err) {
    state.syncError = err;
  } finally {
    state.syncing = null;
    await loadState();
    render();
  }
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  // When a new version takes over, reload once so it shows right away
  // (not on the very first install, when there was no older version).
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !reloading) { reloading = true; location.reload(); }
  });
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
    .then((reg) => {
      // A pinned app often resumes instead of reloading: look for a new version then too.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') reg.update().catch(() => {});
      });
    })
    .catch(() => { /* app still works without it */ });
}

// --- Routing -------------------------------------------------------------------

// Back (Android back swipe, browser back) always goes to the parent screen, never back into a
// screen I came out of. The browser history is kept shaped like the screen tree:
// Home → screen (Lines, Practice sets, Preview, …) → sub-screen (a set, a study).
const normHash = (h) => (!h || h === '#' ? '#/' : h);
function parentHash(hash) {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (!parts.length) return null;
  if (parts.length > 1) return `#/${parts[0] === 'set' ? 'sets' : parts[0]}`;
  return '#/';
}
/** ['#/', '#/sets', '#/set/abc'] for '#/set/abc'. */
function chain(hash) {
  const out = [];
  for (let h = normHash(hash); h; h = parentHash(h)) out.unshift(h);
  return out;
}
let currentHash = '#/';

/** On start: put the parent screens under the current one, so back walks up from there. */
function initHistory() {
  currentHash = normHash(location.hash);
  const c = chain(currentHash);
  history.replaceState({ depth: 0 }, '', c[0]);
  c.slice(1).forEach((h, i) => history.pushState({ depth: i + 1 }, '', h));
}

let goingUp = false; // stepping back to a parent's entry: ignore events until we land there

function onHashChange() {
  const next = normHash(location.hash);
  if (goingUp) {
    if (history.state?.depth === undefined) return;
    goingUp = false;
  } else if (next === currentHash && history.state?.depth !== undefined) return; // already handled
  if (history.state?.depth === undefined) {
    // A new history entry (a link, or the app moving on, e.g. after saving a set).
    const up = chain(currentHash).indexOf(next);
    if (up !== -1 && next !== currentHash) {
      // Going up to a parent: step back to its entry instead, so no screen is left above it.
      goingUp = true;
      history.go(-(chain(currentHash).length - up));
      return; // landing there fires hashchange again
    }
    history.replaceState({ depth: chain(next).length - 1 }, '', next);
  }
  currentHash = next;
  onRouteChange();
  render();
  window.scrollTo(0, 0);
}

function route() {
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  return {
    name: parts[0] || 'home',
    arg: decodeURIComponent(parts[1] || ''),
    arg2: decodeURIComponent(parts[2] || ''),
  };
}

function onRouteChange() {
  const r = route();
  root.onclick = null; // screens that use a click handler set their own
  if (!(r.name === 'preview' && r.arg)) preview.leaveLine();
  if (r.name !== 'lines') leaveLines();
  if (r.name !== 'positions' && r.name !== 'streaks') leavePositions();
  // Unsaved set changes are dropped when leaving the sets screens (going to the editor keeps
  // the selection being made; coming back from the editor drops the edit).
  if (r.name === 'sets') sets.resetDrafts({ keepPick: true });
  else if (r.name !== 'set') sets.resetDrafts();
  if (r.name === 'choose') {
    state.draft = new Set(state.selected);
    state.query = '';
  } else {
    state.draft = null;
  }
}

function render() {
  if (!state.auth) return renderWelcome();
  const r = route();
  if (r.name === 'choose') return renderChoose();
  if (r.name === 'account') return renderAccount();
  if (r.name === 'preview') return renderPreview(r);
  if (r.name === 'lines') return renderLines(root, setsCtx());
  if (r.name === 'positions') return renderPositions(root, setsCtx());
  if (r.name === 'streaks') return renderStreaks(root, setsCtx());
  if (r.name === 'sets') return sets.renderSets(root, setsCtx());
  if (r.name === 'set') return sets.renderSetEditor(root, setsCtx(), r.arg || 'new');
  return renderHome();
}

function renderPreview(r) {
  if (!r.arg) return preview.renderStudies(root, state.studies);
  const study = state.studies.find((s) => s.id === r.arg);
  if (!study) { location.hash = '#/preview'; return; }
  return preview.renderLine(root, study);
}

// --- Screens ---------------------------------------------------------------------

function renderWelcome() {
  root.innerHTML = `
    <main class="welcome">
      <img src="icons/icon-192.png" alt="">
      <h1>Drills</h1>
      <p>Practice your chess opening repertoire, straight from your Lichess studies.</p>
      ${state.loginError ? `<div class="error-box">${esc(state.loginError)}</div>` : ''}
      <button class="btn primary block" id="login">Log in with Lichess</button>
      <p class="fine">Drills only asks to read your studies. Your login stays on this device.</p>
    </main>`;
  root.querySelector('#login').onclick = async (e) => {
    e.currentTarget.disabled = true;
    e.currentTarget.textContent = 'Opening Lichess…';
    await startLogin();
  };
}

function renderHome() {
  const n = state.studies.length;
  const practice = sets.summary(state.activeSets, state.studies, state.mySets);
  const modes = [
    { icon: ICONS.target, title: 'Lines', sub: 'Practice full lines', href: '#/lines' },
    { icon: ICONS.bolt, title: 'Streaks', sub: 'Find 3 moves in a row', href: '#/streaks' },
    { icon: ICONS.shuffle, title: 'Positions', sub: 'Find the best move', href: '#/positions' },
  ];
  root.innerHTML = `
    ${topbar({
      title: 'Chess Opening Drills',
      subtitle: statusLine(),
      right: `<a class="icon-btn" href="#/account" aria-label="Account"><span class="avatar">${esc(initial(state.auth.username))}</span></a>`,
    })}
    <main class="content">
      <h2 class="section-title">Practice options</h2>
      <div class="group">
        <a class="group-head" href="#/sets">
          <span class="mode-icon">${ICONS.layers}</span>
          <span class="grow">
            <span class="sub" style="display:block">Practicing from</span>
            <span class="title ellipsis" style="display:block">${esc(practice.label)}</span>
            <span class="sub" style="display:block">${plural(practice.count, 'line')}</span>
          </span>
          <span class="change" aria-label="Change practice sets">${ICONS.chevron}</span>
        </a>
        <div class="group-divider"><span>Used by</span></div>
        <div class="list tight">
          ${modes.map((m) => m.href ? `
            <a class="card" href="${m.href}">
              <span class="mode-icon">${m.icon}</span>
              <span class="grow"><span class="title">${m.title}</span><span class="sub" style="display:block">${m.sub}</span></span>
              <span class="chev">${ICONS.chevron}</span>
            </a>` : `
            <button class="card" disabled>
              <span class="mode-icon">${m.icon}</span>
              <span class="grow"><span class="title">${m.title}</span><span class="sub" style="display:block">${m.sub}</span></span>
              <span class="badge">Soon</span>
            </button>`).join('')}
        </div>
      </div>

      <h2 class="section-title">My studies</h2>
      <div class="group">
        <div class="list tight">
          <a class="card" href="#/preview">
            <span class="mode-icon">${ICONS.eye}</span>
            <span class="grow"><span class="title">Preview</span><span class="sub" style="display:block">Browse all your studies</span></span>
            <span class="chev">${ICONS.chevron}</span>
          </a>
          <a class="card" href="#/choose">
            <span class="mode-icon">${ICONS.book}</span>
            <span class="grow">
              <span class="title">Manage my studies</span>
              <span class="sub" style="display:block">${n ? `${plural(n, 'study', 'studies')} loaded` : 'No studies loaded yet'}</span>
            </span>
            <span class="chev">${ICONS.chevron}</span>
          </a>
        </div>
      </div>
    </main>`;
  bindStatus();
}

function renderChoose() {
  if (!state.draft) onRouteChange();
  const list = state.studyList?.studies;

  if (!list) {
    root.innerHTML = `
      ${topbar({ title: 'Choose studies', back: '#/' })}
      <main class="content">
        <p class="hint" style="margin-top:0">${statusLine()}</p>
        <div class="empty" style="margin-top:16px"><p>${state.syncing ? 'Loading your studies from Lichess…' : "Your study list hasn't loaded yet."}</p>
          ${state.syncing ? '' : '<button class="btn primary" id="retry">Try again</button>'}</div>
      </main>`;
    bindStatus();
    root.querySelector('#retry')?.addEventListener('click', () => runSync());
    return;
  }

  root.innerHTML = `
    ${topbar({ title: 'Choose studies', back: '#/' })}
    <main class="content has-footer">
      <input class="search" id="q" type="search" placeholder="Search ${list.length} studies" value="${esc(state.query)}" autocomplete="off">
      <div class="list" id="choices"></div>
      <p class="hint">Unticked studies stay on Lichess untouched. Your practice history is kept either way.</p>
    </main>
    <div class="footer"><div class="inner">
      <a class="btn" href="#/" style="flex:1">Cancel</a>
      <button class="btn primary" id="save" style="flex:2"></button>
    </div></div>`;

  const choices = root.querySelector('#choices');
  const save = root.querySelector('#save');

  // Imported studies first, then the rest; each group most recently edited first.
  // Based on what was imported when the screen opened, so ticking a box never makes a row jump.
  const imported = new Set(state.selected);
  const known = new Set(list.map((s) => s.id));
  const gone = state.selected.filter((id) => !known.has(id))
    .map((id) => ({ id, name: state.studies.find((s) => s.id === id)?.name || id, gone: true }));
  const byEdit = (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0);
  const ordered = [
    ...gone,
    ...list.filter((s) => imported.has(s.id)).sort(byEdit),
    ...list.filter((s) => !imported.has(s.id)).sort(byEdit),
  ];

  const drawChoices = () => {
    const q = state.query.trim().toLowerCase();
    const items = ordered.filter((s) => !q || s.name.toLowerCase().includes(q));
    choices.innerHTML = items.length ? items.map((s) => `
      <button class="card" role="checkbox" aria-checked="${state.draft.has(s.id)}" data-id="${esc(s.id)}">
        <span class="check">${ICONS.check}</span>
        <span class="grow">
          <span class="title">${esc(s.name)}</span>
          <span class="sub" style="display:block">${s.gone ? 'Not on Lichess anymore' : `Edited ${esc(ago(s.updatedAt))}`}</span>
        </span>
      </button>`).join('') : `<div class="empty"><p style="margin:0">No studies match “${esc(state.query)}”.</p></div>`;
    const n = state.draft.size;
    save.textContent = n ? `Import ${plural(n, 'study', 'studies')}` : 'Save';
  };

  choices.addEventListener('click', (e) => {
    const card = e.target.closest('[data-id]');
    if (!card) return;
    const id = card.dataset.id;
    state.draft.has(id) ? state.draft.delete(id) : state.draft.add(id);
    drawChoices();
  });
  root.querySelector('#q').addEventListener('input', (e) => { state.query = e.target.value; drawChoices(); });
  save.addEventListener('click', async () => {
    const order = list.map((s) => s.id);
    const ids = [...state.draft].sort((a, b) => order.indexOf(a) - order.indexOf(b));
    await db.put('kv', 'selected', ids);
    state.selected = ids;
    location.hash = '#/';
    runSync();
  });
  drawChoices();
}

function renderAccount() {
  // No sync button: the app syncs every time it's opened or refreshed.
  root.innerHTML = `
    ${topbar({ title: 'Account', back: '#/' })}
    <main class="content">
      <div class="panel">
        <div class="kv"><span>Lichess account</span><span>${esc(state.auth.username)}</span></div>
        <div class="kv switch-row"><span>Sound</span><button class="switch" id="sound" role="switch" aria-label="Sound" aria-checked="${soundOn()}"></button></div>
      </div>
      <div class="stack">
        <button class="btn block danger" id="logout">Log out</button>
      </div>
    </main>`;
  root.querySelector('#sound').onclick = (e) => {
    const on = !soundOn();
    setSoundOn(on);
    e.currentTarget.setAttribute('aria-checked', on);
    if (on) playMoveSound();
  };
  root.querySelector('#logout').onclick = async () => {
    if (!confirm('Log out of Lichess? Imported studies are removed from this device. Your practice history stays.')) return;
    await syncer.logout();
    await loadState();
    location.hash = '#/';
    render();
  };
}

// --- Pieces ------------------------------------------------------------------------

/** Sync state as one short line (shown under the Home title). No times: those are on Account. */
function statusLine() {
  const err = state.syncError;
  let cls = '', text, action = '';
  if (state.syncing) {
    const { done, total, name } = state.syncing;
    cls = 'busy';
    text = total ? `Syncing ${done + 1} of ${total} · ${esc(name)}` : 'Checking Lichess for changes…';
  } else if (err instanceof AuthError) {
    cls = 'warn'; text = esc(err.message); action = '<button data-act="relogin">Log in</button>';
  } else if (err instanceof OfflineError) {
    cls = 'warn'; text = 'Offline · using your saved studies'; action = '<button data-act="retry">Retry</button>';
  } else if (err) {
    cls = 'warn'; text = esc(err.message); action = '<button data-act="retry">Retry</button>';
  } else if (state.lastSync?.at) {
    cls = 'ok'; text = 'Up to date';
  } else {
    text = 'Not synced yet'; action = '<button data-act="retry">Sync</button>';
  }
  return `<span class="status-line ${cls}"><span class="dot"></span><span class="text">${text}</span>${action}</span>`;
}

function bindStatus() {
  root.querySelector('[data-act="retry"]')?.addEventListener('click', () => runSync());
  root.querySelector('[data-act="relogin"]')?.addEventListener('click', () => startLogin());
}

boot();
