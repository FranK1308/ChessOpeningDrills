# OpeningsApp — plan

A web app for drilling my chess opening repertoire from my Lichess studies.
Pinned to the phone home screen as **COD** (Chess Opening Drills; PWA). Works on iPhone and Android.
Hosted on **GitHub Pages**.

## Lichess connection

- **Login:** "Log in with Lichess" (OAuth), read access to studies only. The login stays on the device.
- **Pick studies to import:** the app lists all my studies (public and private), and I tick which ones to import.
  Unticked studies are left alone, and nothing is ever changed or deleted on Lichess.
- **Sync on open:** download every selected study and compare it with the saved copy; only changed ones are
  re-read. (Lichess's "last edited" time isn't trusted: it doesn't reliably change on every edit.)
  Offline → use the last synced copy.
- **Arrows and highlighted squares** drawn in the studies come through with the comments and are shown on the board.

API endpoints (tested 2026-12-03 with a public study; browser access from another site is allowed):
- Study list: `GET https://lichess.org/api/study/by/{username}` → one line per study: id, name, createdAt, updatedAt.
  Private studies appear only when logged in (not tested yet).
- Study PGN: `GET https://lichess.org/api/study/{studyId}.pgn` → all chapters, with comments and variations.

## How my studies are set up

- **One chapter = one line.** There is never more than one move saved in a position, for either side.
- **Study → Section → Chapter.** A chapter whose name starts and ends with dashes, like
  `------ Staunton Gambit ------`, is a **section header**: the chapters after it (until the next header)
  belong to that section. Chapters before the first header have no section. Headers are never drilled.
  A header's own moves are the starting moves that define the section; they and its comments are
  ignored for now (maybe shown in Preview later).
  Exception: a dash-named chapter **with moves and no chapters after it** in its section (next chapter is
  another header, or it's the last chapter) is a **one-line section**: the chapter itself is its only line.
  This is how "King's Indian Defense" and "The Hedgehog" in the Reti study work.
- **One side per study.** The side I play is the Orientation (white/black) that most of the study's
  chapters have on Lichess (on a tie: the first chapter's). Section headers don't count. Chapters set
  differently on Lichess are overruled, since some orientations on Lichess are set wrong.
- A chapter may start from a custom position (FEN).

## Core (build first)

- Login, study list and picker, import and sync, saved on the device.
- Turn each chapter into a line: the moves, the position before each move, and the comment and arrows on each move.
- **Simple record** for each of my moves: times right and times wrong. It's tied to the position and move,
  so editing or reordering studies on Lichess doesn't reset it.

**Piece sounds:** every move on a board plays Lichess's "Standard" sounds (Move, Capture; a check plays Move, as on Lichess), loaded
from lichess.org at runtime (not copied into the repo: Lichess doesn't allow redistributing them).
Fallback when they can't load: wood knocks in `sounds/` (Kenney "Impact Sounds", CC0), in Preview, Lines and anywhere else pieces move; jumps (switching lines) are silent.
On/off switch on the Account screen. On iPhone it follows the silent switch.

## Modes

1. **Preview:** go through chapters and step through their lines, with comments and arrows.
2. **Train lines:** the computer plays the opponent's moves, and I play the move saved in the study.
   - Tapping one of my pieces marks where it can legally go: a green dot, a ring on a capture (like Lichess).
     Tapping a square it can't reach just drops the selection (not a mistake).
   - Wrong move (a legal move that isn't in the study) → the piece goes to that square, then slides back to where it came from.
   - **Hint** button → shows which piece to move.
   - Right move with **no comment** on it → the opponent's reply plays automatically.
   - Comment on **my** move → pops up after I play it correctly, with a ✓ button next to it; the opponent
     replies only once I tap ✓ (I've read it).
   - Comment on the **opponent's** move → pops up after they play it and stays visible until I play the
     right move (no ✓ needed).
   - **Order:** random from the practice-set pool, every line once before any repeats.
   - **Session:** endless, until I leave. No status text or stats on the screen for now (stats will be
     shown another way, to be decided); my moves in the move list are green (first try) or red (not).
   - **Hint:** first tap highlights the piece, second tap shows the move as an arrow. Using a hint
     counts as a mistake on that move.
   - **Line end:** if the last move has a comment, it waits for the ✓ like any comment on my move. Then (or
     straight away if there's no comment) a short summary replaces the comment and move list:
     "Line complete  x / y" (my moves right first try / my moves in the line) and the moves I missed as
     red chips (e.g. 3...g6); with no misses: "Perfect! Every move right first try." in green. Buttons: **Redo misses** and **Redo line** side by side, **Next line** below.
     Redo misses = replay only the positions I got wrong, each with a quick lead-up (greyed out if no misses).
   - Only the study and section are shown, never the line name (it would give the moves away).
   - Design: "Lines" page of the design canvas (decided 2026-12-04).
3. **Random positions:** a random position (my move) from a random line, with a quick lead-up of the moves before it.
   I play the correct move, then the next random position follows, and so on.
   Same rules as mode 2 for wrong moves, hints and comments.
   - **Lead-up:** the last 2 moves (my previous move + the opponent's reply) play quickly, then it's my move.
     The move list shows just those moves.
   - **After the drill's last right move:** its comment (if any) just stays up and the buttons become
     **Continue** (play the rest of the line: my moves still asked, nothing counts towards the streak or the
     record) and **Next drill**. When the line runs out after Continue, ‹ › and Next drill are left
     (the moves can still be looked through).
   - **Looking back:** tap any played move, or ‹ ›, to see that position with its comment and arrows again
     (all moves from move 1 are listed); Continue returns to the live position. Same in Lines.
   - **Session:** endless, with a **streak** counter (positions right first try in a row; a miss or hint resets it).
   - **Picking:** purely random from the practice-set pool for now (misses don't come back sooner).
   - **Skip the shared start:** in each section, the moves all its lines have in common (until they first
     differ) are never picked; only my moves from the point where the lines drift apart can come up.
     The split point is found by comparing the lines with each other move by move: it's the first move
     where two lines play *different* moves. A line that just stops early (not fully entered) doesn't
     count as drifting apart, so it can't pull the split point forward.
     Section header chapters (the "---- Name ----" title chapters) are left out of the comparison: they
     only give the section its name.
     Worked out from all lines of the section in the study (not just the ones in my practice sets), so
     picking a single line from a section doesn't make every move "shared".
     One-line sections and lines with no section: compared with the other lines of the whole study instead.
   - Design: "Positions" page of the design canvas (decided 2026-12-04).

**Choosing what to train** (modes 2 and 3): **practice sets** (built 2026-12-04; see the
"Practice sets" page of the design canvas).
- Home shows "Practicing from <sets> · N lines"; tapping it opens the Practice sets screen.
- Tick one or more sets. Built-in: All, All White, All Black, one per study. Plus my own sets.
- Several sets together make **one pool of lines, each line once** (no double counting).
- **My own sets** (Edit set screen): name, description, and a tree Study → Section → Line with tickboxes
  (✓ all / – some / empty none). Studies show "x of y sections" while every section is fully in or out,
  otherwise "x of y lines". Ticked whole studies/sections pick up lines added later on Lichess.
- **Saving:** only the button at the bottom saves (the set, or the set selection). Going back discards changes
  (asks "Discard your changes?" first if something changed). **Built 2026-12-04.**

## Next

1. **Stats** (next up): use the right/wrong record of every move.
2. Then **smarter picking** in Positions and Streaks (weighting, misses sooner), based on the stats.

Open: stray arrows — cause found 2026-12-04 (chessground's arrow layer got out of step with its
state; fixed by redrawing it whenever the arrows change). Watching with the temporary readout
(now shows `svg N` = arrows actually drawn); remove the readout once it stays clean.

## Later

- **Section starting moves.** A section header's own moves and comments stay unused (decided 2026-12-04).
- **Mode 3 weighting.** Refine the random picks instead of purely random: some positions come up more often in
  real games, and some lines go deeper than others.
- Branching lines: several replies saved in one position.
- Transpositions in mode 3: the same position reached through different lines.
- Drilling weak spots, using the right/wrong record.

## Decide when we get there

- Procedure for choosing what to train.
- GitHub repo name.

## Build order

1. Core: **built** (2026-12-03), live on GitHub Pages and working on my phone. Sections added 2026-12-04.
2. Mode 1: Preview: **built** 2026-12-04 (Studies → Sections → line viewer with board, comments, arrows).
3. Mode 2: Train lines: **built** 2026-12-04 (#/lines). Study arrows/circles are shown with the move they belong to (like its comment) and stay on the board at the end of the line.
4. Mode 3: Random positions: **built** 2026-12-04 (#/positions).
5. Streaks (between Lines and Positions): **built** 2026-12-04 (#/streaks). A lead-up of the last 4 moves,
   then find the next 3 of my moves in a row (the opponent replies in between; "1 / 3" shows progress).
   Everything else as in Positions: shared section start skipped, comments, hint, wrong move slides back,
   own streak counter (streaks right first try in a row), keeps its streak and current drill when I leave.
   A line too short for 3 of my moves after its split point gives its longest possible streaks.
