// Positions and Streaks: short drills taken from the active practice sets. Rules in PLAN.md.
//
// - Positions (#/positions): a quick lead-up of the last 2 moves, then find 1 move.
// - Streaks (#/streaks): a lead-up of the last 4 moves, then find the next 3 of my moves in a row
//   (the opponent replies in between).
//
// Shared rules:
// - Only my moves after the point where the lines of a section drift apart can be asked
//   (see splitPoints): the shared start of a section would come up over and over.
// - Wrong move slides back, Hint (piece, then arrow), comments as in Lines.
// - Right move: a comment on it waits for the ✓ (or a tap on it). After the last move the next
//   drill starts by itself. The streak counter counts drills done right first try in a row.
// - The streak and the drill I'm on survive leaving the screen (and closing the app).

import { createBoard } from './board.js';
import * as db from './db.js';
import { groupBySection } from './pgn.js';
import { practiceLines, posAt, studyShapes, destsFor, moveLabel } from './lines.js';
import { playMoveSound } from './sound.js';
import { canReview, stepRow, viewComment } from './review.js';
import { esc, ICONS, topbar, homeButton } from './ui.js';

const MODES = {
  positions: { id: 'positions', title: 'Positions', leadUp: 2, ask: 1, empty: 'No positions to practice in your practice sets.', counts: 'Positions right first try in a row' },
  streaks: { id: 'streaks', title: 'Streaks', leadUp: 4, ask: 3, empty: 'No streaks to practice in your practice sets.', counts: 'Streaks right first try in a row' },
};
const LEAD_DELAY = 450; // ms between lead-up moves
const REPLY_DELAY = 420; // ms before the opponent replies (Streaks)
const BOUNCE_DELAY = 380;

let screen = null; // { cfg, root, board, timers, picks, cur, last }

// --- Saved per mode: streak and the drill I'm on (this device only) ------------------------

const saveKey = (cfg) => `drills.${cfg.id}`;
function loadSaved(cfg) {
  try { return JSON.parse(localStorage.getItem(saveKey(cfg)) || '{}'); } catch { return {}; }
}
function save(cfg, patch) {
  try { localStorage.setItem(saveKey(cfg), JSON.stringify({ ...loadSaved(cfg), ...patch })); } catch { /* private mode */ }
}
const streaks = {};
const streakOf = (cfg) => (streaks[cfg.id] ??= loadSaved(cfg).streak || 0);
function setStreak(cfg, n, extra = {}) {
  streaks[cfg.id] = n;
  save(cfg, { streak: n, ...extra });
}

// --- Screens -------------------------------------------------------------------------------

export function leavePositions() {
  if (!screen) return;
  screen.timers.forEach(clearTimeout);
  clearInterval(screen.debugTimer);
  screen.board?.destroy();
  screen = null;
}

export const renderPositions = (root, ctx) => renderDrill(root, ctx, MODES.positions);
export const renderStreaks = (root, ctx) => renderDrill(root, ctx, MODES.streaks);

function renderDrill(root, ctx, cfg) {
  // Keep playing when the app redraws (e.g. a sync finishing in the background).
  if (screen && screen.cfg === cfg && screen.root === root && root.querySelector('.positions-screen')) return;
  leavePositions();

  const picks = candidates([...practiceLines(ctx).values()], cfg);
  if (!picks.length) {
    root.innerHTML = `
      ${topbar({ title: cfg.title, back: '#/', right: homeButton() })}
      <main class="content"><div class="empty">
        <p>${cfg.empty}</p>
        <a class="btn primary" href="#/sets">Choose practice sets</a>
      </div></main>`;
    return;
  }

  root.innerHTML = `
    <div class="positions-screen">
      ${topbar({ title: cfg.title, back: '#/', right: homeButton() })}
      <div class="lines-head with-streak">
        <span class="names">
          <span class="study ellipsis" id="psStudy"></span>
          <span class="section ellipsis" id="psSection"></span>
        </span>
        <span class="streak" id="psStreak" title="${cfg.counts}">${ICONS.flame}<span></span></span>
      </div>
      <div class="board-wrap" id="psWrap"><div class="cg-wrap" id="psBoard"></div></div>
      <div class="ln-debug" id="psDebug"></div>
      <main class="content viewer has-footer" id="psBody"></main>
      <div class="footer"><div class="inner" id="psFooter"></div></div>
    </div>`;

  screen = { cfg, root, board: null, timers: [], picks, cur: null, last: null };
  const first = savedDrill(picks) || pickNext();
  screen.board = createBoard(root.querySelector('#psBoard'), posAt(first.entry.chapter, 0), { onUserMove });
  root.onclick = onClick;
  // TEMPORARY (stray-arrow hunt): same readout as in Lines.
  screen.debugTimer = setInterval(() => {
    const c = screen?.cur;
    if (!c) return;
    screen.root.querySelector('#psDebug').textContent =
      `${screen.board.debugShapes()} · study@${c.idx} ${studyShapes(c.entry.chapter, c.idx).map((s) => `${s.orig}${s.dest || ''}`).join(',') || '-'} · ${c.entry.chapter.name}`;
  }, 400);
  start(first);
}

