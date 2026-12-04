// Preview: browse every imported study. Studies → Sections → Line viewer.
// Routes: #/preview · #/preview/<studyId> · #/preview/<studyId>/<group index | all>

import { groupBySection, drillChapters, sectionCount } from './pgn.js';
import { createBoard } from './board.js';
import { esc, plural, ICONS, topbar, homeButton, sideChip } from './ui.js';

const studySide = (s) => s.chapters[0]?.orientation || 'white';
const hasSections = (s) => sectionCount(s.chapters) > 0;
const groupName = (g) => g.name ?? 'Other lines';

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
  const href = sections ? `#/preview/${encodeURIComponent(s.id)}` : `#/preview/${encodeURIComponent(s.id)}/all`;
  return `
    <a class="card" href="${href}">
      <span class="grow">
        <span class="title">${esc(s.name)}</span>
        <span class="sub" style="display:block">${sub}</span>
      </span>
      ${sideChip(studySide(s))}
      <span class="chev">${ICONS.chevron}</span>
    </a>`;
}

// --- Sections -------------------------------------------------------------------

export function renderSections(root, study) {
  const groups = groupBySection(study.chapters);
  const total = drillChapters(study.chapters).length;
  const base = `#/preview/${encodeURIComponent(study.id)}`;
  root.innerHTML = `
    ${topbar({ title: esc(study.name), back: '#/preview', right: homeButton() })}
    <main class="content">
      <div class="list">
        <a class="card" href="${base}/all" style="margin-bottom:8px">
          <span class="mode-icon">${ICONS.layers}</span>
          <span class="grow">
            <span class="title">All sections</span>
            <span class="sub" style="display:block">${plural(total, 'line')}</span>
          </span>
          <span class="chev">${ICONS.chevron}</span>
        </a>
        ${groups.map((g, i) => g.chapters.length ? `
          <a class="card" href="${base}/${i}">
            <span class="grow">
              <span class="title">${esc(groupName(g))}</span>
              <span class="sub" style="display:block">${plural(g.chapters.length, 'line')}</span>
            </span>
            <span class="chev">${ICONS.chevron}</span>
          </a>` : `
          <div class="card" aria-disabled="true" style="opacity:.55">
            <span class="grow">
              <span class="title">${esc(groupName(g))}</span>
              <span class="sub" style="display:block">No lines yet</span>
            </span>
          </div>`).join('')}
      </div>
    </main>`;
}

// --- Line viewer ------------------------------------------------------------------

let viewer = null; // { key, line, step, board }

export function renderLine(root, study, groupKey) {
  const groups = groupBySection(study.chapters);
  const isAll = groupKey === 'all';
  const group = isAll ? null : groups[Number(groupKey)];
  if (!isAll && !group) { location.hash = `#/preview/${encodeURIComponent(study.id)}`; return; }

  const lines = isAll ? drillChapters(study.chapters) : group.chapters;
  const title = isAll ? 'All lines' : groupName(group);
  const back = hasSections(study) ? `#/preview/${encodeURIComponent(study.id)}` : '#/preview';
  const key = `${study.id}/${groupKey}`;

  // Keep the position when the screen is redrawn (e.g. after a sync), reset it for a new section.
  if (viewer?.board) viewer.board.destroy();
  if (!viewer || viewer.key !== key) viewer = { key, line: 0, step: 0 };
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
        <span class="row">
          <span class="name-wrap"><span class="name" id="lineName"></span>${ICONS.caret}</span>
          <span class="count" id="lineCount"></span>
        </span>
        <span class="progress" id="lineProgress"></span>
      </button>
      <div class="line-menu" id="lineMenu" role="listbox" hidden>${lineMenu(isAll ? groups : null, lines)}</div>
    </div>
    <div class="stage" id="stage">
    <div class="board-wrap"><div class="cg-wrap" id="board"></div></div>
    <main class="content viewer has-footer">
      <div class="moves" id="moves"></div>
      <div class="comment" id="comment" hidden></div>
    </main>
    </div>
    <div class="footer"><div class="inner">
      <button class="btn" id="prev" aria-label="Previous move" style="flex:1">${ICONS.back}</button>
      <button class="btn primary" id="next" style="flex:2"></button>
    </div></div>`;

  const $ = (id) => root.querySelector(`#${id}`);
  viewer.board = createBoard($('board'), position(lines[viewer.line], viewer.step));

  // The line header stays put (it never slides); its progress bar moves smoothly.
  const drawHeader = () => {
    $('lineName').textContent = lineLabel(lines[viewer.line]);
    $('lineCount').textContent = `${viewer.line + 1} / ${lines.length}`;
    // Up to 12 lines: one segment per line. More: one bar that fills up (no hairline segments).
    // Updated in place (not rebuilt) so the CSS transitions can animate the change.
    const p = $('lineProgress');
    const many = lines.length > 12;
    p.classList.toggle('bar', many);
    if (many) {
      if (!p.querySelector('.fill')) p.innerHTML = '<span class="fill"></span>';
      p.firstChild.style.width = `${((viewer.line + 1) / lines.length) * 100}%`;
    } else {
      if (p.children.length !== lines.length) p.innerHTML = lines.map(() => '<span class="seg"></span>').join('');
      [...p.children].forEach((s, i) => { s.className = `seg${i === viewer.line ? ' on' : i < viewer.line ? ' done' : ''}`; });
    }
    root.querySelectorAll('#lineMenu [data-line]').forEach((b) => {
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
    else if (!lastLine) next.innerHTML = `Next line ${ICONS.arrowRight}`;
    else next.innerHTML = 'Back to sections';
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
  $('next').onclick = (e) => {
    if (held) { held = false; return; } // the tap that ended a long press does nothing more
    const mode = e.currentTarget.dataset.mode;
    if (mode === 'move') { viewer.step++; draw(); } else if (mode === 'line') goLine(1); else location.hash = back;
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
 * The list behind the line name. With `groups` (All sections) the lines are split under
 * bold section titles; otherwise it's just the section's lines. data-line = index in `lines`.
 */
function lineMenu(groups, lines) {
  const item = (c) => `<button class="lm-item" role="option" data-line="${lines.indexOf(c)}">${esc(lineLabel(c))}</button>`;
  if (!groups) return lines.map(item).join('');
  return groups.filter((g) => g.chapters.length).map((g) => `
    <div class="lm-title">${esc(groupName(g))}</div>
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
