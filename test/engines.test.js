const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../public/js/third-ledge-engine.js');
const H = require('../public/js/long-way-round-engine.js');

const JUNK = [null, undefined, 7, 'x', [], {}];
const rejects = (E, s, m) => {
  const before = JSON.stringify(s);
  assert.throws(() => E.apply(s, m), Error, JSON.stringify(m));
  assert.equal(JSON.stringify(s), before);
};
const rng = seed => () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const pick = (r, l) => l[Math.floor(r() * l.length)];

const ledge = (o = {}) => ({ ...L.init(), w: [[0, 24], [4, 20]], phase: 'play', ...o });
const heights = o => Object.assign(Array(25).fill(0), o);

test('Third Ledge: placement order and validation', () => {
  let s = L.init({ first: 1 });
  for (const m of [...JUNK, { at: -1 }, { at: 25 }, { at: 1.5 }, { at: '3' }]) rejects(L, s, m);
  const order = [];
  for (const at of [0, 1, 2, 3]) { order.push(s.t); s = L.apply(s, { at }); }
  assert.deepEqual(order, [1, 1, 0, 0]);
  assert.equal(s.phase, 'play');
  assert.equal(s.t, 1);
  rejects(L, L.apply(L.init(), { at: 0 }), { at: 0 });
});

test('Third Ledge: malformed and illegal turns are rejected', () => {
  const s = ledge();
  const bad = [...JUNK, { i: 0 }, { i: 0, steps: null }, { i: 0, steps: [null, null] }, { i: 2, steps: [] },
    { i: 0, steps: [{ k: 'm', at: 1 }] }, { i: 0, steps: [{ k: 'm', at: 2 }, { k: 'b', at: 3 }] }];
  for (const m of bad) rejects(L, s, m);
  rejects(L, ledge({ h: heights({ 1: 2 }) }), { i: 0, steps: [{ k: 'm', at: 1 }, { k: 'b', at: 2 }] });
});

test('Third Ledge: stepping 2 to 3 wins and ends the game', () => {
  const s = L.apply(ledge({ h: heights({ 0: 2, 1: 3 }) }), { i: 0, steps: [{ k: 'm', at: 1 }] });
  assert.equal(s.win, 0);
  assert.equal(s.why, 'top');
  rejects(L, s, { i: 0, steps: [{ k: 'm', at: 5 }, { k: 'b', at: 6 }] });
});

test('Third Ledge: a player with no legal turn loses', () => {
  const s = L.apply(ledge({ h: heights({ 3: 7, 8: 7, 9: 7, 15: 7, 16: 7, 21: 7 }) }), { i: 0, steps: [{ k: 'm', at: 1 }, { k: 'b', at: 0 }] });
  assert.equal(s.win, 0);
  assert.equal(s.why, 'stuck');
});

test('Third Ledge: headwind stops the rival climbing for one turn', () => {
  const s = L.apply(ledge({ h: heights({ 1: 1, 3: 1 }), kit: ['wind', null] }), { i: 0, steps: [{ k: 'm', at: 1 }, { k: 'b', at: 0 }] });
  assert.equal(s.low, true);
  assert.ok(!L.turns(s).some(t => t.up));
});

test('Long Way Round: malformed and illegal moves are rejected', () => {
  const s = H.init();
  const bad = [...JUNK, { k: 'z', x: 0, o: 1 }, { k: 'm', to: 0 }, { k: 'm', to: '67' }, { k: 'm' },
    { k: 'h', x: -1, o: 1 }, { k: 'h', x: 64, o: 1 }, { k: 'h', x: 1.5, o: 1 }, { k: 'h', x: '3', o: 1 },
    { k: 'h', x: 0, o: 0 }, { k: 'h', x: 0, o: 3 }, { k: 'h', x: 0 }];
  for (const m of bad) rejects(H, s, m);
  assert.deepEqual(H.apply(s, { k: 'm', to: 67, junk: 'x'.repeat(9) }).last, { me: 0, from: 76, k: 'm', to: 67 });
});

test('Long Way Round: hedges cannot overlap, cross, exceed ten or seal a route', () => {
  const s = H.apply(H.init(), { k: 'h', x: 10, o: 1 });
  for (const [x, o] of [[10, 1], [10, 2], [9, 1], [11, 1]]) rejects(H, s, { k: 'h', x, o });
  assert.equal(H.check(s, 18, 2).ok, true);
  rejects(H, { ...H.init(), left: [0, 10] }, { k: 'h', x: 0, o: 1 });
  const open = { ...H.init(), f: Object.assign(Array(64).fill(0), { 3: 2 }) };
  assert.equal(H.check(open, 12, 1).ok, true);
  const shut = { ...H.init(), f: Object.assign(Array(64).fill(0), { 3: 2, 4: 2 }) };
  assert.equal(H.check(shut, 12, 1).why, 'sealed');
});

test('Long Way Round: jumps go straight, or sideways when blocked', () => {
  const s = { ...H.init(), p: [40, 31] };
  assert.ok(H.moves(s).includes(22) && !H.moves(s).includes(31));
  const f = Array(64).fill(0); f[2 * 8 + 4] = 1;
  const m = H.moves({ ...s, f });
  assert.ok(!m.includes(22) && m.includes(30) && m.includes(32));
});

test('Long Way Round: reaching the far row wins', () => {
  const s = H.apply({ ...H.init(), p: [9, 40] }, { k: 'm', to: 0 });
  assert.equal(s.win, 0);
  rejects(H, s, { k: 'm', to: 41 });
});

test('random games stay legal, survive JSON, and always offer a move', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const r = rng(seed), kits = Object.keys(L.KITS);
    let s = L.init({ first: seed % 2, kit: seed % 3 ? [pick(r, kits), pick(r, kits)] : [null, null] });
    for (let n = 0; s.win === null; n++) {
      assert.ok(n < 400);
      const m = s.phase === 'place' ? { at: pick(r, [...Array(25).keys()].filter(x => !L.occupied(s.w, x))) } : pick(r, L.turns(s));
      s = JSON.parse(JSON.stringify(L.apply(s, m)));
      assert.equal(new Set(s.w.flat()).size, s.w.flat().length);
    }
    let g = H.init({ first: seed % 2 });
    for (let n = 0; g.win === null && n < 400; n++) {
      const steps = H.moves(g); assert.ok(steps.length);
      const h = { k: 'h', x: Math.floor(r() * 64), o: 1 + Math.floor(r() * 2) };
      g = JSON.parse(JSON.stringify(H.apply(g, r() < 0.4 && H.check(g, h.x, h.o).ok ? h : { k: 'm', to: pick(r, steps) })));
      assert.ok(H.distances(g).every(d => d >= 0));
    }
  }
});

test('bots always answer with a legal move', () => {
  for (const level of [0, 1, 2]) {
    let s = L.init({ kit: ['mule', 'early'] }), g = H.init();
    for (let n = 0; n < 16 && s.win === null; n++) s = L.apply(s, L.bot(s, level, 30));
    for (let n = 0; n < 16 && g.win === null; n++) g = H.apply(g, H.bot(g, level, 30));
  }
});
