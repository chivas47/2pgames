# Two Seats

Two-player board games: **Third Ledge** (move and build) and **Long Way Round** (race and hedges).
Play on one device, online with an invite link, or against a bot.

- `public/` is the site. No build step. Online play needs the server, so use `npm run dev`;
  everything else also works by opening `public/index.html`.
- `public/js/*-engine.js` hold the rules, with no DOM. They run in the browser and in Node, and
  `apply(state, move)` throws on any illegal or malformed move, so a server can run them on untrusted input.
- `public/js/shell.js` holds the screens, `public/js/online.js` the connection to the server.
- `server/room.mjs` is an online room: seats, turns, undo by consent, rematch. No Cloudflare code.
- `server/worker.mjs` runs rooms on Cloudflare, one Durable Object each, and documents the API.

```
npm install
npm test        # rules, rooms, and the real Worker in Cloudflare's local runtime
npm run dev     # site and server on localhost
```