// --- Which drills can come up ----------------------------------------------------------------

const sameStart = (a, b) => a.startFen === b.startFen;
/** First ply where lines a and b play different moves; null if one just stops (or they're equal). */
function firstDiff(a, b) {
  if (!sameStart(a, b)) return 0;
  const n = Math.min(a.moves.length, b.moves.length);
  for (let i = 0; i < n; i++) if (a.moves[i].san !== b.moves[i].san) return i;
  return null;
}

/**
 * Split point per line (chapter id → ply): where its section's lines first play different moves.
 * Lines that just stop early don't count. Section headers are left out (they only name sections).
 * A one-line section, a line with no section, or a section whose lines never differ: compared with
 * the other lines of the whole study instead (how far it runs together with the closest one).
 */
function splitPoints(study) {
  const out = new Map();
  const all = study.chapters.filter((c) => !c.isSectionHeader);
  for (const g of groupBySection(study.chapters)) {
    const lines = g.chapters;
    let split = null;
    if (g.name !== null && lines.length > 1) {
      for (let i = 0; i < lines.length; i++) {
        for (let j = i + 1; j < lines.length; j++) {
          const d = firstDiff(lines[i], lines[j]);
          if (d !== null && (split === null || d < split)) split = d;
        }
      }
    }
    for (const c of lines) {
      if (split !== null) { out.set(c.id, split); continue; }
      let closest = 0;
      for (const o of all) {
        if (o === c) continue;
        // A line that's just the start of a longer one is shared all the way.
        const d = firstDiff(c, o) ?? (sameStart(c, o) && c.moves.length <= o.moves.length ? c.moves.length : null);
        if (d !== null && d > closest) closest = d;
      }
      out.set(c.id, closest);
    }
  }
  return out;
}

/**
 * Every drill that can come up, per line: { entry, starts: [ply] } — my moves after the split point
 * that are followed by enough of my moves for the drill (`cfg.ask`). A line too short for a full
 * Streak still gives its longest possible ones.
 */
export function candidates(entries, cfg = MODES.positions) {
  const splits = new Map(); // study id → Map(chapter id → split)
  const out = [];
  for (const entry of entries) {
    const { study, chapter } = entry;
    if (!splits.has(study.id)) splits.set(study.id, splitPoints(study));
    const split = splits.get(study.id).get(chapter.id) ?? 0;
    const mine = chapter.moves.map((m, i) => i).filter((i) => i >= split && chapter.moves[i].color === chapter.orientation);
    if (!mine.length) continue;
    const left = (k) => mine.length - k; // my moves from mine[k] to the end
    const need = Math.min(cfg.ask, left(0));
    const starts = mine.filter((p, k) => left(k) >= need);
    out.push({ entry, starts });
  }
  return out;
}

/** The asked plies of a drill starting at `ply`: that move and my next ones, up to cfg.ask. */
function asksFrom(chapter, ply, cfg) {
  const asks = [];
  for (let i = ply; i < chapter.moves.length && asks.length < cfg.ask; i++) {
    if (chapter.moves[i].color === chapter.orientation) asks.push(i);
  }
  return asks;
}

/** The drill I was on when I left, if it can still come up (practice sets / studies may have changed). */
function savedDrill(picks) {
  const { key, ply } = loadSaved(screen.cfg);
  const line = picks.find((l) => l.entry.key === key);
  if (!line || !line.starts.includes(ply)) return null;
  screen.last = `${key}#${ply}`;
  return { entry: line.entry, ply };
}

