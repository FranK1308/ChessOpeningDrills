// Positions: random positions (my move) from the active practice sets, each after a quick
// lead-up of the last 2 moves. Route: #/positions. Design: "Positions" page of the canvas;
// rules in PLAN.md.
//
// - Only positions after the point where the lines of a section drift apart can come up
//   (see splitPoints): the shared start of a section would come up over and over.
// - Wrong move slides back, Hint (piece, then arrow), comments as in Lines.
// - Right move: a comment on it waits for the ✓ (or a tap on it), otherwise the next position
//   starts by itself. The streak counts positions right first try in a row.

import { createBoard } from './board.js';
import * as db from './db.js';
import { groupBySection } from './pgn.js';
import { practiceLines, posAt, studyShapes, destsFor, moveLabel } from './lines.js';
import { playMoveSound } from './sound.js';
import { esc, ICONS, topbar, homeButton } from './ui.js';

const LEAD_UP = 2; // moves replayed before each position
const LEAD_DELAY = 450; // ms between lead-up moves
const NEXT_DELAY = 700; // ms after a right move (without a comment) before the next position
const BOUNCE_DELAY = 380;

let screen = null; // { root, board, timers, entries, picks, cur }

// The streak and the position I'm on survive leaving the screen (and closing the app):
// coming back continues with the same position. This device only.
const SAVE_KEY = 'drills.positions';
function loadSaved() {
  try { return JSON.parse(localStorage.getItem(SAVE_KEY) || '{}'); } catch { return {}; }
}
function save(patch) {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify({ ...loadSaved(), ...patch })); } catch { /* private mode */ }
}
let streak = loadSaved().streak || 0;

export function leavePositions() {
  if (!screen) return;
  screen.timers.forEach(clearTimeout);
  clearInterval(screen.debugTimer);
  screen.board?.destroy();
  screen = null;
}

