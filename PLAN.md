# OpeningsApp — plan

A web app for drilling my chess opening repertoire from my Lichess studies.
Pinned to the phone home screen as **Drills** (PWA). Works on iPhone and Android.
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

## Modes

1. **Preview:** go through chapters and step through their lines, with comments and arrows.
2. **Train lines:** the computer plays the opponent's moves, and I play the move saved in the study.
   - Wrong move (anything not in the study) → the piece moves back.
   - **Hint** button → shows which piece to move.
   - Comment on **my** move → pops up after I play it correctly.
   - Comment on the **opponent's** move → pops up after they play it, before I move.
3. **Random positions:** a random position (my move) from a random line, with a quick lead-up of the moves before it.
   I play the correct move, then the next random position follows, and so on.
   Same rules as mode 2 for wrong moves, hints and comments.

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

## Later

- **Section starting moves.** Use a section header's own moves and comments (e.g. show them in Preview).
- **Mode 3 weighting.** Refine the random picks instead of purely random: some positions come up more often in
  real games, and some lines go deeper than others.
- Branching lines: several replies saved in one position.
- Transpositions in mode 3: the same position reached through different lines.
- Drilling weak spots, using the right/wrong record.

## Decide when we get there

- Order of chapters in mode 2.
- How long the lead-up in mode 3 is.
- Procedure for choosing what to train.
- GitHub repo name.

## Build order

1. Core: **built** (2026-12-03), live on GitHub Pages and working on my phone. Sections added 2026-12-04.
2. Mode 1: Preview: **built** 2026-12-04 (Studies → Sections → line viewer with board, comments, arrows).
3. Mode 2: Train lines
4. Mode 3: Random positions
