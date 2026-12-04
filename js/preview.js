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
        <a class="card" href="${base}/all" style="margin-top:8px">
          <span class="mode-icon">${ICONS.layers}</span>
          <span class="grow">
            <span class="title">All sections</span>
            <span class="sub" style="display:block">${plural(total, 'line')}</span>
          </span>
          <span class="chev">${ICONS.chevron}</span>
        </a>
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
      <button class="icon-btn" id="prevLine" aria-label="Previous line">${ICONS.back}</button>
      <div class="line-name" id="lineSwipe"><span class="name" id="lineName"></span><span class="count" id="lineCount"></span></div>
      <button class="icon-btn" id="nextLine" aria-label="Next line">${ICONS.chevron}</button>
    </div>
    <div class="board-wrap"><div class="cg-wrap" id="board"></div></div>
    <main class="content viewer has-footer">
      <div class="moves" id="moves"></div>
      <div class="comment" id="comment" hidden></div>
    </main>
    <div class="footer"><div class="inner">
      <button class="btn" id="prev" aria-label="Previous move" style="flex:1">${ICONS.back}</button>
      <button class="btn primary" id="next" style="flex:2"></button>
    </div></div>`;

  const $ = (id) => root.querySelector(`#${id}`);
  viewer.board = createBoard($('board'), position(lines[viewer.line], viewer.step));

  const draw = () => {
    const chapter = lines[viewer.line];
    const last = chapter.moves.length;
    viewer.step = Math.min(viewer.step, last);
    const step = viewer.step;

    $('lineName').textContent = chapter.singleLineSection ? chapter.section : chapter.name;
    $('lineCount').textContent = `${viewer.line + 1}/${lines.length}`;
    $('prevLine').disabled = viewer.line === 0;
    $('nextLine').disabled = viewer.line === lines.length - 1;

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

    viewer.board.set(position(chapter, step));
    root.querySelector('.mv.current')?.scrollIntoView({ block: 'nearest' });
  };

  const goLine = (d) => {
    const n = viewer.line + d;
    if (n < 0 || n >= lines.length) return;
    viewer.line = n;
    viewer.step = 0;
    draw();
  };

  $('prevLine').onclick = () => goLine(-1);
  $('nextLine').onclick = () => goLine(1);

  // Swipe the line name: left = next line, right = previous line.
  let swipeX = null;
  const swipe = $('lineSwipe');
  swipe.addEventListener('pointerdown', (e) => { swipeX = e.clientX; });
  swipe.addEventListener('pointerup', (e) => {
    if (swipeX === null) return;
    const dx = e.clientX - swipeX;
    swipeX = null;
    if (Math.abs(dx) > 40) goLine(dx < 0 ? 1 : -1);
  });
  swipe.addEventListener('pointercancel', () => { swipeX = null; });
  $('prev').onclick = () => { if (viewer.step > 0) { viewer.step--; draw(); } };
  $('next').onclick = (e) => {
    const mode = e.currentTarget.dataset.mode;
    if (mode === 'move') { viewer.step++; draw(); } else if (mode === 'line') goLine(1); else location.hash = back;
  };
  $('moves').onclick = (e) => {
    const b = e.target.closest('[data-step]');
    if (b) { viewer.step = Number(b.dataset.step); draw(); }
  };
  draw();
}

/** Leaving the viewer: free the board. */
export function leaveLine() {
  if (viewer?.board) { viewer.board.destroy(); viewer.board = null; }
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
