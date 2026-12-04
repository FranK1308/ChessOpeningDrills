// Lines: practice full lines. The app plays the opponent's moves, I play mine.
// Route: #/lines. Lines come from the active practice sets, in random order, every line once
// before any repeats. Design: "Lines" page of the design canvas; rules in PLAN.md.
//
// - Tapping a piece shows where it can go. A legal move that isn't the study move slides back
//   and counts as a miss.
// - Hint: 1st tap circles the piece, 2nd shows the move as an arrow (counts as a miss).
// - A comment on my move waits for the ✓ before the opponent replies; a comment on the
//   opponent's move stays up until I play the right move.
// - End of the line: score, the moves I missed, Redo misses / Redo line / Next line.

import { Chess } from '../vendor/chess.js';
import { createBoard } from './board.js';
import * as db from './db.js';
import { groupBySection } from './pgn.js';
import { pool } from './sets.js';
import { playMoveSound } from './sound.js';
import { canReview, stepRow, viewComment } from './review.js';
import { esc, ICONS, topbar, homeButton } from './ui.js';

const LEAD_UP = 4; // "Redo misses": how many moves are replayed before each missed position
const REPLY_DELAY = 420; // ms before the opponent's move
const BOUNCE_DELAY = 380; // ms a wrong move stays on its square before sliding back

let session = null; // { poolId, queue: [key], last }
let screen = null; // { root, board, timers, run }

/** Leave the screen (route change): stop timers, drop the board. */
export function leaveLines() {
  if (!screen) return;
  screen.timers.forEach(clearTimeout);
  clearInterval(screen.debugTimer);
  screen.board?.destroy();
  screen = null;
}

export function renderLines(root, ctx) {
  // Keep playing when the app redraws (e.g. a sync finishing in the background).
  if (screen && screen.root === root && root.querySelector('.lines-screen')) return;
  leaveLines();

  const entries = practiceLines(ctx);
  if (!entries.size) {
    root.innerHTML = `
      ${topbar({ title: 'Lines', back: '#/', right: homeButton() })}
      <main class="content"><div class="empty">
        <p>No lines to practice in your practice sets.</p>
        <a class="btn primary" href="#/sets">Choose practice sets</a>
      </div></main>`;
    return;
  }

  // A new session when the practice sets changed.
  const poolId = [...entries.keys()].sort().join(',');
  if (!session || session.poolId !== poolId) session = { poolId, queue: [], last: null };

  root.innerHTML = `
    <div class="lines-screen">
      ${topbar({ title: 'Lines', back: '#/', right: homeButton() })}
      <div class="lines-head">
        <span class="study ellipsis" id="lnStudy"></span>
        <span class="section ellipsis" id="lnSection"></span>
      </div>
      <div class="board-wrap"><div class="cg-wrap" id="lnBoard"></div></div>
      <main class="content viewer has-footer" id="lnBody"></main>
      <div class="footer"><div class="inner" id="lnFooter"></div></div>
    </div>`;

  screen = { root, board: null, timers: [], run: null, entries };
  // TEMPORARY (stray-arrow hunt): a small readout of the board's arrows, kept up to date.
  const dbg = document.createElement('div');
  dbg.className = 'ln-debug';
  root.querySelector('.lines-screen').insertBefore(dbg, root.querySelector('#lnBody'));
  screen.debugTimer = setInterval(() => {
    if (!screen?.board) return;
    const r = screen.run;
    const ch = r?.entry.chapter;
    dbg.textContent = `${screen.board.debugShapes()} · study@${r?.idx} ${ch ? studyShapes(ch, r.idx).map((s) => `${s.orig}${s.dest || ''}`).join(',') || '-' : ''} · ${ch?.name || ''}`;
  }, 400);
  const first = nextEntry();
  screen.board = createBoard(root.querySelector('#lnBoard'), {
    fen: first.chapter.startFen, orientation: first.chapter.orientation, shapes: [],
  }, { onUserMove });
  root.onclick = onClick;
  startRun(first, 'line');
}

// --- Picking lines -----------------------------------------------------------------

/** Every line in the active practice sets that has at least one move of mine: key → { study, chapter }. */
export function practiceLines(ctx) {
  const keys = pool(ctx.active, ctx.studies, ctx.mySets);
  const out = new Map();
  for (const study of ctx.studies) {
    for (const g of groupBySection(study.chapters)) {
      for (const chapter of g.chapters) {
        const key = `${study.id}|${chapter.id}`;
        if (keys.has(key) && chapter.moves.some((m) => m.color === chapter.orientation)) out.set(key, { key, study, chapter });
      }
    }
  }
  return out;
}

