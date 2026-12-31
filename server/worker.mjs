/* Cloudflare adapter. The site is served from public/; this handles /api:
     POST /api/rooms               { game, opts, token }  -> { code, seat }
     GET  /api/rooms/CODE                               -> { game, open }
     POST /api/rooms/CODE/join     { token }              -> { game, seat }
     GET  /api/rooms/CODE/socket   WebSocket, subprotocols "two-seats" and the token
   The browser makes its own secret token per room and keeps it, so a lost reply can simply be retried.
   Close codes that mean "don't reconnect": 4401 not your room, 4404 no such room, 4409 replaced by a newer tab. */
import { DurableObject } from 'cloudflare:workers';
import { RoomError, act, createRoom, join, seatOf, view } from './room.mjs';

const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // no 0/O, 1/I/L
const CODE = new RegExp(`^[${LETTERS}]{8}$`), TOKEN = /^[0-9a-f]{32}$/;
const KEEP = 30 * 24 * 3600 * 1000; // an untouched room is deleted after 30 days
const MAX_BODY = 2048, MAX_MESSAGE = 1024, TABS = 3;

const json = (data, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
const fail = (error, status) => json({ error }, status);

function newCode() {
  let out = '';
  while (out.length < 8) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 248 && out.length < 8) out += LETTERS[b % 31];
  return out;
}
async function body(request) {
  if (+request.headers.get('content-length') > MAX_BODY) return null;
  const text = await request.text();
  if (text.length > MAX_BODY) return null;
  try { const v = JSON.parse(text); return v && TOKEN.test(v.token) ? v : null; } catch { return null; }
}
/* A refused socket is opened and closed again, because browsers hide the reason for a failed upgrade. */
function refuse(code, reason) {
  const [client, server] = Object.values(new WebSocketPair());
  server.accept(); server.close(code, reason);
  return new Response(null, { status: 101, webSocket: client, headers: { 'sec-websocket-protocol': 'two-seats' } });
}

export default {
  async fetch(request, env) {
    const parts = new URL(request.url).pathname.split('/').slice(2), [root, code, action] = parts;
    if (root !== 'rooms' || parts.length > 3) return fail('not-found', 404);
    const { success } = await env.API_LIMIT.limit({ key: request.headers.get('cf-connecting-ip') ?? 'local' });
    if (!success) return fail('slow-down', 429);
    const room = c => env.ROOMS.get(env.ROOMS.idFromName(c));

    if (parts.length === 1) {
      if (request.method !== 'POST') return fail('method', 405);
      const b = await body(request);
      if (!b) return fail('malformed', 400);
      for (let i = 0; i < 5; i++) {
        const c = newCode(), r = await room(c).create({ game: b.game, opts: b.opts }, b.token);
        if (r.error === 'taken') continue;
        return r.error ? fail(r.error, 400) : json({ code: c, ...r }, 201);
      }
      return fail('try-again', 503);
    }
    if (parts.length === 2) {
      if (request.method !== 'GET') return fail('method', 405);
      const r = CODE.test(code) ? await room(code).look() : { error: 'no-room' };
      return r.error ? fail(r.error, 404) : json(r);
    }
    if (action === 'join') {
      if (request.method !== 'POST') return fail('method', 405);
      const b = await body(request);
      if (!b) return fail('malformed', 400);
      if (!CODE.test(code)) return fail('no-room', 404);
      const r = await room(code).join(b.token);
      return r.error ? fail(r.error, r.error === 'full' ? 409 : 404) : json(r);
    }
    if (action === 'socket') {
      if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return fail('upgrade-required', 426);
      if (!CODE.test(code)) return refuse(4404, 'no-room');
      return room(code).fetch(request);
    }
    return fail('not-found', 404);
  },
};

export class GameRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    /* keeps idle phones' connections checked without waking the room */
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(async () => { this.room = (await ctx.storage.get('room')) ?? null; });
  }
  /* Replies wait until the write is on disk (Durable Object output gate), so nobody sees a move that could be lost. */
  save() { this.room.touched = Date.now(); this.ctx.storage.put('room', this.room); }

  create(setup, token) {
    if (this.room) return { error: 'taken' };
    try { this.room = createRoom(setup, token); } catch (e) { if (e instanceof RoomError) return { error: e.code }; throw e; }
    this.save();
    this.ctx.storage.setAlarm(Date.now() + KEEP);
    return { seat: 0 };
  }
  look() { return this.room ? { game: this.room.game, open: this.room.tokens[1] === null } : { error: 'no-room' }; }
  join(token) {
    if (!this.room) return { error: 'no-room' };
    const known = seatOf(this.room, token) >= 0;
    let seat;
    try { seat = join(this.room, token); } catch (e) { if (e instanceof RoomError) return { error: e.code }; throw e; }
    if (!known) { this.save(); this.tell(); }
    return { game: this.room.game, seat };
  }
  fetch(request) {
    if (!this.room) return refuse(4404, 'no-room');
    const [protocol, token] = (request.headers.get('sec-websocket-protocol') ?? '').split(',').map(x => x.trim());
    const seat = protocol === 'two-seats' && TOKEN.test(token) ? seatOf(this.room, token) : -1;
    if (seat < 0) return refuse(4401, 'not-your-room');
    const open = this.ctx.getWebSockets(String(seat));
    const old = open.slice(0, Math.max(0, open.length - TABS + 1));
    for (const ws of old) ws.close(4409, 'replaced');
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [String(seat)]);
    this.tell();
    return new Response(null, { status: 101, webSocket: client, headers: { 'sec-websocket-protocol': 'two-seats' } });
  }

  webSocketMessage(ws, data) {
    if (typeof data !== 'string' || data.length > MAX_MESSAGE) return ws.close(1009, 'too-big');
    if (!this.room) return ws.close(4404, 'no-room');
    const seat = +this.ctx.getTags(ws)[0];
    let m = null;
    try { m = JSON.parse(data); } catch { /* act() refuses null */ }
    try { act(this.room, seat, m); } catch (e) {
      if (!(e instanceof RoomError)) throw e;
      /* the current position goes along, so a client that fell behind is right again at once */
      ws.send(JSON.stringify({ type: 'error', error: e.code }));
      return ws.send(JSON.stringify(view(this.room, seat, this.online())));
    }
    this.save();
    this.tell();
  }
  webSocketClose(ws) { this.tell(ws); }
  webSocketError(ws) { this.tell(ws); }

  live(seat, gone) { return this.ctx.getWebSockets(String(seat)).filter(ws => ws !== gone && ws.readyState === WebSocket.OPEN); }
  online(gone) { return [0, 1].map(p => this.live(p, gone).length > 0); }
  tell(gone) {
    if (!this.room) return;
    const online = this.online(gone);
    for (const p of [0, 1]) {
      const text = JSON.stringify(view(this.room, p, online));
      for (const ws of this.live(p, gone)) ws.send(text);
    }
  }

  async alarm() {
    const left = this.room ? this.room.touched + KEEP - Date.now() : 0;
    if (left > 0) return this.ctx.storage.setAlarm(Date.now() + left);
    this.room = null;
    for (const ws of this.ctx.getWebSockets()) ws.close(4404, 'no-room');
    await this.ctx.storage.deleteAll();
  }
}