/** A random line, then a random drill in it (never the same one twice in a row). */
function pickNext() {
  const { picks } = screen;
  let p;
  for (let tries = 0; tries < 10; tries++) {
    const line = picks[Math.floor(Math.random() * picks.length)];
    p = { entry: line.entry, ply: line.starts[Math.floor(Math.random() * line.starts.length)] };
    const key = `${p.entry.key}#${p.ply}`;
    if (key !== screen.last || tries === 9) { screen.last = key; break; }
  }
  return p;
}

// --- Playing a drill ---------------------------------------------------------------------

function later(fn, ms) { screen.timers.push(setTimeout(fn, ms)); }
const drillKey = (cur) => `${cur.entry.key}#${cur.ply}`;

/** Jump to the lead-up start, play the lead-up, then it's my move. */
function start(p) {
  screen.timers.forEach(clearTimeout);
  screen.timers = [];
  const { cfg } = screen;
  const { chapter, study } = p.entry;
  const from = Math.max(0, p.ply - cfg.leadUp);
  // Coming back to a drill I already missed: it still counts as missed.
  const missedBefore = loadSaved(cfg).missedAt === `${p.entry.key}#${p.ply}`;
  const cur = {
    ...p, from, idx: from, asks: asksFrom(chapter, p.ply, cfg), ai: 0,
    phase: 'lead', hint: 0, missed: new Set(), missedBefore, comment: '', view: null,
    free: false, // playing on after the drill ("Continue")
  };
  cur.need = cur.asks.length; // the moves that count (more can follow after "Continue")
  screen.cur = cur;
  save(cfg, { key: p.entry.key, ply: p.ply, ...(missedBefore ? {} : { missedAt: null }) });
  screen.root.querySelector('#psStudy').textContent = study.name;
  screen.root.querySelector('#psSection').textContent = chapter.section || '';
  screen.root.querySelector('#psWrap').classList.remove('fading');
  screen.board.lock();
  screen.board.set(posAt(chapter, from), { instant: true });
  draw();
  playTo(cur.asks[0], LEAD_DELAY, 300);
}

/** Play moves by themselves until ply `target` is next, then it's my move (or `then`). */
function playTo(target, delay, firstDelay = delay, then = myTurn) {
  const cur = screen.cur;
  const { chapter } = cur.entry;
  const step = () => {
    if (cur !== screen?.cur) return;
    if (cur.idx >= target) return then();
    const m = chapter.moves[cur.idx];
    screen.board.set(posAt(chapter, cur.idx + 1));
    // The opponent's comment stays up until I play the right move.
    cur.comment = m.color !== chapter.orientation ? m.comment : '';
    cur.idx++;
    draw();
    // My turn starts right away (I can pick a piece while the last move is still sliding).
    if (cur.idx >= target) return then();
    later(step, delay);
  };
  cur.phase = 'lead';
  later(step, firstDelay);
}

function myTurn() {
  const cur = screen.cur;
  const { chapter } = cur.entry;
  cur.phase = 'mine';
  cur.hint = 0;
  screen.board.allow(chapter.orientation, destsFor(chapter.moves[cur.idx].fenBefore));
  draw();
}

const target = (cur) => cur.entry.chapter.moves[cur.asks[cur.ai]];

function onUserMove(from, to, captured) {
  const cur = screen?.cur;
  if (!cur || cur.phase !== 'mine' || cur.view !== null) return;
  const { chapter } = cur.entry;
  const ply = cur.asks[cur.ai];
  const m = chapter.moves[ply];
  screen.board.lock();

  if (from === m.from && to === m.to) {
    const counted = cur.ai < cur.need; // moves played after "Continue" don't count
    if (counted) db.addAttempt(m.fenBefore, m.uci, !cur.missed.has(ply)).catch(() => {});
    screen.board.set(posAt(chapter, ply + 1)); // plays the sound
    cur.idx = ply + 1;
    cur.ai++;
    cur.comment = m.comment || '';
    // The drill's last move: its comment just stays up with the Continue / Next drill buttons.
    if (m.comment && !(counted && cur.ai === cur.need)) {
      cur.phase = 'check';
      return draw();
    }
    draw();
    return goOn();
  }

  // A legal move that isn't the study move: it slides back, and the streak is gone.
  playMoveSound(captured ? 'capture' : 'move');
  miss(cur, ply);
  cur.phase = 'bounce';
  draw();
  later(() => {
    if (cur !== screen?.cur) return;
    screen.board.set(posAt(chapter, ply), { silent: true });
    screen.board.shapes(hintShapes(cur));
    later(() => {
      if (cur !== screen?.cur) return;
      cur.phase = 'mine';
      screen.board.allow(chapter.orientation, destsFor(m.fenBefore));
      draw();
    }, 220);
  }, BOUNCE_DELAY);
}

