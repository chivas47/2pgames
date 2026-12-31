/* Third Ledge: rules and bot. No DOM here, so it also runs in Node for the tests.
   Cell value: bits 0-1 = ledges (0..3), bit 2 = snowcapped (nobody may enter or build). */
const LedgeEngine = (() => {
  const CAP = 4, N = 5;
  const ADJ = Array.from({ length: 25 }, (_, i) => {
    const out = [], r = Math.floor(i / N), c = i % N;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const a = r + dr, b = c + dc;
      if ((dr || dc) && a >= 0 && a < N && b >= 0 && b < N) out.push(a * N + b);
    }
    return out;
  });
  const lev = v => v & 3, capped = v => v >= CAP;
  const raise = v => (v === 3 ? 3 | CAP : v + 1);

  const KITS = {
    shoes: { name: 'Trail shoes', text: 'You may move a second time, but not back to the square you started on.' },
    rope: { name: 'Swap rope', text: 'You may move onto a rival’s square. They land on the square you left.' },
    plough: { name: 'Snow plough', text: 'You may move onto a rival’s square and push them one square straight back, at any height, if that square is free.' },
    mule: { name: 'Pack mule', text: 'You may build a second time, on a different square.' },
    crate: { name: 'Double load', text: 'You may add a second ledge to the square you just built on. The second piece can’t be a snowcap.' },
    cannon: { name: 'Snow cannon', text: 'You may drop a snowcap on a square of any height.' },
    glider: { name: 'Paraglider', text: 'You also win by moving down two or more levels in one move.' },
    wind: { name: 'Headwind', text: 'If you climb on your turn, your rival can’t climb on their next turn.' },
    early: { name: 'Early start', text: 'You may build before you move as well as after. If you do, you can’t climb this turn.' },
  };

  function init(o = {}) {
    const first = o.first || 0;
    return { h: Array(25).fill(0), w: [[], []], t: first, first, kit: o.kit || [null, null], low: false, phase: 'place', win: null, last: null };
  }
  /* A new game from the setup screen's choices. Unknown values count as "random", since online choices come from the network. */
  function start(o = {}) {
    let kit = [null, null];
    if (o.gear === 'on') {
      const pick = not => { const l = Object.keys(KITS).filter(k => !not.includes(k)); return l[Math.floor(Math.random() * l.length)]; };
      kit = [o.kit0, o.kit1].map(k => (Object.hasOwn(KITS, k) ? k : null));
      for (const p of [0, 1]) kit[p] ??= pick(kit);
    }
    return init({ first: o.first, kit });
  }
  const occupied = (w, x) => w[0].includes(x) || w[1].includes(x);

  /* Where the square straight behind `to` is, seen from `from`. -1 when off the board. */
  function behind(from, to) {
    const r = 2 * Math.floor(to / N) - Math.floor(from / N), c = 2 * (to % N) - (from % N);
    return r >= 0 && r < N && c >= 0 && c < N ? r * N + c : -1;
  }
  function moveOptions(h, w, me, i, low, kit) {
    const from = w[me][i], out = [], foe = w[1 - me];
    for (const to of ADJ[from]) {
      if (capped(h[to]) || h[to] - h[from] > 1 || (low && h[to] > h[from])) continue;
      if (w[me].includes(to)) continue;
      if (foe.includes(to)) {
        if (kit === 'plough') { const b = behind(from, to); if (b < 0 || capped(h[b]) || occupied(w, b)) continue; }
        else if (kit !== 'rope') continue;
      }
      out.push(to);
    }
    return out;
  }
  function moved(w, me, i, to, kit) {
    const from = w[me][i], n = [w[0].slice(), w[1].slice()], j = n[1 - me].indexOf(to);
    if (j >= 0) n[1 - me][j] = kit === 'rope' ? from : behind(from, to);
    n[me][i] = to;
    return n;
  }
  const buildOptions = (h, w, pos) => ADJ[pos].filter(x => !capped(h[x]) && !occupied(w, x));
  const put = (h, x, v) => { const n = h.slice(); n[x] = v; return n; };

  /* Every complete turn: { i, steps:[{k:'m'|'b'|'c', at}], h, w, win, up } */
  function turns(s) {
    const me = s.t, kit = s.kit[me], out = [];
    for (let i = 0; i < 2; i++) {
      const build = (h, w, steps, up) => {
        const pos = w[me][i];
        for (const x of buildOptions(h, w, pos)) {
          const v = raise(h[x]), h1 = put(h, x, v), st = [...steps, { k: 'b', at: x }];
          out.push({ i, steps: st, h: h1, w, up });
          if (kit === 'cannon' && h[x] < 3) out.push({ i, steps: [...steps, { k: 'c', at: x }], h: put(h, x, h[x] | CAP), w, up });
          if (kit === 'crate' && v < 3) out.push({ i, steps: [...st, { k: 'b', at: x }], h: put(h1, x, v + 1), w, up });
          if (kit === 'mule') for (const y of buildOptions(h1, w, pos)) if (y !== x)
            out.push({ i, steps: [...st, { k: 'b', at: y }], h: put(h1, y, raise(h1[y])), w, up });
        }
      };
      const go = (h, w, steps, low, again, home, up) => {
        const from = w[me][i];
        for (const to of moveOptions(h, w, me, i, low, kit)) {
          if (to === home) continue;
          const w1 = moved(w, me, i, to, kit), st = [...steps, { k: 'm', at: to }], rise = up || h[to] > h[from];
          if ((h[to] === 3 && h[from] < 3) || (kit === 'glider' && h[from] - h[to] >= 2)) { out.push({ i, steps: st, h, w: w1, up: rise, win: true }); continue; }
          build(h, w1, st, rise);
          if (again) go(h, w1, st, low, false, from, rise);
        }
      };
      go(s.h, s.w, [], s.low, kit === 'shoes', -1, false);
      if (kit === 'early') for (const x of buildOptions(s.h, s.w, s.w[me][i]))
        go(put(s.h, x, raise(s.h[x])), s.w, [{ k: 'b', at: x }], true, false, -1, false);
    }
    return out;
  }
  function after(s, t) {
    return { h: t.h, w: t.w, t: 1 - s.t, first: s.first, kit: s.kit, low: s.kit[s.t] === 'wind' && t.up, phase: 'play', win: t.win ? s.t : null };
  }
  const same = (a, b) => a.length === b.length && a.every((x, i) => x.k === b[i]?.k && x.at === b[i].at);

  /* Throws on anything that is not a legal move, however malformed: online moves come from the network. */
  function apply(s, m) {
    if (s.win !== null) throw Error('game over');
    if (!m || typeof m !== 'object') throw Error('malformed move');
    if (s.phase === 'place') {
      if (!Number.isInteger(m.at) || m.at < 0 || m.at > 24) throw Error('off the board');
      if (occupied(s.w, m.at)) throw Error('taken');
      const w = [s.w[0].slice(), s.w[1].slice()];
      w[s.t].push(m.at);
      const n = w[0].length + w[1].length;
      return { ...s, w, t: n < 2 ? s.first : n < 4 ? 1 - s.first : s.first, phase: n === 4 ? 'play' : 'place', last: { me: s.t, steps: [{ k: 'm', at: m.at }] } };
    }
    if (!Array.isArray(m.steps)) throw Error('malformed move');
    const t = turns(s).find(x => x.i === m.i && same(x.steps, m.steps));
    if (!t) throw Error('illegal turn');
    const n = after(s, t);
    n.last = { me: s.t, from: s.w[s.t][m.i], steps: t.steps };
    n.why = t.win ? (t.h[t.steps[t.steps.length - 1].at] === 3 ? 'top' : 'glide') : '';
    if (n.win === null && !turns(n).length) { n.win = s.t; n.why = 'stuck'; }
    return n;
  }

  /* ---- bot ---- */
  const HILL = [0, 14, 40, 60];
  function side(s, p) {
    let v = 0;
    for (const x of s.w[p]) {
      const a = lev(s.h[x]);
      v += HILL[a] + 4 - Math.abs(2 - x % N) - Math.abs(2 - Math.floor(x / N));
      let threats = 0;
      for (const y of ADJ[x]) {
        const b = s.h[y];
        if (capped(b) || b - a > 1 || occupied(s.w, y)) continue;
        v += 1 + b * 3;
        if (b === 3) threats++;
      }
      if (threats) v += 40 + 90 * (threats > 1);
    }
    return v;
  }
  const evaluate = s => side(s, s.t) - side(s, 1 - s.t);
  const WIN = 1e5;

  function search(s, depth, a, b, end) {
    if (Date.now() > end.t) { end.out = true; return 0; }
    const list = turns(s);
    if (!list.length) return -WIN - depth;
    for (const t of list) if (t.win) return WIN + depth;
    const kids = list.map(t => { const c = after(s, t); return { c, v: -evaluate(c) }; });
    if (depth <= 1) return Math.max(...kids.map(k => k.v));
    kids.sort((x, y) => y.v - x.v);
    let best = -Infinity;
    for (const k of kids) {
      const v = -search(k.c, depth - 1, -b, -a, end);
      if (end.out) return 0;
      if (v > best) best = v;
      if (v > a) a = v;
      if (a >= b) break;
    }
    return best;
  }

  /* level 0 easy, 1 medium, 2 hard; `ms` caps the hard bot's thinking time */
  function bot(s, level = 1, ms = 900) {
    if (s.phase === 'place') {
      const mid = [6, 7, 8, 11, 12, 13, 16, 17, 18].filter(x => !occupied(s.w, x));
      return { at: mid[Math.floor(Math.random() * mid.length)] };
    }
    const strip = t => ({ i: t.i, steps: t.steps });
    const list = turns(s), win = list.find(t => t.win);
    if (win) return strip(win);
    let kids = list.map(t => { const c = after(s, t); return { t, c, v: -evaluate(c) + Math.random() * (level ? 3 : 60) }; }).sort((a, b) => b.v - a.v);
    if (level === 0) return strip(kids[0].t);
    let best = kids[0];
    const end = { t: Date.now() + ms, out: false };
    for (let d = 1; d <= (level === 1 ? 1 : 12); d++) {
      let a = -Infinity, top = null;
      for (const k of kids) {
        const v = -search(k.c, d, -Infinity, -a, end);
        if (end.out) break;
        k.s = v;
        if (v > a) { a = v; top = k; }
      }
      if (top && (!end.out || top !== kids[0])) best = top;
      if (end.out || Math.abs(a) >= WIN) break;
      kids.sort((x, y) => (y === top) - (x === top) || y.s - x.s);
    }
    return strip(best.t);
  }

  return { init, start, apply, turns, bot, KITS, ADJ, lev, capped, occupied, raise, moved, CAP };
})();
if (typeof module !== 'undefined') module.exports = LedgeEngine;
