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
- **One side per study.** The side I play is the Orientation (white/black) that most of the study's
  chapters have on Lichess (on a tie: the first chapter's). Chapters set differently on Lichess are
  overruled and marked in the app, since some orientations on Lichess are set wrong.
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

**Choosing what to train** (modes 2 and 3): from the imported studies. I'll describe the exact procedure when we get there.

## Later

- **Section-header chapters.** Some chapters are dividers, named like `------ Staunton Gambit ------`.
  Show them as headings that group the chapters below them, and leave them out of training.
  (Reminder from 2026-12-04: not handled yet, they currently count as normal lines.)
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

1. Core: **built** (2026-12-03). Tested locally with the public test study. Still to verify on GitHub Pages:
   real Lichess login, private studies, offline mode, pinning to the home screen.
2. Mode 1: Preview
3. Mode 2: Train lines
4. Mode 3: Random positions
