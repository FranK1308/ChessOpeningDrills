// Preview: browse every imported study. Studies → Line viewer (all lines of the study,
// with the current section shown above the line).
// Routes: #/preview · #/preview/<studyId>

import { groupBySection, drillChapters, sectionCount } from './pgn.js';
import { createBoard } from './board.js';
import { esc, plural, ICONS, topbar, homeButton, sideChip } from './ui.js';

const studySide = (s) => s.chapters[0]?.orientation || 'white';
const groupName = (g) => g.name ?? 'Other lines';

// The last line viewed per study, so reopening a study continues there (this device only).
const LAST_LINE_KEY = 'drills.preview.lastLine';
function lastLines() {
  try { return JSON.parse(localStorage.getItem(LAST_LINE_KEY) || '{}'); } catch { return {}; }
}
function saveLastLine(studyId, chapterId) {
  try { localStorage.setItem(LAST_LINE_KEY, JSON.stringify({ ...lastLines(), [studyId]: chapterId })); } catch { /* fine */ }
}

// --- Studies --------------------------------------------------------------------

export function renderStudies(root, studies) {
  const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  const ordered = [
    ...studies.filter((s) => studySide(s) === 'white').sort(byName),
    ...studies.filter((s) => studySide(s) === 'black').sort(byName),
  ];
  root.innerHTML = `
    ${topbar({ title: 'Preview', back: '#/', icon: ICONS.eye })}
    <main class="content">
      ${ordered.length ? `<div class="list">${ordered.map(studyCard).join('')}</div>` : `
        <div class="empty"><p>No studies imported yet.</p><a class="btn primary" href="#/choose">Choose studies</a></div>`}
    </main>`;
}

function studyCard(s) {
  const sections = sectionCount(s.chapters);
  const chapters = drillChapters(s.chapters).length;
  const sub = sections ? `${plural(sections, 'section')} · ${plural(chapters, 'chapter')}` : plural(chapters, 'chapter');
  return `
    <a class="card" href="#/preview/${encodeURIComponent(s.id)}">
      <span class="grow">
        <span class="title">${esc(s.name)}</span>
        <span class="sub" style="display:block">${sub}</span>
      </span>
      ${sideChip(studySide(s))}
      <span class="chev">${ICONS.chevron}</span>
    </a>`;
}

// --- Line viewer ------------------------------------------------------------------

let viewer = null; // { key, line, step, board }

