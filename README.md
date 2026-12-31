# Two Seats

Two-player board games: **Third Ledge** (move and build) and **Long Way Round** (race and hedges).
Play on one device, or against a bot.

- `public/` is the site. No build step: open `public/index.html`.
- `public/js/*-engine.js` hold the rules, with no DOM. They run in the browser and in Node, and
  `apply(state, move)` throws on any illegal or malformed move, so a server can run them on untrusted input.
- `npm test` runs the rules tests.