/** After a right move (and its comment): the opponent replies and my next move, or the drill is done. */
function goOn() {
  const cur = screen.cur;
  if (cur.ai < cur.asks.length) return playTo(cur.asks[cur.ai], REPLY_DELAY);
  if (!cur.free) {
    // Done: the streak grows only if every move was right first try. Then I choose:
    // Continue (play the rest of the line) or Next drill.
    const { cfg } = screen;
    const clean = !cur.missed.size && !cur.missedBefore;
    setStreak(cfg, clean ? streakOf(cfg) + 1 : 0);
    cur.phase = 'done';
    return draw();
  }
  // Playing on after Continue: the opponent's last moves, then the line is over.
  const { chapter } = cur.entry;
  playTo(chapter.moves.length, REPLY_DELAY, REPLY_DELAY, () => {
    cur.phase = 'end';
    draw();
  });
}

/** "Continue" after a drill: play the rest of the line (my moves still asked, not counted). */
function playOn() {
  const cur = screen.cur;
  const { chapter } = cur.entry;
  cur.free = true;
  cur.comment = '';
  for (let i = cur.idx; i < chapter.moves.length; i++) {
    if (chapter.moves[i].color === chapter.orientation) cur.asks.push(i);
  }
  goOn();
}

/** A miss or a hint ends the streak right away (so leaving and coming back can't dodge it). */
function miss(cur, ply) {
  cur.missed.add(ply);
  if (cur.ai >= cur.need) return; // after Continue: doesn't count
  setStreak(screen.cfg, 0, { missedAt: drillKey(cur) });
}

function hintShapes(cur) {
  const ply = cur.asks[cur.ai];
  const m = target(cur);
  const base = studyShapes(cur.entry.chapter, ply);
  if (cur.hint >= 2) return [...base, { orig: m.from, brush: 'green' }, { orig: m.from, dest: m.to, brush: 'green' }];
  if (cur.hint >= 1) return [...base, { orig: m.from, brush: 'green' }];
  return base;
}

/** Next drill: the board fades briefly while it switches. */
function next() {
  if (!screen) return;
  const p = pickNext();
  screen.root.querySelector('#psWrap').classList.add('fading');
  later(() => start(p), 180);
}

// --- Drawing -------------------------------------------------------------------------

