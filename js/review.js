// Looking back during a drill (Lines, Streaks, Positions): tap a played move, or use ‹ ›, to see
// that position again with its comment and arrows. "Continue" jumps back to the live position.
// Only while it's my move (or a comment waits for the ✓), never while moves are being played.

import { ICONS } from './ui.js';

// 'end' = Streaks/Positions after "Continue" reached the end of the line.
export const canReview = (phase) => phase === 'mine' || phase === 'check' || phase === 'end';

/** The footer row: ‹ › and, while looking back, "Continue" in place of `main` (the Hint button). */
export function stepRow({ viewing, canBack, canFwd, main }) {
  return `
    <div class="step-row">
      <button class="btn step" data-act="prev" aria-label="Previous move" ${canBack ? '' : 'disabled'}>${ICONS.back}</button>
      <button class="btn step" data-act="fwd" aria-label="Next move" ${canFwd ? '' : 'disabled'}>${ICONS.next}</button>
      ${viewing ? `<button class="btn primary grow" data-act="live">Continue ${ICONS.arrowRight}</button>` : main}
    </div>`;
}

/** The comment shown while looking at the position after `view` moves (the intro at 0). */
export function viewComment(chapter, view) {
  return view === 0 ? chapter.intro.text : chapter.moves[view - 1].comment;
}
