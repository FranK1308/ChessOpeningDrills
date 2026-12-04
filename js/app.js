// Drills: app shell, screens and navigation.
// Screens (hash routes): #/ home · #/choose study picker · #/account

import * as db from './db.js';
import * as syncer from './sync.js';
import { startLogin, AuthError, OfflineError } from './lichess.js';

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

  window.addEventListener('hashchange', () => { onRouteChange(); render(); window.scrollTo(0, 0); });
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
}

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

function route() {
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  return { name: parts[0] || 'home', arg: decodeURIComponent(parts[1] || '') };
}

function onRouteChange() {
  if (route().name === 'choose') {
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
  return renderHome();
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
  const modes = [
    { icon: ICONS.eye, title: 'Preview', sub: 'Browse your studies' },
    { icon: ICONS.target, title: 'Lines', sub: 'Practice full lines' },
    { icon: ICONS.shuffle, title: 'Positions', sub: 'Practice random positions' },
  ];
  root.innerHTML = `
    ${topbar({
      title: 'Chess Opening Drills',
      subtitle: statusLine(),
      right: `<a class="icon-btn" href="#/account" aria-label="Account"><span class="avatar">${esc(initial(state.auth.username))}</span></a>`,
    })}
    <main class="content">
      <h2 class="section-title">Practice</h2>
      <div class="list">
        ${modes.map((m) => `
          <button class="card" disabled>
            <span class="mode-icon">${m.icon}</span>
            <span class="grow"><span class="title">${m.title}</span><span class="sub" style="display:block">${m.sub}</span></span>
            <span class="badge">Soon</span>
          </button>`).join('')}
      </div>

      <a class="card" href="#/choose" style="margin-top:24px">
        <span class="mode-icon neutral">${ICONS.book}</span>
        <span class="grow">
          <span class="title">Manage my studies</span>
          <span class="sub" style="display:block">${n ? `${plural(n, 'study', 'studies')} loaded` : 'No studies loaded yet'}</span>
        </span>
        <span class="chev">${ICONS.chevron}</span>
      </a>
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
  const last = state.lastSync?.at;
  root.innerHTML = `
    ${topbar({ title: 'Account', back: '#/' })}
    <main class="content">
      <div class="panel">
        <div class="kv"><span>Lichess account</span><span>${esc(state.auth.username)}</span></div>
        <div class="kv"><span>Imported studies</span><span>${state.studies.length}</span></div>
        <div class="kv"><span>Last synced</span><span>${last ? esc(ago(last)) : 'never'}</span></div>
      </div>
      <div class="stack">
        <button class="btn block" id="sync" ${state.syncing ? 'disabled' : ''}>${state.syncing ? 'Syncing…' : 'Sync now'}</button>
        <button class="btn block danger" id="logout">Log out</button>
      </div>
      <p class="hint">Drills syncs with Lichess every time you open it.</p>
    </main>`;
  root.querySelector('#sync').onclick = () => runSync();
  root.querySelector('#logout').onclick = async () => {
    if (!confirm('Log out of Lichess? Imported studies are removed from this device. Your practice history stays.')) return;
    await syncer.logout();
    await loadState();
    location.hash = '#/';
    render();
  };
}

// --- Pieces ------------------------------------------------------------------------

function topbar({ title, subtitle = '', back, right = '' }) {
  return `
    <header class="topbar${subtitle ? ' tall' : ''}">
      ${back ? `<a class="icon-btn" href="${back}" aria-label="Back">${ICONS.back}</a>` : '<span style="width:4px"></span>'}
      <div class="titles">
        <h1>${title}</h1>
        ${subtitle}
      </div>
      ${right}
    </header>`;
}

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

// --- Helpers -----------------------------------------------------------------------

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function plural(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

function initial(name) {
  return (name || '?').slice(0, 1).toUpperCase();
}

function ago(ts) {
  if (!ts) return 'never';
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} ${d === 1 ? 'day' : 'days'} ago`;
  return new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

const svg = (body) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const ICONS = {
  back: svg('<path d="M15 18l-6-6 6-6"/>'),
  chevron: svg('<path d="M9 18l6-6-6-6"/>'),
  book: svg('<path d="M4 19.5V5a2 2 0 0 1 2-2h14v16H6a2 2 0 0 0-2 2.5z"/><path d="M9 7h7"/><path d="M9 11h5"/>'),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5" stroke-width="3"/>'),
  eye: svg('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  target: svg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>'),
  shuffle: svg('<path d="M16 3h5v5"/><path d="M4 20L21 3"/><path d="M21 16v5h-5"/><path d="M15 15l6 6"/><path d="M4 4l5 5"/>'),
};

boot();
