// Piece sounds: a short wooden "tock" for a move, a sharper double knock for a capture.
// Made with Web Audio (no sound files), so they load instantly and work offline.
//
// Phones only allow sound after the user has touched the page, so the audio is switched on
// at the first tap. On iPhone the sounds follow the silent switch and don't stop other audio
// (e.g. music) that's playing.

let ctx = null;
let noise = null;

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
  // A short burst of noise, reused for every knock.
  noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.08), ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 2;
  return ctx;
}

// Switch the audio on with the first touch / click / key.
const unlock = () => {
  const c = audio();
  if (c && c.state === 'suspended') c.resume();
};
['pointerdown', 'touchend', 'keydown'].forEach((ev) => window.addEventListener(ev, unlock, { capture: true, passive: true }));

/** One knock at time `t`: a filtered click plus a low wooden body. */
function knock(c, t, { pitch = 1, gain = 1 } = {}) {
  const out = c.createGain();
  out.gain.value = 0.9 * gain;
  out.connect(c.destination);

  const src = c.createBufferSource();
  src.buffer = noise;
  const band = c.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = 1700 * pitch;
  band.Q.value = 1.4;
  const clickGain = c.createGain();
  clickGain.gain.setValueAtTime(0.9, t);
  clickGain.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
  src.connect(band).connect(clickGain).connect(out);
  src.start(t);
  src.stop(t + 0.08);

  const body = c.createOscillator();
  body.type = 'sine';
  body.frequency.setValueAtTime(260 * pitch, t);
  body.frequency.exponentialRampToValueAtTime(140 * pitch, t + 0.07);
  const bodyGain = c.createGain();
  bodyGain.gain.setValueAtTime(0.0001, t);
  bodyGain.gain.exponentialRampToValueAtTime(0.5, t + 0.004);
  bodyGain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
  body.connect(bodyGain).connect(out);
  body.start(t);
  body.stop(t + 0.1);
}

/** Play the sound for a move. kind: 'move' | 'capture'. Silent until the page has been touched. */
export function playMoveSound(kind = 'move') {
  const c = ctx;
  if (!c || c.state !== 'running' || !soundOn()) return;
  const t = c.currentTime + 0.005;
  if (kind === 'capture') {
    knock(c, t, { pitch: 1.15, gain: 1 });
    knock(c, t + 0.045, { pitch: 0.9, gain: 0.8 });
  } else {
    knock(c, t);
  }
}
