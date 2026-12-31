/* Runs the real Worker in Cloudflare's local runtime and talks to it as two browsers would. */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join as path } from 'node:path';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';

const ROOT = new URL('..', import.meta.url).pathname, data = mkdtempSync(path(tmpdir(), 'two-seats-'));
let proc, port, log = '';
const token = () => randomBytes(16).toString('hex');

async function start() {
  const s = createServer().listen(0, '127.0.0.1'); await once(s, 'listening'); port = s.address().port; s.close(); await once(s, 'close');
  proc = spawn(process.execPath, [path(ROOT, 'node_modules/wrangler/bin/wrangler.js'), 'dev', '--ip', '127.0.0.1', '--port', port, '--inspector-port', '0', '--persist-to', data, '--show-interactive-dev-session=false'],
    { cwd: ROOT, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' } });
  proc.stdout.on('data', d => { log += d; }); proc.stderr.on('data', d => { log += d; });
  for (let i = 0; i < 200; i++) {
    if (proc.exitCode !== null) break;
    try { if ((await fetch(`http://127.0.0.1:${port}/`)).ok) return; } catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 150));
  }
  throw Error('server did not start\n' + log);
}
async function halt() { if (proc.exitCode === null) { proc.kill('SIGTERM'); await once(proc, 'exit'); } }
before(start);
after(async () => { await halt(); rmSync(data, { recursive: true, force: true }); });

const post = async (url, body) => {
  const r = await fetch(`http://127.0.0.1:${port}/api/${url}`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) };
};
/* a socket with an inbox: next(test) resolves with the first message, past or future, that passes */
function connect(code, t) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/api/rooms/${code}/socket`, ['two-seats', t]), inbox = [], waiting = new Set();
  ws.onmessage = e => { inbox.push(e.data === 'pong' ? { type: 'pong' } : JSON.parse(e.data)); waiting.forEach(f => f()); };
  const closed = new Promise(r => { ws.onclose = e => r(e.code); });
  const next = ok => new Promise((res, rej) => {
    const timer = setTimeout(() => { waiting.delete(look); rej(Error('no such message; got ' + JSON.stringify(inbox))); }, 5000);
    const look = () => { const i = inbox.findIndex(ok); if (i >= 0) { clearTimeout(timer); waiting.delete(look); res(inbox.splice(0, i + 1).at(-1)); } };
    waiting.add(look); look();
  });
  return { ws, next, closed, send: m => ws.send(typeof m === 'string' ? m : JSON.stringify(m)) };
}

test('two players: play, disconnect, survive a server restart, stay private', async () => {
  const a = token(), b = token();
  const made = await post('rooms', { game: 'long-way-round', opts: { first: '0' }, token: a });
  assert.equal(made.status, 201);
  assert.match(made.code, /^[2-9A-HJKMNP-Z]{8}$/);
  const { code } = made;

  const red = connect(code, a);
  assert.equal((await red.next(m => m.type === 'state')).joined, false);
  const look = async () => (await fetch(`http://127.0.0.1:${port}/api/rooms/${code}`)).json();
  assert.deepEqual(await look(), { game: 'long-way-round', open: true });
  assert.deepEqual(await post(`rooms/${code}/join`, { token: b }), { status: 200, game: 'long-way-round', seat: 1 });
  assert.equal((await post(`rooms/${code}/join`, { token: b })).seat, 1);
  assert.deepEqual(await look(), { game: 'long-way-round', open: false });
  assert.equal((await post(`rooms/${code}/join`, { token: token() })).status, 409);
  assert.equal(await connect(code, token()).closed, 4401);

  let blue = connect(code, b);
  await red.next(m => m.joined && m.online[1]);
  assert.equal((await blue.next(m => m.type === 'state')).seat, 1);

  blue.send({ type: 'move', n: 0, move: { k: 'm', to: 13 } });
  assert.equal((await blue.next(m => m.type === 'error')).error, 'not-your-turn');
  blue.send('{nonsense');
  assert.equal((await blue.next(m => m.type === 'error')).error, 'malformed');
  red.send({ type: 'move', n: 0, move: { k: 'm', to: 67 } });
  const seen = await blue.next(m => m.n === 1);
  assert.deepEqual(seen.state.p, [67, 4]);
  assert.ok(!JSON.stringify(seen).includes(a));
  red.send('ping');
  await red.next(m => m.type === 'pong');

  blue.ws.close();
  await red.next(m => m.n === 1 && !m.online[1]);
  red.ws.close();
  await halt();
  await start();

  blue = connect(code, b);
  const back = await blue.next(m => m.type === 'state');
  assert.equal(back.n, 1);
  assert.deepEqual(back.state.p, [67, 4]);
  blue.send({ type: 'move', n: 1, move: { k: 'm', to: 13 } });
  assert.deepEqual((await blue.next(m => m.n === 2)).state.p, [67, 13]);
  blue.send('x'.repeat(5000));
  assert.equal(await blue.closed, 1009);
});

test('bad requests are refused, and the site is served', async () => {
  const t = token();
  assert.equal((await post('rooms', 'nope')).status, 400);
  assert.equal((await post('rooms', { game: 'chess', token: t })).status, 400);
  assert.equal((await post('rooms', { game: 'third-ledge', token: 'short' })).status, 400);
  assert.equal((await post('rooms', { game: 'third-ledge', token: t, junk: 'x'.repeat(4000) })).status, 400);
  assert.equal((await post('rooms/ABCDEFGH/join', { token: t })).status, 404);
  assert.equal(await connect('ABCDEFGH', t).closed, 4404);
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/nothing`)).status, 404);
  assert.match(await (await fetch(`http://127.0.0.1:${port}/`)).text(), /Two Seats/);
});

test('too many requests from one address are slowed down', async () => {
  const t = token(), all = await Promise.all(Array.from({ length: 80 }, () => post('rooms/ABCDEFGH/join', { token: t })));
  assert.ok(all.some(r => r.status === 429));
});
