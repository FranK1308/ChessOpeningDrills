// Turns a Lichess study PGN export into chapters the app can drill.
//
// Each chapter is one line (see PLAN.md): we follow the main line only.
// Any variations in the PGN are skipped silently.
//
// Study → Section → Chapter: a chapter named like "------ Staunton Gambit ------" is a section
// header. The chapters after it (until the next header) belong to that section. Header chapters
// are never drilled; their own moves and comments are ignored for now. Exception: a dash-named
// chapter with moves and nothing after it in its section is a one-line section (see applySections).

import { Chess } from '../vendor/chess.js';

// Bump when the parsed shape changes, so cached studies get re-parsed on the next sync.
export const PARSER_VERSION = 4;

const BRUSHES = { G: 'green', R: 'red', Y: 'yellow', B: 'blue' };
const SUPPORTED_VARIANTS = new Set(['', 'Standard', 'From Position']);
const SECTION_HEADER = /^\s*-{2,}\s*(.*?)\s*-{2,}\s*$/;

/** Parse a whole study export (one or more chapters). */
export function parseStudyPgn(text) {
  const chapters = splitGames(text).map((game, i) => parseChapter(game, i));
  applySections(chapters);
  applyStudySide(chapters);
  return chapters;
}

/**
 * Mark section headers and tell every other chapter which section it is in.
 * Header: `isSectionHeader: true`, `section` = its name. Others: `section` = the name of the
 * header above them, or null when no header comes before them.
 */
export function applySections(chapters) {
  let current = null;
  for (const c of chapters) {
    const m = SECTION_HEADER.exec(c.name);
    if (m) {
      c.isSectionHeader = true;
      c.section = m[1];
      current = m[1];
    } else {
      c.isSectionHeader = false;
      c.section = current;
    }
  }
  // A dash-named chapter with moves but no chapters after it is a one-line section:
  // the chapter itself is that section's only line (e.g. "---- The Hedgehog ----" in a Reti study).
  chapters.forEach((c, i) => {
    const next = chapters[i + 1];
    const empty = !next || next.isSectionHeader;
    if (c.isSectionHeader && empty && c.moves.length > 0) {
      c.isSectionHeader = false;
      c.singleLineSection = true;
    }
  });
}

/** Number of named sections in a study (one-line sections included). */
export function sectionCount(chapters) {
  return groupBySection(chapters).filter((g) => g.name !== null).length;
}

/**
 * Group a study's chapters by section, in study order:
 * [{ name: null | 'Staunton Gambit', chapters: [...] }]. Header chapters are left out;
 * a section with a header but no chapters still appears (empty).
 */
export function groupBySection(chapters) {
  const groups = [];
  for (const c of chapters) {
    if (c.isSectionHeader) { groups.push({ name: c.section, chapters: [] }); continue; }
    let g = groups[groups.length - 1];
    if (!g || g.name !== c.section) { g = { name: c.section, chapters: [] }; groups.push(g); }
    g.chapters.push(c);
  }
  return groups;
}

/** The chapters that get drilled: everything except section headers. */
export function drillChapters(chapters) {
  return chapters.filter((c) => !c.isSectionHeader);
}

/**
 * A study is drilled from one side only. Lichess stores the side per chapter and some can be
 * set wrong, so every chapter gets the side most chapters have (on a tie: the first one's).
 * Section headers don't vote. The value Lichess had is kept in `lichessOrientation`.
 * Returns the study's side.
 */
export function applyStudySide(chapters) {
  if (!chapters.length) return null;
  const voters = chapters.some((c) => !c.isSectionHeader) ? chapters.filter((c) => !c.isSectionHeader) : chapters;
  const black = voters.filter((c) => c.orientation === 'black').length;
  const white = voters.length - black;
  const side = black > white ? 'black' : white > black ? 'white' : voters[0].orientation;
  for (const c of chapters) {
    c.lichessOrientation = c.orientation;
    c.orientation = side;
  }
  return side;
}