export function renderLine(root, study) {
  // Every line of the study, in order, grouped by section (empty sections left out).
  const groups = groupBySection(study.chapters).filter((g) => g.chapters.length);
  const lines = groups.flatMap((g) => g.chapters);
  // For each line: its section and its place within that section.
  const where = groups.flatMap((g, gi) => g.chapters.map((_, i) => ({ g: gi, i, n: g.chapters.length })));
  const showSections = groups.some((g) => g.name !== null);
  const title = study.name;
  const back = '#/preview';
  const key = study.id;

  // Keep the position when the screen is redrawn (e.g. after a sync); otherwise continue
  // from the line viewed last time in this study.
  if (viewer?.board) viewer.board.destroy();
  if (!viewer || viewer.key !== key) {
    const lastId = lastLines()[study.id];
    viewer = { key, line: Math.max(0, lines.findIndex((c) => c.id === lastId)), step: 0 };
  }
  viewer.line = Math.min(viewer.line, Math.max(0, lines.length - 1));

  if (!lines.length) {
    root.innerHTML = `
      ${topbar({ title: esc(title), back, right: homeButton() })}
      <main class="content"><div class="empty"><p style="margin:0">No lines here yet.</p></div></main>`;
    return;
  }

  root.innerHTML = `
    ${topbar({ title: esc(title), back, right: homeButton() })}
    <div class="line-switch">
      <button class="line-name" id="lineSwipe" aria-haspopup="listbox" aria-expanded="false">
        ${showSections ? '<span class="section"><span class="section-name" id="lineSection"></span><span class="section-count" id="sectionCount"></span></span>' : ''}
        <span class="row">
          <span class="name-wrap"><span class="name" id="lineName"></span></span>
        </span>
        <span class="progress" id="lineProgress"></span>
      </button>
      <div class="line-menu" id="lineMenu" role="listbox" hidden>${lineMenu(showSections ? groups : null, lines)}</div>
    </div>
    <div class="stage" id="stage">
    <div class="board-wrap"><div class="cg-wrap" id="board"></div></div>
    <main class="content viewer has-footer">
      <div class="comment" id="comment" hidden></div>
      <div class="moves" id="moves"></div>
    </main>
    </div>
    <div class="footer"><div class="inner">
      <button class="btn" id="prev" aria-label="Previous move" style="flex:1">${ICONS.back}</button>
      <button class="btn primary" id="next" style="flex:2"></button>
    </div></div>`;

  const $ = (id) => root.querySelector(`#${id}`);
  viewer.board = createBoard($('board'), position(lines[viewer.line], viewer.step));

  // The line header stays put (it never slides); its progress bar moves smoothly.
  // Section line (small) + line name (big); count and progress are within the current section.
  const drawHeader = () => {
    const w = where[viewer.line];
    if (showSections) {
      $('lineSection').textContent = groupName(groups[w.g]);
      $('sectionCount').textContent = `${w.g + 1} / ${groups.length}`;
    }
    $('lineName').textContent = lineLabel(lines[viewer.line]);
    // Up to 12 lines in the section: one segment per line. More: one bar that fills up.
    // Updated in place (not rebuilt) so the CSS transitions can animate the change.
    const p = $('lineProgress');
    const many = w.n > 12;
    p.classList.toggle('bar', many);
    if (many) {
      if (!p.querySelector('.fill')) p.innerHTML = '<span class="fill"></span>';
      p.firstChild.style.width = `${((w.i + 1) / w.n) * 100}%`;
    } else {
      if (p.querySelector('.fill') || p.children.length !== w.n) p.innerHTML = Array.from({ length: w.n }, () => '<span class="seg"></span>').join('');
      [...p.children].forEach((s, i) => { s.className = `seg${i === w.i ? ' on' : i < w.i ? ' done' : ''}`; });
    }
    saveLastLine(study.id, lines[viewer.line].id);
    root.querySelectorAll('#lineMenu .lm-item').forEach((b) => {
      const on = Number(b.dataset.line) === viewer.line;
      b.classList.toggle('current', on);
      b.setAttribute('aria-selected', on);
    });
  };

  const draw = ({ instant = false } = {}) => {
    const chapter = lines[viewer.line];
    const last = chapter.moves.length;
    viewer.step = Math.min(viewer.step, last);
    const step = viewer.step;
    drawHeader();

    $('moves').innerHTML = [
      `<button class="mv${step === 0 ? ' current' : ''}" data-step="0">Start</button>`,
      ...chapter.moves.map((m, i) => {
        const mine = m.color === chapter.orientation;
        return `<button class="mv${mine ? ' mine' : ''}${step === i + 1 ? ' current' : ''}" data-step="${i + 1}">${esc(moveLabel(chapter, i))}</button>`;
      }),
    ].join('');

    const text = step === 0 ? chapter.intro.text : chapter.moves[step - 1].comment;
    const problem = chapter.error && step === last ? `⚠ ${chapter.error}` : '';
    const shown = [text, problem].filter(Boolean).join('\n');
    $('comment').hidden = !shown;
    $('comment').textContent = shown;

    $('prev').disabled = step === 0;
    const atEnd = step === last;
    const lastLine = viewer.line === lines.length - 1;
    const next = $('next');
    if (!atEnd) next.innerHTML = `<span class="sr-only">Next move</span>${ICONS.next}`;
    else if (!lastLine) {
      // Last line of its section: the next line starts a new section.
      const endOfSection = showSections && where[viewer.line + 1].g !== where[viewer.line].g;
      next.innerHTML = `${endOfSection ? 'Next section' : 'Next line'} ${ICONS.arrowRight}`;
    }
    else next.innerHTML = 'Back to studies';
    next.dataset.mode = !atEnd ? 'move' : !lastLine ? 'line' : 'done';

    viewer.board.set(position(chapter, step), { instant });
    root.querySelector('.mv.current')?.scrollIntoView({ block: 'nearest' });
  };

  // Switching line slides the whole line (header, board, moves) like a card:
  // out in the swipe direction, the new one in from the other side.
  let sliding = false;
  // `neutral` (picking from the list): a plain fade, no left/right movement.
  const showLine = async (n, { neutral = false } = {}) => {
    if (n < 0 || n >= lines.length || n === viewer.line || sliding) return;
    const dir = neutral ? 0 : n > viewer.line ? 1 : -1; // 1 = next: content moves left
    // The header (name, count, progress bar) switches right away and animates in place;
    // only the board and moves slide.
    viewer.line = n;
    viewer.step = 0;
    drawHeader();
    let applied = false;
    const apply = () => { applied = true; draw({ instant: true }); };
    const stage = $('stage');
    if (!stage.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) { apply(); return; }
    // Never wait longer than the animation should take (e.g. if the app is backgrounded mid-slide).
    const run = (frames, opts) => {
      const a = stage.animate(frames, opts);
      const timeout = new Promise((r) => setTimeout(r, opts.duration + 120));
      return Promise.race([a.finished, timeout]).catch(() => {}).finally(() => a.cancel());
    };
    sliding = true;
    try {
      await run(
        [{ transform: 'translateX(0)', opacity: 1 }, { transform: `translateX(${-dir * 35}%)`, opacity: 0 }],
        { duration: 90, easing: 'ease-in', fill: 'forwards' },
      );
      apply();
      await run(
        [{ transform: `translateX(${dir * 35}%)`, opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }],
        { duration: 140, easing: 'ease-out' },
      );
    } finally {
      if (!applied) apply();
      sliding = false;
    }
  };
  const goLine = (d) => showLine(viewer.line + d);

  // Tap the line name = list of lines.
  const menu = $('lineMenu');
  const swipe = $('lineSwipe');
  const setMenu = (open) => {
    menu.hidden = !open;
    swipe.setAttribute('aria-expanded', open);
    if (open) menu.querySelector('.current')?.scrollIntoView({ block: 'center' });
  };
  let swiped = false; // a swipe that ended on the name shouldn't also open the list
  swipe.addEventListener('click', () => { if (!swiped) setMenu(menu.hidden); });
  swipe.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setMenu(menu.hidden); } });

  // Swipe left/right anywhere below the top bar = next/previous line.
  root.classList.add('viewer-mode');
  let start = null;
  root.onpointerup = (e) => {
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    start = null;
    swiped = Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5;
    if (swiped) { setMenu(false); goLine(dx < 0 ? 1 : -1); }
    setTimeout(() => { swiped = false; }, 0);
  };
  root.onpointercancel = () => { start = null; };
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('[data-line]');
    if (!b) return;
    setMenu(false);
    showLine(Number(b.dataset.line), { neutral: true });
  });
  // Close the list when tapping anywhere else.
  root.onpointerdown = (e) => {
    if (!menu.hidden && !menu.contains(e.target) && !swipe.contains(e.target)) setMenu(false);
    // Swipes start anywhere except the top bar (and not inside the open line list, which scrolls).
    start = e.target.closest('.topbar, .line-menu') ? null : { x: e.clientX, y: e.clientY };
  };
  $('prev').onclick = () => {
    if (held) { held = false; return; }
    if (viewer.step > 0) { viewer.step--; draw(); }
  };
  // Tapping fast through the moves shouldn't spill into the next line: after reaching the end
  // with a tap on ▶, "Next line" ignores taps for 0.7 s (slightly dimmed meanwhile).
  let lockUntil = 0;
  $('next').onclick = (e) => {
    if (held) { held = false; return; } // the tap that ended a long press does nothing more
    const btn = e.currentTarget;
    const mode = btn.dataset.mode;
    if (mode === 'move') {
      viewer.step++;
      draw();
      if (btn.dataset.mode !== 'move') {
        lockUntil = Date.now() + 700;
        btn.classList.add('cooldown');
        setTimeout(() => btn.classList.remove('cooldown'), 700);
      }
      return;
    }
    if (Date.now() < lockUntil) return;
    if (mode === 'line') goLine(1); else location.hash = back;
  };

  // Hold ▶ = jump to the end of the line, hold ◀ = back to the start.
  let held = false;
  const holdToJump = (btn, jump) => {
    let timer = null;
    const cancel = () => { clearTimeout(timer); timer = null; };
    btn.addEventListener('pointerdown', () => {
      held = false;
      timer = setTimeout(() => { timer = null; held = true; jump(); }, 450);
    });
    btn.addEventListener('pointerup', cancel);
    btn.addEventListener('pointerleave', cancel);
    btn.addEventListener('pointercancel', cancel);
    btn.addEventListener('contextmenu', (e) => e.preventDefault()); // no long-press menu
  };
  holdToJump($('next'), () => {
    if ($('next').dataset.mode !== 'move') return;
    viewer.step = lines[viewer.line].moves.length;
    draw();
  });
  holdToJump($('prev'), () => { viewer.step = 0; draw(); });
  $('moves').onclick = (e) => {
    const b = e.target.closest('[data-step]');
    if (b) { viewer.step = Number(b.dataset.step); draw(); }
  };
  draw();
}

