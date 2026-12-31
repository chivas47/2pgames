/* One online room: two seats, one game, and what each seat may do. No Cloudflare code here;
   worker.mjs stores `room` and carries the messages. Every change goes through act(), which
   either succeeds or throws a RoomError and leaves the room as it was. */
import Ledge from '../public/js/third-ledge-engine.js';
import Hedge from '../public/js/long-way-round-engine.js';

const GAMES = {
  'third-ledge': { start: Ledge.start, apply: Ledge.apply },
  'long-way-round': { start: Hedge.init, apply: Hedge.apply },
};
const HISTORY = 60; // positions kept for undo

export class RoomError extends Error {
  constructor(code) { super(code); this.code = code; }
}
const need = (ok, code) => { if (!ok) throw new RoomError(code); };
const choice = v => (typeof v === 'string' && v.length <= 20 ? v : undefined);

/* seat 0 (Red) belongs to whoever creates the room */
export function createRoom({ game, opts }, token) {
  need(typeof game === 'string' && Object.hasOwn(GAMES, game), 'unknown-game');
  const o = Object.fromEntries(['first', 'gear', 'kit0', 'kit1'].map(k => [k, choice(opts?.[k])]));
  const first = o.first === '0' || o.first === '1' ? +o.first : Math.floor(Math.random() * 2);
  return { game, opts: o, tokens: [token, null], hist: [GAMES[game].start({ ...o, first })], n: 0, undo: null, rematch: [false, false] };
}

export const seatOf = (room, token) => room.tokens.indexOf(token);

/* Safe to repeat: the same token always gets the same seat back. */
export function join(room, token) {
  if (seatOf(room, token) < 0) { need(room.tokens[1] === null, 'full'); room.tokens[1] = token; }
  return seatOf(room, token);
}

const now = room => room.hist[room.hist.length - 1];
/* the last earlier position where this seat was to move, or -1 */
function undoTo(room, seat) {
  if (now(room).win !== null) return -1;
  let i = room.hist.length - 2;
  while (i >= 0 && room.hist[i].t !== seat) i--;
  return i;
}

/* `m.n` is the position the player was looking at, so late or repeated messages can't hit the wrong one. */
export function act(room, seat, m) {
  need(m && typeof m === 'object', 'malformed');
  need(room.tokens[1] !== null, 'waiting');
  need(m.n === room.n, 'stale');
  const s = now(room), changed = hist => { room.hist = hist; room.n++; room.undo = null; room.rematch = [false, false]; };
  switch (m.type) {
    case 'move': {
      need(s.win === null, 'over');
      need(s.t === seat, 'not-your-turn');
      let next;
      try { next = GAMES[room.game].apply(s, m.move); } catch { throw new RoomError('illegal'); }
      return changed([...room.hist, next].slice(-HISTORY));
    }
    case 'undo':
      need(room.undo === null, 'already-asked');
      need(undoTo(room, seat) >= 0, 'nothing-to-undo');
      room.undo = seat;
      return;
    case 'undo-answer':
      need(room.undo === 1 - seat, 'nothing-asked');
      if (m.yes === true) changed(room.hist.slice(0, undoTo(room, room.undo) + 1));
      else room.undo = null;
      return;
    case 'undo-cancel':
      need(room.undo === seat, 'nothing-asked');
      room.undo = null;
      return;
    case 'rematch':
      need(s.win !== null, 'not-over');
      room.rematch[seat] = true;
      if (room.rematch[1 - seat]) changed([GAMES[room.game].start({ ...room.opts, first: 1 - s.first })]);
      return;
    default: throw new RoomError('malformed');
  }
}

/* What one seat is shown. Tokens never leave the server. */
export function view(room, seat, online) {
  return {
    type: 'state', game: room.game, seat, n: room.n, state: now(room), joined: room.tokens[1] !== null, online,
    undo: room.undo, canUndo: room.undo === null && undoTo(room, seat) >= 0, rematch: room.rematch,
  };
}
