// The chessboard (chessground, the board library Lichess uses), view-only for Preview.
// Board colors match the user's Lichess board; see .cg-wrap rules in css/app.css.

import { Chessground } from '../vendor/chessground/chessground.min.js';

/**
 * Create a board in `el`.
 * pos: { fen, orientation, lastMove: [from, to] | undefined, shapes: [{orig, dest?, brush}] }
 */
export function createBoard(el, pos) {
  const cg = Chessground(el, {
    fen: pos.fen,
    orientation: pos.orientation,
    lastMove: pos.lastMove,
    viewOnly: true,
    coordinates: true,
    animation: { enabled: true, duration: 180 },
    highlight: { lastMove: true, check: false },
    drawable: { enabled: false, visible: true, autoShapes: pos.shapes || [] },
  });
  const onResize = () => cg.redrawAll();
  window.addEventListener('resize', onResize);
  return {
    /** Show a position. `instant` skips the piece animation (e.g. when switching lines). */
    set(next, { instant = false } = {}) {
      if (instant) cg.set({ animation: { enabled: false } });
      cg.set({ fen: next.fen, orientation: next.orientation, lastMove: next.lastMove });
      cg.setAutoShapes(next.shapes || []);
      if (instant) cg.set({ animation: { enabled: true, duration: 180 } });
    },
    destroy() {
      window.removeEventListener('resize', onResize);
      cg.destroy();
    },
  };
}
