// Piece sounds: Lichess's "Standard" set (Move, Capture, Check), loaded straight from lichess.org
// (Lichess serves them for other sites to use; they're not copied into this repo, since Lichess
// doesn't allow redistributing them). If they can't be loaded (e.g. offline), the wood knocks in
// sounds/ (Kenney "Impact Sounds", CC0, see sounds/LICENSE.md) are used instead.
// Played through Web Audio so they start instantly and can overlap.
//
// Phones only allow sound after the user has touched the page, so the audio is switched on
// (and the files decoded) at the first tap. On iPhone the sounds follow the silent switch and
// don't stop other audio (e.g. music) that's playing.

const LICHESS = 'https://lichess1.org/assets/sound/standard/';
const FILES = {
  move: [`${LICHESS}Move.mp3`, 'sounds/Move.wav'],
  capture: [`${LICHESS}Capture.mp3`, 'sounds/Capture.wav'],
  // The Standard set has no real check sound (its Check.mp3 is silent): like Lichess, a check plays the move sound.
  check: [`${LICHESS}Move.mp3`, 'sounds/Check.wav'],
};

/** Decode the first of `urls` that loads. */
async function load(urls) {
  for (const url of urls) {
    try {
      const data = await (await fetch(url)).arrayBuffer();
      return await new Promise((ok, fail) => ctx.decodeAudioData(data, ok, fail));
    } catch { /* try the next one */ }
  }
  return null;
}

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
  for (const [kind, urls] of Object.entries(FILES)) {
    load(urls).then((buf) => { if (buf) buffers[kind] = buf; });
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
