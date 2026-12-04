// The chessboard (chessground, the board library Lichess uses).
// View-only for Preview; playable for Lines (pass `onUserMove`).
// Board colors match the user's Lichess board; see .cg-wrap rules in css/app.css.

import { Chessground } from '../vendor/chessground/chessground.min.js';
import { Chess } from '../vendor/chess.js';
import { playMoveSound } from './sound.js';

const pieceCount = (fen) => (fen.split(' ')[0].match(/[a-z]/gi) || []).length;
const inCheck = (fen) => { try { return new Chess(fen).inCheck(); } catch { return false; } };

/** Which sound a change of position makes: check, capture (a piece left the board) or a plain move. */
export function soundFor(prevFen, nextFen) {
  if (inCheck(nextFen)) return 'check';
  return pieceCount(nextFen) < pieceCount(prevFen) ? 'capture' : 'move';
}
const ANIMATION = { enabled: true, duration: 180 };

/**
 * Create a board in `el`.
 * pos: { fen, orientation, lastMove: [from, to] | undefined, shapes: [{orig, dest?, brush}] }
 * opts.onUserMove(from, to): makes the board playable; called after the user moves a piece.
 */
export function createBoard(el, pos, { onUserMove } = {}) {
  const playable = !!onUserMove;
  const cg = Chessground(el, {
    fen: pos.fen,
    orientation: pos.orientation,
    lastMove: pos.lastMove,
    viewOnly: !playable,
    coordinates: true,
    animation: ANIMATION,
    highlight: { lastMove: true, check: false },
    // Nothing can move until `allow` says whose pieces and where (Lines).
    movable: {
      free: false,
      color: undefined,
      dests: new Map(),
      showDests: true,
      events: {
        // The caller plays the sound: the right move by showing the new position,
        // a wrong one with playMoveSound (it knows whether it was a capture).
        after: (from, to, meta) => onUserMove?.(from, to, !!(meta && meta.captured)),
      },
    },
    premovable: { enabled: false },
    draggable: { enabled: playable, showGhost: true },
    selectable: { enabled: playable },
    drawable: { enabled: false, visible: true, autoShapes: pos.shapes || [] },
  });
  const onResize = () => cg.redrawAll();
  window.addEventListener('resize', onResize);
  let fen = pos.fen;
  // Set the arrows/circles and redraw that layer right away from scratch. chessground skips the
  // redraw when it thinks nothing changed, and its drawing could get out of step with its state:
  // arrows from the previous drill stayed on screen though none were set (seen on Android).
  const setShapes = (list) => {
    cg.setAutoShapes(list || []);
    cg.state.drawable.prevSvgHash = '#stale';
    cg.state.dom.redrawNow();
  };
  return {
    /**
     * Show a position. `instant` skips the piece animation and the sound (e.g. when switching lines);
     * `silent` only skips the sound. Otherwise a changed position plays the move sound
     * (capture sound when a piece left the board).
     */
    set(next, { instant = false, silent = false } = {}) {
      if (!instant && !silent && next.fen !== fen) playMoveSound(soundFor(fen, next.fen));
      fen = next.fen;
      if (instant) cg.set({ animation: { enabled: false } });
      cg.set({ fen: next.fen, orientation: next.orientation, lastMove: next.lastMove });
      setShapes(next.shapes);
      if (instant) cg.set({ animation: ANIMATION });
    },
    /** Let the user move pieces of `color` (white/black) to `dests` (Map from → [to]). */
    allow(color, dests) {
      cg.set({ turnColor: color, movable: { color, dests } });
    },
    /** Nobody can move. */
    lock() {
      cg.set({ movable: { color: undefined, dests: new Map() } });
      cg.selectSquare(null);
    },
    shapes(list) { setShapes(list); },
    /** TEMPORARY (stray-arrow hunt): what the board is drawing right now ("svg" = shapes on screen). */
    debugShapes() {
      const d = cg.state.drawable;
      const fmt = (l) => (l || []).map((s) => `${s.orig}${s.dest || ''}`).join(',') || '-';
      const onScreen = el.querySelectorAll('svg.cg-shapes > g > g, svg.cg-custom-svgs > g > g').length;
      return `auto ${fmt(d.autoShapes)} · user ${fmt(d.shapes)} · svg ${onScreen} · draw ${d.enabled ? 'ON' : 'off'}${d.current ? ' (drawing)' : ''}`;
    },
    destroy() {
      window.removeEventListener('resize', onResize);
      cg.destroy();
    },
  };
}