/** Random order, every line once before any repeats (and never the same line twice in a row). */
function nextEntry() {
  const { entries } = screen;
  if (!session.queue.length) {
    session.queue = shuffle([...entries.keys()]);
    if (session.queue.length > 1 && session.queue[0] === session.last) session.queue.push(session.queue.shift());
  }
  const key = session.queue.shift();
  session.last = key;
  return entries.get(key) || entries.values().next().value;
}

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

// --- Playing a line ----------------------------------------------------------------

/**
 * mode 'line': the whole line, every one of my moves is asked.
 * mode 'misses': only `targets` (plies I missed) are asked, each after a short lead-up.
 */
function startRun(entry, mode, targets) {
  screen.timers.forEach(clearTimeout);
  screen.timers = [];
  const { chapter } = entry;
  const mine = chapter.moves.map((m, i) => i).filter((i) => chapter.moves[i].color === chapter.orientation);
  screen.run = {
    entry, mode,
    targets: mode === 'line' ? mine : targets,
    ti: 0,
    idx: 0, // next ply to be played
    missed: new Set(),
    hint: 0,
    phase: 'auto', // auto | mine | bounce | check | summary
    view: null, // looking back at the position after this many moves (null = live)
    comment: mode === 'line' ? chapter.intro.text : '',
    onCheck: null,
  };
  screen.board.lock();
  screen.board.set(posAt(chapter, 0), { instant: true });
  drawHeader();
  draw();
  advance();
}

function later(fn, ms) { screen.timers.push(setTimeout(fn, ms)); }

/** Position before ply `i`, with the study's arrows/circles on the move just played (shown like its comment). */
export function posAt(chapter, i) {
  const m = chapter.moves[i - 1];
  return {
    fen: m ? m.fenAfter : chapter.startFen,
    orientation: chapter.orientation,
    lastMove: m ? [m.from, m.to] : undefined,
    shapes: studyShapes(chapter, i),
  };
}

export function studyShapes(chapter, i) {
  const m = chapter.moves[i - 1];
  return (m ? m.shapes : chapter.intro.shapes) || [];
}

/** Go on to the next move I have to find, or finish the line. */
function advance() {
  const run = screen.run;
  const { chapter } = run.entry;
  if (run.ti >= run.targets.length) {
    if (run.mode === 'misses') return summary();
    // Play out the rest of the line (the opponent's last moves), then the final comment.
    return autoplayTo(chapter.moves.length, () => {
      const last = chapter.moves[chapter.moves.length - 1];
      if (last && last.color !== chapter.orientation && last.comment) return showCheck(last.comment, summary);
      summary();
    });
  }
  autoplayTo(run.targets[run.ti], myTurn);
}

/** Play moves automatically until ply `target` is next (a short lead-up in "Redo misses"). */
function autoplayTo(target, done) {
  const run = screen.run;
  const { chapter } = run.entry;
  run.phase = 'auto';
  screen.board.lock();
  if (target - run.idx > LEAD_UP || run.idx > target) {
    run.idx = Math.max(0, target - LEAD_UP);
    run.comment = '';
    screen.board.set(posAt(chapter, run.idx), { instant: true });
  }
  draw();
  const step = () => {
    if (run !== screen?.run) return;
    if (run.idx >= target) return done();
    const m = chapter.moves[run.idx];
    screen.board.set(posAt(chapter, run.idx + 1));
    // The opponent's comment stays up until I play the right move.
    run.comment = m.color !== chapter.orientation ? m.comment : '';
    run.idx++;
    draw();
    // My turn starts right away (I can pick a piece while the opponent's piece is still sliding).
    if (run.idx >= target) return done();
    later(step, REPLY_DELAY);
  };
  if (run.idx >= target) done();
  else later(step, REPLY_DELAY);
}

function myTurn() {
  const run = screen.run;
  const { chapter } = run.entry;
  const m = chapter.moves[run.idx];
  run.phase = 'mine';
  run.hint = 0;
  screen.board.allow(chapter.orientation, destsFor(m.fenBefore));
  draw();
}

