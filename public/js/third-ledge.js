/* Third Ledge: board, touch controls and texts. The rules live in third-ledge-engine.js */
{
  const E = LedgeEngine, kits = Object.entries(E.KITS);
  const centre = x => [50 + (x % 5) * 100, 50 + Math.floor(x / 5) * 100];
  const R = [0, 46, 36, 26];

  /* one square's ledges, lowest first; `pop` animates the top one */
  function hill(x, v, pop) {
    const [cx, cy] = centre(x), n = E.lev(v); let s = '';
    for (let l = 1; l <= n; l++) {
      const d = Art.blob(cx, cy, R[l], R[l], x * 7 + l, 0.045);
      s += `<g class="${pop && l === n && !E.capped(v) ? 'pop' : ''}" style="transform-origin:${cx}px ${cy}px"><path class="cast" transform="translate(3 5)" d="${d}"/><path class="l${l}" d="${d}"/></g>`;
    }
    if (E.capped(v)) {
      const r = n ? R[n] - 7 : 34;
      s += `<g class="${pop ? 'pop' : ''}" style="transform-origin:${cx}px ${cy}px"><path class="cast" transform="translate(3 5)" d="${Art.blob(cx, cy, r, r, x + 90, 0.12, 0.1)}"/>
        <path class="snow" d="${Art.blob(cx, cy, r, r, x + 90, 0.12, 0.1)}"/><path class="snow-shade" d="M${cx - r * .1} ${cy - r * .55}l${r * .6} ${r * .7}l${-r * .45} ${r * .3}l${-r * .1} ${-r * .35}z"/></g>`;
    } else if (n) s += `<text x="${cx + 33}" y="${cy + 41}">${n}</text>`;
    return s;
  }
  const grass = (() => { const r = Art.rng(5); let d = ''; for (let i = 0; i < 90; i++) d += `M${(r() * 490 + 5).toFixed(0)} ${(r() * 490 + 5).toFixed(0)}l3 -7l3 7`; return `<path class="tuft" d="${d}"/>`; })();
  const grid = '<path class="grid" d="' + [1, 2, 3, 4].map(i => `M${i * 100} 0V500M0 ${i * 100}H500`).join('') + '"/>';

  function mount(box, ui) {
    box.innerHTML = `<svg class="board" viewBox="0 0 500 500" role="group" aria-label="Board, five by five">
      <rect class="l0" width="500" height="500"/>${grass}${grid}<g id="mark"></g><g id="hills"></g><g id="men"></g><g id="hits"></g></svg>`;
    const at = id => box.querySelector('#' + id);
    at('men').innerHTML = [0, 1].map(p => [0, 1].map(i => `<g class="man" id="man${p}${i}"><g class="turn${p}"><g class="body">${Art.walker(p)}</g></g></g>`).join('')).join('');
    let s, live, who = -1, done = [], kind = null, old = null;

    const legal = () => E.turns(s).filter(t => (who < 0 || t.i === who) && done.every((d, j) => t.steps[j]?.k === d.k && t.steps[j]?.at === d.at));

    /* the position with this turn's steps so far applied */
    function partial() {
      let { h, w } = s;
      for (const d of done) {
        if (d.k === 'm') w = E.moved(w, s.t, who, d.at, s.kit[s.t]);
        else { h = h.slice(); h[d.at] = d.k === 'c' ? h[d.at] | E.CAP : E.raise(h[d.at]); }
      }
      return { h, w };
    }
    function paint(h, w) {
      at('hills').innerHTML = h.map((v, x) => hill(x, v, old && old[x] !== v)).join('');
      old = h;
      for (const p of [0, 1]) for (const i of [0, 1]) {
        const el = at(`man${p}${i}`), x = w[p][i];
        el.classList.toggle('off', x === undefined);
        el.classList.toggle('pick', live && p === s.t && s.phase === 'play' && (who === i || (who < 0 && legalFor(i))));
        if (x !== undefined) { const [cx, cy] = centre(x); el.style.transform = `translate(${cx}px,${cy}px)`; }
      }
    }
    const legalFor = i => E.turns(s).some(t => t.i === i);
    function hits(list) {
      at('hits').innerHTML = list.map(({ x, k, label }) => {
        const [cx, cy] = centre(x);
        const mark = k === 'm' ? `<circle class="go" cx="${cx}" cy="${cy}" r="15"/>` : k === 'pick' ? '' : `<path class="add" d="M${cx - 15} ${cy}h30M${cx} ${cy - 15}v30"/>`;
        return `<g class="hit p${s.t} ${k}" data-x="${x}" data-k="${k}" role="button" tabindex="0" aria-label="${label}, row ${Math.floor(x / 5) + 1}, column ${x % 5 + 1}"><rect x="${cx - 50}" y="${cy - 50}" width="100" height="100"/>${mark}</g>`;
      }).join('');
    }
    function step() {
      const { h, w } = partial();
      if (!live) { paint(h, w); hits([]); return; }
      const list = legal();
      if (who >= 0 && done.length && list.length === 1 && list[0].steps.length === done.length) return finish();
      paint(h, w);
      const restart = { text: 'Start over', act: reset };
      if (who < 0) {
        const can = [0, 1].filter(legalFor);
        if (can.length === 1) { who = can[0]; return step(); }
        hits(can.map(i => ({ x: s.w[s.t][i], k: 'pick', label: 'Pick this climber' })));
        return ui.dock(s.low ? 'Pick a climber. Headwind: no climbing this turn.' : 'Pick a climber.');
      }
      const next = list.map(t => t.steps[done.length]).filter(Boolean), kinds = [...new Set(next.map(x => x.k))];
      const ended = list.some(t => t.steps.length === done.length);
      const base = ['m', 'b', 'c'].filter(k => kinds.includes(k));
      if (!base.includes(kind)) kind = done.length && base.includes('b') ? 'b' : base[0];
      const spots = [...new Set(next.filter(x => x.k === kind).map(x => x.at))];
      const other = done.length ? [] : [0, 1].filter(i => i !== who && legalFor(i)).map(i => ({ x: s.w[s.t][i], k: 'pick', label: 'Pick this climber instead' }));
      hits([...spots.map(x => ({ x, k: kind, label: { m: 'Move here', b: 'Build here', c: 'Drop a snowcap here' }[kind] })), ...other.filter(q => !spots.includes(q.x))]);
      const words = { m: done.some(d => d.k === 'm') ? 'Move again' : 'Move', b: done.length ? 'Build' : 'Build first', c: 'Snowcap' };
      const buttons = base.length > 1 ? base.map(k => ({ text: words[k], on: k === kind, act: () => { kind = k; step(); } })) : [];
      if (ended) buttons.push({ text: 'End turn', solid: true, act: finish });
      if (done.length) buttons.unshift(restart);
      const text = ended ? 'Build once more, or end your turn.' : kind === 'm' ? 'Move one square. Up one ledge at most.' : kind === 'c' ? 'Drop a snowcap next to your climber.' : 'Build next to your climber.';
      ui.dock(text, buttons);
    }
    function finish() { const m = { i: who, steps: done }; who = -1; done = []; kind = null; ui.play(m); }
    function reset() { who = -1; done = []; kind = null; step(); }

    function tap(e) {
      const el = e.target.closest?.('.hit'); if (!el || !live) return;
      const x = +el.dataset.x, k = el.dataset.k;
      if (k === 'place') return ui.play({ at: x });
      if (k === 'pick') { who = s.w[s.t].indexOf(x); kind = null; return step(); }
      done = [...done, { k, at: x }]; kind = null; step();
    }
    at('hits').addEventListener('click', tap);
    at('hits').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tap(e); } });

    return {
      draw(state, isLive) {
        s = state; live = isLive; who = -1; done = []; kind = null;
        const l = s.last;
        at('mark').innerHTML = l && s.phase === 'play' ? [...new Set([l.from, ...l.steps.map(x => x.at)])].filter(x => x !== undefined).map(x => { const [cx, cy] = centre(x); return `<rect class="was p${l.me}" x="${cx - 47}" y="${cy - 47}" width="94" height="94" rx="10"/>`; }).join('') : '';
        if (s.phase === 'place') {
          paint(s.h, s.w);
          hits(live ? [...Array(25).keys()].filter(x => !E.occupied(s.w, x)).map(x => ({ x, k: 'place', label: 'Place a climber' })) : []);
          if (live) ui.dock(s.w[s.t].length ? 'Place your second climber.' : 'Place your first climber on any square.');
        } else step();
      },
      cancel() { if (!live || (who < 0 && !done.length) || s.phase === 'place') return false; const had = done.length; reset(); return had > 0; },
      reset() { old = null; },
    };
  }

  /* home page picture: a hill in contour lines, cropped */
  function art() {
    const fills = ['l1', 'l1', 'l2', 'l2', 'l3', 'l3'], man = (p, x, y, k) => `<g transform="translate(${x} ${y}) scale(${k})">${Art.walker(p)}</g>`;
    return `<svg class="art" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect class="l0" width="400" height="300"/>
      <path class="line" d="${Art.blob(265, 130, 270, 215, 3, .1, .1, 14)}"/>
      ${fills.map((c, i) => { const d = Art.blob(268 + i * 3, 128 - i * 3, 222 - i * 33, 172 - i * 26, 40 + i, .09, .1, 14); return `<path class="cast" transform="translate(4 7)" d="${d}"/><path class="${c}" d="${d}"/>`; }).join('')}
      <path class="cast" transform="translate(3 5)" d="${Art.blob(287, 108, 32, 25, 77, .14, .1)}"/><path class="snow" d="${Art.blob(287, 108, 32, 25, 77, .14, .1)}"/>
      ${man(0, 178, 118, .95)}${man(1, 318, 196, .95)}</svg>`;
  }

  const kitField = (id, label) => ({
    id, label, pick: true, when: o => o.gear === 'on',
    values: [['random', 'Surprise me'], ...kits.map(([k, v]) => [k, v.name])], note: o => E.KITS[o[id]]?.text,
  });
  Shell.register({
    id: 'third-ledge', name: 'Third Ledge',
    line: 'Build the mountain as you climb it. First on the third ledge wins.',
    goal: 'Each turn, move one climber and build one ledge. The first climber to step up onto a third ledge wins.',
    art,
    options: [
      { id: 'gear', label: 'Equipment', values: [['off', 'None'], ['on', 'One each']] },
      kitField('kit0', 'Red’s item'), kitField('kit1', 'Blue’s item'),
    ],
    rules: `<p><strong>Goal.</strong> Step up from a second ledge onto a third. You win on the spot.</p>
      <p><strong>Set up.</strong> The first player places both climbers, then the other player does.</p>
      <p><strong>Your turn.</strong> Move one climber, then build with that same climber.</p>
      <ul><li>Move one square in any direction, diagonals too. You can climb one ledge at a time and drop any distance.</li>
      <li>Build one ledge on a free square next to where you stopped. The number shows how high it is.</li>
      <li>The fourth piece is a snowcap. Nobody can stand on it or build on it again, so use it to close a rival’s route.</li></ul>
      <p><strong>No way out.</strong> If you can’t move and build on your turn, you lose.</p>
      <p><strong>Equipment (optional).</strong> Each player carries one item that bends a rule:</p>
      <dl>${kits.map(([, k]) => `<dt>${k.name}</dt><dd>${k.text}</dd>`).join('')}</dl>`,
    init(o) {
      let kit = [null, null];
      if (o.gear === 'on') {
        const pick = not => { const l = kits.map(k => k[0]).filter(k => !not.includes(k)); return l[Math.floor(Math.random() * l.length)]; };
        kit = [o.kit0, o.kit1].map(k => (E.KITS[k] ? k : null));
        for (const p of [0, 1]) kit[p] ??= pick(kit);
      }
      return E.init({ first: o.first, kit });
    },
    apply: E.apply, bot: E.bot,
    seat: (s, p) => (s.kit[p] ? `<button class="chip" id="kit${p}" onclick="Shell.sheet('${E.KITS[s.kit[p]].name}','<p>${E.KITS[s.kit[p]].text}</p>')">${E.KITS[s.kit[p]].name}</button>` : ''),
    result: (s, name) => (s.why === 'stuck' ? `${name(1 - s.win).replace('Bot', 'The bot')} had no legal turn.` : s.why === 'glide' ? 'A two-level glide.' : 'Up on the third ledge.'),
    mount,
  });
}
