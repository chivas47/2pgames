# Two Seats

Two-player board games: **Third Ledge** (move and build) and **Long Way Round** (race and hedges).
Play on one device or against a bot. The online server is built; its screens are not yet.

- `public/` is the site. No build step: open `public/index.html`.
- `public/js/*-engine.js` hold the rules, with no DOM. They run in the browser and in Node, and
  `apply(state, move)` throws on any illegal or malformed move, so a server can run them on untrusted input.
- `server/room.mjs` is an online room: seats, turns, undo by consent, rematch. No Cloudflare code.
- `server/worker.mjs` runs rooms on Cloudflare, one Durable Object each, and documents the API.

```
npm install
npm test        # rules, rooms, and the real Worker in Cloudflare's local runtime
npm run dev     # site and server on localhost
```
