import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomError, act, createRoom, join, view } from '../server/room.mjs';
import Ledge from '../public/js/third-ledge-engine.js';

const A = 'a'.repeat(32), B = 'b'.repeat(32), C = 'c'.repeat(32);
const room = (game = 'long-way-round', opts = { first: '0' }) => { const r = createRoom({ game, opts }, A); join(r, B); return r; };
const refused = (r, seat, m, code) => {
  const before = JSON.stringify(r);
  assert.throws(() => act(r, seat, m), e => e instanceof RoomError && e.code === code, code);
  assert.equal(JSON.stringify(r), before);
};
const step = (r, seat, to) => act(r, seat, { type: 'move', n: r.n, move: { k: 'm', to } });

test('creating: only known games, and junk options are harmless', () => {
  for (const game of ['chess', 'toString', null, undefined]) assert.throws(() => createRoom({ game }, A), RoomError);
  const r = createRoom({ game: 'third-ledge', opts: { gear: 'on', kit0: 'constructor', kit1: { a: 1 }, first: 'x' } }, A);
  assert.ok(r.hist[0].kit.every(k => Object.hasOwn(Ledge.KITS, k)));
  assert.notEqual(r.hist[0].kit[0], r.hist[0].kit[1]);
});

test('joining: one opponent only, and repeating it is safe', () => {
  const r = createRoom({ game: 'long-way-round', opts: { first: '0' } }, A);
  refused(r, 0, { type: 'move', n: 0, move: { k: 'm', to: 67 } }, 'waiting');
  assert.equal(join(r, A), 0);
  assert.equal(join(r, B), 1);
  assert.equal(join(r, B), 1);
  assert.throws(() => join(r, C), e => e.code === 'full');
});

test('moves: only yours, in turn, legal and up to date', () => {
  const r = room();
  refused(r, 1, { type: 'move', n: 0, move: { k: 'm', to: 13 } }, 'not-your-turn');
  refused(r, 0, { type: 'move', n: 0, move: { k: 'm', to: 0 } }, 'illegal');
  refused(r, 0, { type: 'move', n: 0 }, 'illegal');
  for (const m of [null, 5, 'x']) refused(r, 0, m, 'malformed');
  refused(r, 0, { type: 'nope', n: 0 }, 'malformed');
  step(r, 0, 67);
  refused(r, 0, { type: 'move', n: 0, move: { k: 'm', to: 67 } }, 'stale');
});

test('undo: needs the other player to agree', () => {
  const r = room();
  refused(r, 0, { type: 'undo', n: 0 }, 'nothing-to-undo');
  step(r, 0, 67);
  act(r, 0, { type: 'undo', n: 1 });
  refused(r, 0, { type: 'undo-answer', n: 1, yes: true }, 'nothing-asked');
  act(r, 1, { type: 'undo-answer', n: 1, yes: false });
  assert.equal(r.hist.length, 2);
  step(r, 1, 13);
  act(r, 0, { type: 'undo', n: 2 }); // takes back Blue's reply too
  act(r, 1, { type: 'undo-answer', n: 2, yes: true });
  assert.deepEqual(r.hist.at(-1).p, [76, 4]);
  assert.equal(r.n, 3);
  step(r, 0, 67);
  act(r, 0, { type: 'undo', n: 4 });
  step(r, 1, 13); // moving on counts as a no
  assert.equal(r.undo, null);
  act(r, 0, { type: 'undo', n: 5 });
  act(r, 0, { type: 'undo-cancel', n: 5 });
  assert.equal(r.undo, null);
});

test('rematch: both must want it, and the other player starts', () => {
  const r = room();
  refused(r, 0, { type: 'rematch', n: 0 }, 'not-over');
  r.hist = [{ ...r.hist[0], p: [9, 40] }];
  step(r, 0, 0);
  refused(r, 1, { type: 'undo', n: 1 }, 'nothing-to-undo');
  act(r, 0, { type: 'rematch', n: 1 });
  act(r, 0, { type: 'rematch', n: 1 });
  assert.equal(r.hist.at(-1).win, 0);
  act(r, 1, { type: 'rematch', n: 1 });
  assert.equal(r.hist.at(-1).win, null);
  assert.equal(r.hist.at(-1).t, 1);
  assert.deepEqual(r.rematch, [false, false]);
});

test('views never contain the tokens, and long games stay small', () => {
  const r = room();
  for (let i = 0; i < 200; i++) step(r, i % 2, [i % 4 ? 76 : 67, (i - 1) % 4 ? 4 : 13][i % 2]);
  assert.ok(r.hist.length <= 60 && JSON.stringify(r).length < 100_000);
  for (const p of [0, 1]) assert.ok(!/a{32}|b{32}/.test(JSON.stringify(view(r, p, [true, true]))));
});
