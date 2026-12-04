# Drills

A small web app for drilling a chess opening repertoire straight from your Lichess studies.
Open it on your phone and use **Add to Home Screen** to use it like an app.

- Log in with Lichess (read access to studies only; the login stays on your device).
- Pick which studies to import; they sync every time you open the app and work offline.
- Modes: Preview, Train lines, Random positions (in progress, see `PLAN.md`).

Plain HTML/CSS/JavaScript, no build step. Uses [chess.js](https://github.com/jhlywa/chess.js) (BSD-2-Clause) and
[chessground](https://github.com/lichess-org/chessground) (GPL-3.0-or-later, see `vendor/chessground/LICENSE`).

Run locally: `powershell -ExecutionPolicy Bypass -File tools\serve.ps1`, then open http://localhost:8123/.
Parser tests: http://localhost:8123/tests/pgn.test.html