function draw() {
  const { cur, cfg } = screen;
  const { chapter } = cur.entry;
  const $ = (id) => screen.root.querySelector(`#${id}`);

  const s = $('psStreak');
  const n = streakOf(cfg);
  s.lastChild.textContent = String(n);
  s.classList.toggle('on', n > 0);

  // All moves from the start of the line: the earlier ones quiet, the lead-up bold, asked ones
  // green / red; "…" when it's my move. Tapping one (while it's my move) shows that position again.
  const viewing = cur.view !== null;
  const tappable = canReview(cur.phase);
  const asked = new Set(cur.asks);
  const moves = [];
  for (let i = 0; i < cur.idx; i++) {
    let cls = i < cur.from ? 'mv pre' : 'mv opp';
    if (asked.has(i)) cls = cur.missed.has(i) ? 'mv miss' : 'mv ok';
    else if (i === cur.idx - 1 && cur.phase !== 'done' && cur.phase !== 'check' && !viewing) cls += ' now';
    if (viewing && i === cur.view - 1) cls += ' viewing';
    if (tappable) cls += ' tap';
    moves.push(`<span class="${cls}"${tappable ? ` data-act="view" data-ply="${i}"` : ''}>${esc(moveLabel(chapter, i))}</span>`);
  }
  if ((cur.phase === 'mine' || cur.phase === 'bounce') && !viewing) moves.push('<span class="mv turn">…</span>');
  if (cfg.ask > 1) moves.push(`<span class="ps-count">${Math.min(cur.ai + (cur.phase === 'mine' || cur.phase === 'bounce' ? 1 : 0), cur.need)} / ${cur.need}</span>`);

  const waiting = cur.phase === 'check' && !viewing;
  const text = viewing ? viewComment(chapter, cur.view) : cur.comment;
  const comment = text
    ? `<div class="comment ln-comment${waiting ? ' waiting' : ''}"${waiting ? ' data-act="check"' : ''}>
        <span class="text">${esc(text)}</span>
        ${waiting ? `<button class="ln-check" data-act="check" aria-label="Got it, continue"><span>${ICONS.check}</span></button>` : ''}
      </div>`
    : '';
  $('psBody').innerHTML = `${comment}<div class="moves">${moves.join('')}</div>`;

  const canHint = cur.phase === 'mine' && cur.hint < 2;
  const label = cur.hint === 0 ? 'Hint' : cur.hint === 1 ? 'Show the move' : 'Hint shown';
  // Drill done: just Continue (play the rest of the line) / Next drill, no ‹ ›.
  if (cur.phase === 'done') {
    $('psFooter').innerHTML = '<div class="step-row"><button class="btn grow" data-act="more">Continue</button><button class="btn primary grow" data-act="nextdrill">Next drill</button></div>';
    return;
  }
  // Line over (after Continue): ‹ › to look through it, and Next drill (also while looking back).
  if (cur.phase === 'end') {
    $('psFooter').innerHTML = stepRow({
      viewing: false,
      canBack: viewing ? cur.view > 0 : cur.idx > 0,
      canFwd: viewing,
      main: `<button class="btn primary grow" data-act="nextdrill">Next drill ${ICONS.arrowRight}</button>`,
    });
    return;
  }
  $('psFooter').innerHTML = stepRow({
    viewing,
    canBack: tappable && (viewing ? cur.view > 0 : cur.idx > 0),
    canFwd: tappable && viewing,
    main: `<button class="btn grow ln-hint" data-act="hint" ${canHint ? '' : 'disabled'}>${ICONS.bulb}${label}</button>`,
  });
}

/** Look at the position after `v` moves (with its comment and arrows); the live one ends it. */
function setView(v) {
  const cur = screen.cur;
  if (!canReview(cur.phase)) return;
  const n = Math.max(0, Math.min(v, cur.idx));
  if (n >= cur.idx) return goLive();
  cur.view = n;
  screen.board.lock();
  screen.board.set(posAt(cur.entry.chapter, n));
  draw();
}

/** Back to the live position, where the drill goes on. */
function goLive() {
  const cur = screen.cur;
  if (cur.view === null) return;
  const { chapter } = cur.entry;
  cur.view = null;
  screen.board.set(posAt(chapter, cur.idx), { silent: true });
  if (cur.phase === 'mine') {
    screen.board.shapes(hintShapes(cur));
    screen.board.allow(chapter.orientation, destsFor(chapter.moves[cur.idx].fenBefore));
  }
  draw();
}

function onClick(e) {
  const btn = e.target.closest('[data-act]');
  if (!btn || btn.disabled || !screen) return;
  const cur = screen.cur;
  const act = btn.dataset.act;
  if (act === 'view') return setView(Number(btn.dataset.ply) + 1);
  if (act === 'prev') return setView((cur.view ?? cur.idx) - 1);
  if (act === 'fwd') return setView((cur.view ?? cur.idx) + 1);
  if (act === 'live') return goLive();
  if (btn.dataset.act === 'hint' && cur.phase === 'mine' && cur.hint < 2) {
    cur.hint++;
    miss(cur, cur.asks[cur.ai]); // a hint counts as a miss
    screen.board.shapes(hintShapes(cur));
    draw();
  } else if (btn.dataset.act === 'check' && cur.phase === 'check') {
    cur.comment = '';
    draw();
    goOn();
  } else if (act === 'more' && cur.phase === 'done') {
    playOn();
  } else if (act === 'nextdrill' && (cur.phase === 'done' || cur.phase === 'end')) {
    next();
  }
}
