/* Long Way Round: rules and bot. No DOM here, so it also runs in Node for the tests.
   Squares 0..80 (row * 9 + col). Hedge slots 0..63 (row * 8 + col), each two squares long.
   f[slot]: 0 empty, 1 lying across (blocks up/down), 2 standing (blocks left/right).
   Player 0 starts at the bottom and heads for row 0. Player 1 does the opposite. */
const HedgeEngine = (() => {
  const S = 9, GOAL = [0, 8];

  /* wall[square * 4 + dir] with dir 0 up, 1 right, 2 down, 3 left; board edges count as walls */
  const STEP = [-S, 1, S, -1];
  function walls(f) {
    const b = new Uint8Array(324);
    for (let i = 0; i < S; i++) { b[i * 4] = 1; b[(72 + i) * 4 + 2] = 1; b[(i * S + 8) * 4 + 1] = 1; b[i * S * 4 + 3] = 1; }
    for (let x = 0; x < 64; x++) if (f[x]) mark(b, x, f[x], 1);
    return b;
  }
  function mark(b, x, o, v) {
    const a = Math.floor(x / 8) * S + x % 8;
    if (o === 1) { b[a * 4 + 2] = b[(a + 1) * 4 + 2] = b[(a + S) * 4] = b[(a + S + 1) * 4] = v; }
    else { b[a * 4 + 1] = b[(a + S) * 4 + 1] = b[(a + 1) * 4 + 3] = b[(a + S + 1) * 4 + 3] = v; }
  }
  const Q = new Int16Array(81), D = new Int16Array(81), FROM = new Int16Array(81);
  /* fewest steps to the goal row, ignoring the other player; -1 when sealed off */
  function dist(b, start, goal) {
    D.fill(-1); D[start] = 0; Q[0] = start; FROM[start] = -1;
    let i = 0, n = 1;
    while (i < n) {
      const x = Q[i++];
      if (Math.floor(x / S) === goal) { dist.end = x; return D[x]; }
      for (let d = 0; d < 4; d++) if (!b[x * 4 + d]) {
        const y = x + STEP[d];
        if (D[y] < 0) { D[y] = D[x] + 1; FROM[y] = x; Q[n++] = y; }
      }
    }
    return -1;
  }
  function route(b, start, goal) {
    if (dist(b, start, goal) < 0) return [];
    const out = []; let x = dist.end;
    while (x >= 0) { out.push(x); x = FROM[x]; }
    return out.reverse();
  }

  function init(o = {}) {
    const first = o.first || 0;
    return { p: [76, 4], left: [10, 10], f: Array(64).fill(0), t: first, first, win: null, last: null };
  }
  function steps(b, me, foe) {
    const out = [];
    for (let d = 0; d < 4; d++) {
      if (b[me * 4 + d]) continue;
      const y = me + STEP[d];
      if (y !== foe) { out.push(y); continue; }
      if (!b[y * 4 + d]) { out.push(y + STEP[d]); continue; }
      for (const e of [(d + 1) % 4, (d + 3) % 4]) if (!b[y * 4 + e]) out.push(y + STEP[e]);
    }
    return out;
  }
  const moves = s => steps(walls(s.f), s.p[s.t], s.p[1 - s.t]);

  function fits(f, x, o) {
    if (f[x]) return false;
    const r = Math.floor(x / 8), c = x % 8;
    return o === 1 ? !(c > 0 && f[x - 1] === 1) && !(c < 7 && f[x + 1] === 1)
      : !(r > 0 && f[x - 8] === 2) && !(r < 7 && f[x + 8] === 2);
  }
  /* What planting here would do: { ok, why, cost:[steps added for 0, for 1] } */
  function check(s, x, o) {
    if (!s.left[s.t]) return { ok: false, why: 'none' };
    if (!fits(s.f, x, o)) return { ok: false, why: 'overlap' };
    const b = walls(s.f), before = [0, 1].map(p => dist(b, s.p[p], GOAL[p]));
    mark(b, x, o, 1);
    const now = [0, 1].map(p => dist(b, s.p[p], GOAL[p]));
    if (now[0] < 0 || now[1] < 0) return { ok: false, why: 'sealed' };
    return { ok: true, cost: [now[0] - before[0], now[1] - before[1]] };
  }
  const distances = s => { const b = walls(s.f); return [0, 1].map(p => dist(b, s.p[p], GOAL[p])); };

  /* Throws on anything that is not a legal move, however malformed: online moves come from the network. */
  function apply(s, m) {
    if (s.win !== null) throw Error('game over');
    if (m?.k === 'm') m = { k: 'm', to: m.to };
    else if (m?.k === 'h' && Number.isInteger(m.x) && m.x >= 0 && m.x < 64 && (m.o === 1 || m.o === 2)) m = { k: 'h', x: m.x, o: m.o };
    else throw Error('malformed move');
    const me = s.t, n = { ...s, p: s.p.slice(), left: s.left.slice(), f: s.f.slice(), t: 1 - me, last: { me, ...m, from: s.p[me] } };
    if (m.k === 'm') {
      if (!moves(s).includes(m.to)) throw Error('illegal step');
      n.p[me] = m.to;
      if (Math.floor(m.to / S) === GOAL[me]) n.win = me;
    } else {
      if (!check(s, m.x, m.o).ok) throw Error('illegal hedge');
      n.f[m.x] = m.o; n.left[me]--;
    }
    return n;
  }

  /* ---- bot ---- */
  /* hedge slots that cut one of the squares-to-squares steps on a route */
  function cuts(path, set) {
    for (let i = 1; i < path.length; i++) {
      const a = Math.min(path[i], path[i - 1]), r = Math.floor(a / S), c = a % S;
      if (Math.abs(path[i] - path[i - 1]) === S) { if (c < 8) set.add((r * 8 + c) * 2); if (c > 0) set.add((r * 8 + c - 1) * 2); }
      else { if (r < 8) set.add((r * 8 + c) * 2 + 1); if (r > 0) set.add(((r - 1) * 8 + c) * 2 + 1); }
    }
    return set;
  }
  const WIN = 1e4;
  function bot(s, level = 1, ms = 900, seen = []) {
    const p = s.p.slice(), left = s.left.slice(), f = s.f.slice(), b = walls(f), me = s.t;
    const end = Date.now() + ms; let out = false;
    const value = t => {
      const a = dist(b, p[t], GOAL[t]), c = dist(b, p[1 - t], GOAL[1 - t]);
      return 10 * (c - a) + 5 + 10 * (left[t] - left[1 - t]) * (1 + 0.02 * a);
    };
    const options = (t, wide) => {
      const list = steps(b, p[t], p[1 - t]).map(to => ({ k: 'm', to }));
      if (left[t]) {
        const set = cuts(route(b, p[1 - t], GOAL[1 - t]), new Set());
        if (wide) for (let x = 0; x < 128; x++) set.add(x);
        const base = dist(b, p[1 - t], GOAL[1 - t]);
        for (const c of set) {
          const x = c >> 1, o = (c & 1) + 1;
          if (!fits(f, x, o)) continue;
          mark(b, x, o, 1);
          const foe = dist(b, p[1 - t], GOAL[1 - t]), own = foe < 0 ? -1 : dist(b, p[t], GOAL[t]);
          mark(b, x, o, 0);
          if (own >= 0 && foe > base) list.push({ k: 'h', x, o });
        }
      }
      return list;
    };
    const play = (t, m, fn) => {
      if (m.k === 'm') { const old = p[t]; p[t] = m.to; const v = fn(); p[t] = old; return v; }
      f[m.x] = m.o; mark(b, m.x, m.o, 1); left[t]--;
      const v = fn();
      f[m.x] = 0; mark(b, m.x, m.o, 0); left[t]++;
      return v;
    };
    const search = (t, depth, a, z) => {
      if (Math.floor(p[1 - t] / S) === GOAL[1 - t]) return -WIN - depth;
      if (depth === 0) return value(t);
      if (Date.now() > end) { out = true; return 0; }
      const list = options(t, false);
      for (const m of list) m.v = play(t, m, () => (m.k === 'm' && Math.floor(m.to / S) === GOAL[t] ? WIN : -value(1 - t)));
      list.sort((x, y) => y.v - x.v);
      let best = -Infinity;
      for (const m of list) {
        const v = play(t, m, () => -search(1 - t, depth - 1, -z, -a));
        if (out) return 0;
        if (v > best) best = v;
        if (v > a) a = v;
        if (a >= z) break;
      }
      return best === -Infinity ? value(t) : best;
    };
    let list = options(me, true);
    /* A square already visited in the last few turns is worth a little less, so the bot never paces up and down. */
    const stale = m => (m.k === 'm' ? 6 * seen.filter(x => x === m.to).length : 0);
    for (const m of list) m.n = Math.random() * (level ? 2 : 26) - stale(m);
    for (const m of list) m.s = m.n + play(me, m, () => (m.k === 'm' && Math.floor(m.to / S) === GOAL[me] ? WIN : -value(1 - me)));
    list.sort((x, y) => y.s - x.s);
    const strip = m => (m.k === 'm' ? { k: 'm', to: m.to } : { k: 'h', x: m.x, o: m.o });
    if (!list.length) return null;
    if (level === 0 || list[0].s >= WIN / 2) return strip(list[0]);
    let best = list[0];
    for (let d = 1; d <= (level === 1 ? 1 : 12); d++) {
      let a = -Infinity, top = null;
      for (const m of list) {
        const v = m.n + play(me, m, () => -search(1 - me, d, -Infinity, -a + 30));
        if (out) break;
        m.s = v;
        if (v > a) { a = v; top = m; }
      }
      if (top && (!out || top !== list[0])) best = top;
      if (out || Math.abs(a) >= WIN / 2) break;
      list.sort((x, y) => (y === top) - (x === top) || y.s - x.s);
    }
    return strip(best);
  }

  return { init, apply, moves, check, distances, bot, fits, walls, dist, GOAL };
})();
if (typeof module !== 'undefined') module.exports = HedgeEngine;