/** Split a multi-game PGN into one string per game. */
export function splitGames(text) {
  const t = text.replace(/\r\n?/g, '\n').trim();
  if (!t) return [];
  // A new game starts with a tag line right after a blank line.
  return t.split(/\n[ \t]*\n(?=\[\w+ ")/).map((g) => g.trim()).filter(Boolean);
}

/** Parse one chapter. Never throws: problems are reported in `error`. */
export function parseChapter(pgn, index = 0) {
  const { headers, movetext } = splitHeaders(pgn);
  const chapterUrl = headers.ChapterURL || '';
  const chapter = {
    id: (/\/study\/\w+\/(\w+)/.exec(chapterUrl) || [])[1] || `chapter-${index + 1}`,
    index,
    name: headers.ChapterName || headers.Event || `Chapter ${index + 1}`,
    url: chapterUrl,
    orientation: headers.Orientation === 'black' ? 'black' : 'white',
    startFen: headers.FEN || null,
    intro: { text: '', shapes: [] },
    moves: [],
    error: null,
  };

  const variant = headers.Variant || '';
  if (!SUPPORTED_VARIANTS.has(variant)) {
    chapter.error = `Unsupported variant: ${variant}`;
    return chapter;
  }

  let chess;
  try {
    chess = chapter.startFen ? new Chess(chapter.startFen) : new Chess();
  } catch {
    chapter.error = 'Invalid starting position';
    return chapter;
  }
  if (!chapter.startFen) chapter.startFen = chess.fen();

  let depth = 0;
  for (const tok of tokenize(movetext)) {
    if (tok.type === '(') { depth++; continue; }
    if (tok.type === ')') { depth = Math.max(0, depth - 1); continue; }
    if (depth > 0) continue;

    if (tok.type === 'comment') {
      const target = chapter.moves.length ? chapter.moves[chapter.moves.length - 1] : chapter.intro;
      addComment(target, tok.value);
      continue;
    }

    // A move on the main line.
    const fenBefore = chess.fen();
    let mv;
    try {
      mv = chess.move(cleanSan(tok.value));
    } catch {
      mv = null;
    }
    if (!mv) {
      const moveNo = Math.floor(chapter.moves.length / 2) + 1;
      chapter.error = `Illegal move "${tok.value}" near move ${moveNo}`;
      break;
    }
    chapter.moves.push({
      ply: chapter.moves.length,
      san: mv.san,
      uci: mv.from + mv.to + (mv.promotion || ''),
      from: mv.from,
      to: mv.to,
      color: mv.color === 'w' ? 'white' : 'black',
      fenBefore,
      fenAfter: chess.fen(),
      comment: '',
      shapes: [],
    });
  }
  return chapter;
}

/** The moves the user has to find in this chapter (their side, per the chapter's orientation). */
export function userMoves(chapter) {
  return chapter.moves.filter((m) => m.color === chapter.orientation);
}

/**
 * Position key for the practice record: board, side to move, castling and en passant.
 * Leaves out the move counters so the same position reached at a different move number matches.
 */
export function positionKey(fen) {
  return fen.split(' ').slice(0, 4).join(' ');
}

// ---------------------------------------------------------------------------

function splitHeaders(pgn) {
  const headers = {};
  const lines = pgn.split('\n');
  let i = 0;
  for (; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const m = /^\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]$/.exec(line);
    if (!m) break;
    headers[m[1]] = m[2].replace(/\\(.)/g, '$1');
  }
  return { headers, movetext: lines.slice(i).join('\n') };
}

function tokenize(s) {
  const tokens = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '{') {
      const end = s.indexOf('}', i + 1);
      const stop = end < 0 ? s.length : end;
      tokens.push({ type: 'comment', value: s.slice(i + 1, stop) });
      i = stop + 1;
      continue;
    }
    if (c === ';') {
      const end = s.indexOf('\n', i);
      const stop = end < 0 ? s.length : end;
      tokens.push({ type: 'comment', value: s.slice(i + 1, stop) });
      i = stop;
      continue;
    }
    if (c === '(' || c === ')') { tokens.push({ type: c }); i++; continue; }

    let j = i;
    while (j < s.length && !/[\s{}();]/.test(s[j])) j++;
    const word = s.slice(i, j);
    i = j;

    if (/^\$\d+$/.test(word)) continue; // NAG like $1
    if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(word)) continue; // result
    const san = word.replace(/^\d+\.+/, ''); // "1." / "1..." / "1.e4"
    if (!san || /^\d+$/.test(san)) continue;
    tokens.push({ type: 'move', value: san });
  }
  return tokens;
}

function cleanSan(san) {
  return san
    .replace(/[?!]+$/, '') // annotations like !? or ??
    .replace(/^0-0-0/, 'O-O-O')
    .replace(/^0-0/, 'O-O');
}

/** Pull Lichess arrows/highlights ([%cal], [%csl]) out of a comment, drop other [%...] commands. */
export function parseComment(raw) {
  const shapes = [];
  const text = raw
    .replace(/\[%(\w+)\s*([^\]]*)\]/g, (_, cmd, arg) => {
      if (cmd === 'cal' || cmd === 'csl') {
        for (const part of arg.split(',')) {
          const m = /^([GRYB])([a-h][1-8])([a-h][1-8])?$/.exec(part.trim());
          if (m) shapes.push(m[3] ? { brush: BRUSHES[m[1]], orig: m[2], dest: m[3] } : { brush: BRUSHES[m[1]], orig: m[2] });
        }
      }
      return ' ';
    })
    .replace(/\s+/g, ' ')
    .trim();
  return { text, shapes };
}

function addComment(target, raw) {
  const { text, shapes } = parseComment(raw);
  const key = 'comment' in target ? 'comment' : 'text';
  if (text) target[key] = target[key] ? `${target[key]}\n${text}` : text;
  target.shapes.push(...shapes);
}