/** Where each of my pieces can go (legal moves), for the green dots. */
export function destsFor(fen) {
  const dests = new Map();
  try {
    for (const mv of new Chess(fen).moves({ verbose: true })) {
      if (!dests.has(mv.from)) dests.set(mv.from, []);
      if (!dests.get(mv.from).includes(mv.to)) dests.get(mv.from).push(mv.to);
    }
  } catch { /* odd position: no moves */ }
  return dests;
}

function onUserMove(from, to, captured) {
  const run = screen?.run;
  if (!run || run.phase !== 'mine' || run.view !== null) return;
  const { chapter } = run.entry;
  const m = chapter.moves[run.idx];
  screen.board.lock();

  if (from === m.from && to === m.to) {
    // Right move. Record it (right only if it was the first try, without a hint).
    db.addAttempt(m.fenBefore, m.uci, !run.missed.has(run.idx)).catch(() => {});
    screen.board.set(posAt(chapter, run.idx + 1)); // plays the move / capture / check sound
    run.idx++;
    run.ti++;
    run.comment = '';
    if (m.comment) return showCheck(m.comment, advance);
    draw();
    return advance();
  }

  // A legal move that isn't the study move: it slides back, and counts as a miss.
  playMoveSound(captured ? 'capture' : 'move');
  run.missed.add(run.idx);
  run.phase = 'bounce';
  draw();
  later(() => {
    if (run !== screen?.run) return;
    screen.board.set(posAt(chapter, run.idx), { silent: true });
    screen.board.shapes(hintShapes(run, m));
    later(() => {
      if (run !== screen?.run) return;
      run.phase = 'mine';
      screen.board.allow(chapter.orientation, destsFor(m.fenBefore));
      draw();
    }, 220);
  }, BOUNCE_DELAY);
}

/** The study's shapes for this position plus the hint (circle, then arrow). */
function hintShapes(run, m) {
  const base = studyShapes(run.entry.chapter, run.idx);
  if (run.hint >= 2) return [...base, { orig: m.from, brush: 'green' }, { orig: m.from, dest: m.to, brush: 'green' }];
  if (run.hint >= 1) return [...base, { orig: m.from, brush: 'green' }];
  return base;
}

function useHint() {
  const run = screen.run;
  if (run.phase !== 'mine' || run.hint >= 2) return;
  const m = run.entry.chapter.moves[run.idx];
  run.hint++;
  run.missed.add(run.idx); // a hint counts as a miss
  screen.board.shapes(hintShapes(run, m));
  draw();
}

/** A comment that waits for the ✓ before the line goes on. */
function showCheck(text, then) {
  const run = screen.run;
  run.phase = 'check';
  run.comment = text;
  run.onCheck = then;
  draw();
}

function summary() {
  const run = screen.run;
  run.phase = 'summary';
  run.comment = '';
  screen.board.lock(); // the last move's arrows stay on the board
  draw();
}

// --- Drawing -------------------------------------------------------------------------

function drawHeader() {
  const { study, chapter } = screen.run.entry;
  const $ = (id) => screen.root.querySelector(`#${id}`);
  $('lnStudy').textContent = study.name;
  $('lnSection').textContent = chapter.section || '';
}

