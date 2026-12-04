// Piece sounds: wood knocks (Kenney "Impact Sounds", CC0) for move, capture and check,
// in sounds/ (see sounds/LICENSE.md).
// Played through Web Audio so they start instantly and can overlap.
//
// Phones only allow sound after the user has touched the page, so the audio is switched on
// (and the files decoded) at the first tap. On iPhone the sounds follow the silent switch and
// don't stop other audio (e.g. music) that's playing.

const FILES = { move: 'sounds/Move.wav', capture: 'sounds/Capture.wav', check: 'sounds/Check.wav' };

let ctx = null;
const buffers = {};

// On/off switch (Account screen), remembered on this device. On by default.
const KEY = 'drills.sound';
export function soundOn() {
  try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; }
}
export function setSoundOn(on) {
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* private mode */ }
}

function audio() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try {
    if (navigator.audioSession) navigator.audioSession.type = 'ambient';
  } catch { /* older browsers */ }
  ctx = new AC();
  for (const [kind, url] of Object.entries(FILES)) {
    fetch(url)
      .then((r) => r.arrayBuffer())
      .then((data) => new Promise((ok, fail) => ctx.decodeAudioData(data, ok, fail)))
      .then((buf) => { buffers[kind] = buf; })
      .catch(() => { /* that sound stays silent */ });
  }
  return ctx;
}

// Switch the audio on with the first touch / click / key.
const unlock = () => {
  const c = audio();
  if (c && c.state === 'suspended') c.resume();
};
['pointerdown', 'touchend', 'keydown'].forEach((ev) => window.addEventListener(ev, unlock, { capture: true, passive: true }));

/** Play the sound for a move. kind: 'move' | 'capture' | 'check'. Silent until the page has been touched. */
export function playMoveSound(kind = 'move') {
  const c = ctx;
  if (!c || c.state !== 'running' || !soundOn()) return;
  const buf = buffers[kind] || buffers.move;
  if (!buf) return;
  const src = c.createBufferSource();
  src.buffer = buf;
  src.connect(c.destination);
  src.start();
}