export function renderPositions(root, ctx) {
  // Keep playing when the app redraws (e.g. a sync finishing in the background).
  if (screen && screen.root === root && root.querySelector('.positions-screen')) return;
  leavePositions();

  const entries = [...practiceLines(ctx).values()];
  const picks = candidates(entries);
  if (!picks.length) {
    root.innerHTML = `
      ${topbar({ title: 'Positions', back: '#/', right: homeButton() })}
      <main class="content"><div class="empty">
        <p>No positions to practice in your practice sets.</p>
        <a class="btn primary" href="#/sets">Choose practice sets</a>
      </div></main>`;
    return;
  }

  root.innerHTML = `
    <div class="positions-screen">
      ${topbar({ title: 'Positions', back: '#/', right: homeButton() })}
      <div class="lines-head with-streak">
        <span class="names">
          <span class="study ellipsis" id="psStudy"></span>
          <span class="section ellipsis" id="psSection"></span>
        </span>
        <span class="streak" id="psStreak" title="Positions right first try in a row">${ICONS.flame}<span></span></span>
      </div>
      <div class="board-wrap" id="psWrap"><div class="cg-wrap" id="psBoard"></div></div>
      <div class="ln-debug" id="psDebug"></div>
      <main class="content viewer has-footer" id="psBody"></main>
      <div class="footer"><div class="inner" id="psFooter"></div></div>
    </div>`;

  screen = { root, board: null, timers: [], picks, cur: null, last: null };
  const first = savedPosition(picks) || pickNext();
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

// --- Which positions can come up -------------------------------------------------------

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

/** Every position that can come up: { entry, plies } per line, my moves after the split point. */
export function candidates(entries) {
  const splits = new Map(); // study id → Map(chapter id → split)
  const byLine = [];
  for (const entry of entries) {
    const { study, chapter } = entry;
    if (!splits.has(study.id)) splits.set(study.id, splitPoints(study));
    const split = splits.get(study.id).get(chapter.id) ?? 0;
    const plies = chapter.moves.map((m, i) => i).filter((i) => i >= split && chapter.moves[i].color === chapter.orientation);
    if (plies.length) byLine.push({ entry, plies });
  }
  return byLine;
}

/** The position I was on when I left, if it can still come up (practice sets / studies may have changed). */
function savedPosition(picks) {
  const { key, ply } = loadSaved();
  const line = picks.find((l) => l.entry.key === key);
  if (!line || !line.plies.includes(ply)) return null;
  screen.last = `${key}#${ply}`;
  return { entry: line.entry, ply };
}

/** A random line, then a random position in it (never the same position twice in a row). */
function pickNext() {
  const { picks } = screen;
  let p;
  for (let tries = 0; tries < 10; tries++) {
    const line = picks[Math.floor(Math.random() * picks.length)];
    p = { entry: line.entry, ply: line.plies[Math.floor(Math.random() * line.plies.length)] };
    const key = `${p.entry.key}#${p.ply}`;
    if (key !== screen.last || tries === 9) { screen.last = key; break; }
  }
  return p;
}

// --- Playing a position --------------------------------------------------------------

function later(fn, ms) { screen.timers.push(setTimeout(fn, ms)); }

/** Show a position: jump to the lead-up start, play the last 2 moves, then it's my move. */
function start(p) {
  screen.timers.forEach(clearTimeout);
  screen.timers = [];
  const { chapter, study } = p.entry;
  const from = Math.max(0, p.ply - LEAD_UP);
  // Coming back to a position I already missed: it still counts as missed.
  const missed = loadSaved().missedAt === `${p.entry.key}#${p.ply}`;
  const cur = { ...p, from, idx: from, phase: 'lead', hint: 0, missed, comment: '' };
  screen.cur = cur;
  save({ key: p.entry.key, ply: p.ply, ...(missed ? {} : { missedAt: null }) });
  screen.root.querySelector('#psStudy').textContent = study.name;
  screen.root.querySelector('#psSection').textContent = chapter.section || '';
  screen.root.querySelector('#psWrap').classList.remove('fading');
  screen.board.lock();
  screen.board.set(posAt(chapter, from), { instant: true });
  draw();
  const step = () => {
    if (cur !== screen?.cur) return;
    if (cur.idx >= cur.ply) return myTurn();
    const m = chapter.moves[cur.idx];
    screen.board.set(posAt(chapter, cur.idx + 1));
    cur.comment = m.color !== chapter.orientation ? m.comment : '';
    cur.idx++;
    draw();
    // My turn starts right away (I can pick a piece while the last lead-up move is still sliding).
    if (cur.idx >= cur.ply) return myTurn();
    later(step, LEAD_DELAY);
  };
  later(step, 300);
}

function myTurn() {
  const cur = screen.cur;
  const { chapter } = cur.entry;
  cur.phase = 'mine';
  screen.board.allow(chapter.orientation, destsFor(chapter.moves[cur.ply].fenBefore));
  draw();
}

function onUserMove(from, to, captured) {
  const cur = screen?.cur;
  if (!cur || cur.phase !== 'mine') return;
  const { chapter } = cur.entry;
  const m = chapter.moves[cur.ply];
  screen.board.lock();

  if (from === m.from && to === m.to) {
    db.addAttempt(m.fenBefore, m.uci, !cur.missed).catch(() => {});
    screen.board.set(posAt(chapter, cur.ply + 1)); // plays the sound
    streak = cur.missed ? 0 : streak + 1;
    save({ streak });
    cur.idx = cur.ply + 1;
    cur.comment = '';
    if (m.comment) {
      cur.phase = 'check';
      cur.comment = m.comment;
      return draw();
    }
    cur.phase = 'done';
    draw();
    return later(next, NEXT_DELAY);
  }

  // A legal move that isn't the study move: it slides back, and the streak is gone.
  playMoveSound(captured ? 'capture' : 'move');
  cur.missed = true;
  breakStreak();
  cur.phase = 'bounce';
  draw();
  later(() => {
    if (cur !== screen?.cur) return;
    screen.board.set(posAt(chapter, cur.ply), { silent: true });
    screen.board.shapes(hintShapes(cur, m));
    later(() => {
      if (cur !== screen?.cur) return;
      cur.phase = 'mine';
      screen.board.allow(chapter.orientation, destsFor(m.fenBefore));
      draw();
    }, 220);
  }, BOUNCE_DELAY);
}

/** A miss or a hint ends the streak right away (so leaving and coming back can't dodge it). */
function breakStreak() {
  const c = screen?.cur;
  streak = 0;
  save({ streak, missedAt: c ? `${c.entry.key}#${c.ply}` : null });
}

function hintShapes(cur, m) {
  const base = studyShapes(cur.entry.chapter, cur.ply);
  if (cur.hint >= 2) return [...base, { orig: m.from, brush: 'green' }, { orig: m.from, dest: m.to, brush: 'green' }];
  if (cur.hint >= 1) return [...base, { orig: m.from, brush: 'green' }];
  return base;
}

/** Next position: the board fades briefly while it switches. */
function next() {
  if (!screen) return;
  const p = pickNext();
  screen.root.querySelector('#psWrap').classList.add('fading');
  later(() => start(p), 180);
}

// --- Drawing -------------------------------------------------------------------------

function draw() {
  const cur = screen.cur;
  const { chapter } = cur.entry;
  const $ = (id) => screen.root.querySelector(`#${id}`);

  const s = $('psStreak');
  s.lastChild.textContent = String(streak);
  s.classList.toggle('on', streak > 0);

  // Moves: just the lead-up, then my move (green / red) or "…".
  const moves = [];
  for (let i = cur.from; i < Math.min(cur.idx, cur.ply); i++) {
    const now = i === cur.ply - 1 && cur.idx <= cur.ply;
    moves.push(`<span class="mv opp${now ? ' now' : ''}">${esc(moveLabel(chapter, i, i === cur.from))}</span>`);
  }
  if (cur.idx > cur.ply) moves.push(`<span class="mv ${cur.missed ? 'miss' : 'ok'}">${esc(moveLabel(chapter, cur.ply, cur.ply === cur.from))}</span>`);
  else if (cur.phase === 'mine' || cur.phase === 'bounce') moves.push('<span class="mv turn">…</span>');

  const waiting = cur.phase === 'check';
  const comment = cur.comment
    ? `<div class="comment ln-comment${waiting ? ' waiting' : ''}"${waiting ? ' data-act="check"' : ''}>
        <span class="text">${esc(cur.comment)}</span>
        ${waiting ? `<button class="ln-check" data-act="check" aria-label="Got it, continue"><span>${ICONS.check}</span></button>` : ''}
      </div>`
    : '';
  $('psBody').innerHTML = `${comment}<div class="moves">${moves.join('')}</div>`;

  const canHint = cur.phase === 'mine' && cur.hint < 2;
  const label = cur.hint === 0 ? 'Hint' : cur.hint === 1 ? 'Show the move' : 'Hint shown';
  $('psFooter').innerHTML = `<button class="btn block ln-hint" data-act="hint" ${canHint ? '' : 'disabled'}>${ICONS.bulb}${label}</button>`;
}

function onClick(e) {
  const btn = e.target.closest('[data-act]');
  if (!btn || btn.disabled || !screen) return;
  const cur = screen.cur;
  if (btn.dataset.act === 'hint' && cur.phase === 'mine' && cur.hint < 2) {
    cur.hint++;
    cur.missed = true; // a hint counts as a miss
    breakStreak();
    screen.board.shapes(hintShapes(cur, cur.entry.chapter.moves[cur.ply]));
    draw();
  } else if (btn.dataset.act === 'check' && cur.phase === 'check') {
    cur.phase = 'done';
    cur.comment = '';
    draw();
    next();
  }
}