function draw() {
  const run = screen.run;
  const { chapter } = run.entry;
  const body = screen.root.querySelector('#lnBody');
  const footer = screen.root.querySelector('#lnFooter');

  if (run.phase === 'summary') {
    const total = run.targets.length;
    const missed = [...run.missed].sort((a, b) => a - b);
    const right = total - missed.length;
    body.innerHTML = `
      <div class="ln-summary">
        <div class="score"><span>${run.mode === 'misses' ? 'Misses redone' : 'Line complete'}</span>
          <span class="${right === total ? 'perfect' : ''}">${right} / ${total}</span></div>
        ${missed.length
          ? `<div class="missed"><span class="label">Missed:</span>${missed.map((i) => `<span class="chip-miss">${esc(moveLabel(chapter, i, true))}</span>`).join('')}</div>`
          : `<div class="perfect-msg">${ICONS.check} Perfect! Every move right first try.</div>`}
      </div>`;
    footer.innerHTML = `
      <div class="ln-actions">
        <div class="row">
          <button class="btn" data-act="redo-misses" ${missed.length ? '' : 'disabled'}>Redo misses</button>
          <button class="btn" data-act="redo-line">Redo line</button>
        </div>
        <button class="btn primary block" data-act="next">Next line ${ICONS.arrowRight}</button>
      </div>`;
    return;
  }

  // The moves so far: mine green (first try) or red (missed); the opponent's bold.
  // Tapping one (while it's my move) shows that position again.
  const viewing = run.view !== null;
  const tappable = canReview(run.phase);
  const asked = new Set(run.targets);
  const moves = chapter.moves.slice(0, run.idx).map((m, i) => {
    const mine = m.color === chapter.orientation;
    let cls = 'mv opp';
    if (mine) cls = asked.has(i) && (run.mode === 'line' || i < run.idx) ? (run.missed.has(i) ? 'mv miss' : 'mv ok') : 'mv mine';
    if (!mine && i === run.idx - 1 && !viewing) cls += ' now';
    if (viewing && i === run.view - 1) cls += ' viewing';
    if (tappable) cls += ' tap';
    return `<span class="${cls}"${tappable ? ` data-act="view" data-ply="${i}"` : ''}>${esc(moveLabel(chapter, i))}</span>`;
  });
  if ((run.phase === 'mine' || run.phase === 'bounce') && !viewing) moves.push('<span class="mv turn">…</span>');
  const waiting = run.phase === 'check' && !viewing;
  const text = viewing ? viewComment(chapter, run.view) : run.comment;
  const comment = text
    ? `<div class="comment ln-comment${waiting ? ' waiting' : ''}"${waiting ? ' data-act="check"' : ''}>
        <span class="text">${esc(text)}</span>
        ${waiting ? `<button class="ln-check" data-act="check" aria-label="Got it, continue"><span>${ICONS.check}</span></button>` : ''}
      </div>`
    : '';
  body.innerHTML = `${comment}<div class="moves">${moves.join('')}</div>`;

  if (run.phase === 'mine' || run.phase === 'bounce' || run.phase === 'check') {
    const label = run.hint === 0 ? 'Hint' : run.hint === 1 ? 'Show the move' : 'Hint shown';
    const hintOff = run.phase !== 'mine' || run.hint >= 2;
    footer.innerHTML = stepRow({
      viewing,
      canBack: tappable && (viewing ? run.view > 0 : run.idx > 0),
      canFwd: tappable && viewing,
      main: `<button class="btn grow ln-hint" data-act="hint" ${hintOff ? 'disabled' : ''}>${ICONS.bulb}${label}</button>`,
    });
  } else {
    footer.innerHTML = '';
  }
}

/** Look at the position after `v` moves (with its comment and arrows); the live one ends it. */
function setView(v) {
  const run = screen.run;
  if (!canReview(run.phase)) return;
  const n = Math.max(0, Math.min(v, run.idx));
  if (n >= run.idx) return goLive();
  run.view = n;
  screen.board.lock();
  screen.board.set(posAt(run.entry.chapter, n));
  draw();
}

/** Back to the live position, where the drill goes on. */
function goLive() {
  const run = screen.run;
  if (run.view === null) return;
  const { chapter } = run.entry;
  run.view = null;
  screen.board.set(posAt(chapter, run.idx), { silent: true });
  if (run.phase === 'mine') {
    const m = chapter.moves[run.idx];
    screen.board.shapes(hintShapes(run, m));
    screen.board.allow(chapter.orientation, destsFor(m.fenBefore));
  }
  draw();
}

/** "1.d4", "f5", or "1...f5" when a line starts with Black's move (`full`: always with a number). */
export function moveLabel(chapter, i, full = false) {
  const m = chapter.moves[i];
  const num = m.fenBefore.split(' ')[5];
  if (m.color === 'white') return `${num}.${m.san}`;
  return i === 0 || full ? `${num}...${m.san}` : m.san;
}

function onClick(e) {
  const btn = e.target.closest('[data-act]');
  if (!btn || btn.disabled || !screen) return;
  const run = screen.run;
  const act = btn.dataset.act;
  if (act === 'view') return setView(Number(btn.dataset.ply) + 1);
  if (act === 'prev') return setView((run.view ?? run.idx) - 1);
  if (act === 'fwd') return setView((run.view ?? run.idx) + 1);
  if (act === 'live') return goLive();
  if (act === 'hint') useHint();
  else if (act === 'check' && run.phase === 'check') {
    const then = run.onCheck;
    run.onCheck = null;
    run.comment = '';
    then();
  } else if (act === 'redo-misses') startRun(run.entry, 'misses', [...run.missed].sort((a, b) => a - b));
  else if (act === 'redo-line') startRun(run.entry, 'line');
  else if (act === 'next') {
    startRun(nextEntry(), 'line');
  }
}