/** Leaving the viewer: free the board. */
export function leaveLine() {
  if (viewer?.board) { viewer.board.destroy(); viewer.board = null; }
  const root = document.getElementById('app');
  root.onpointerdown = root.onpointerup = root.onpointercancel = null;
  root.classList.remove('viewer-mode');
}

/** A line's display name (one-line sections use the clean section name, without dashes). */
function lineLabel(chapter) {
  return chapter.singleLineSection ? chapter.section : chapter.name;
}

/**
 * The list behind the line name. With `groups` the lines are split under bold section titles
 * (tapping a title jumps to that section's first line); otherwise a plain list.
 * data-line = index in `lines`.
 */
function lineMenu(groups, lines) {
  const item = (c) => `<button class="lm-item" role="option" data-line="${lines.indexOf(c)}">${esc(lineLabel(c))}</button>`;
  if (!groups) return lines.map(item).join('');
  return groups.map((g) => `
    <button class="lm-title" data-line="${lines.indexOf(g.chapters[0])}" data-title="1">${esc(groupName(g))}</button>
    ${g.chapters.map(item).join('')}`).join('');
}

/** Board state after `step` moves of a chapter (0 = start position). */
function position(chapter, step) {
  if (step === 0) return { fen: chapter.startFen, orientation: chapter.orientation, lastMove: undefined, shapes: chapter.intro.shapes };
  const m = chapter.moves[step - 1];
  return { fen: m.fenAfter, orientation: chapter.orientation, lastMove: [m.from, m.to], shapes: m.shapes };
}

/** "1.d4", "f5", or "1...f5" when a line starts with Black's move. */
function moveLabel(chapter, i) {
  const m = chapter.moves[i];
  const num = m.fenBefore.split(' ')[5];
  if (m.color === 'white') return `${num}.${m.san}`;
  return i === 0 ? `${num}...${m.san}` : m.san;
}
