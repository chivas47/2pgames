/* Long Way Round: board, touch controls and texts. The rules live in long-way-round-engine.js */
{
  const E = HedgeEngine, A = 44, G = 12, P = A + G, O = 4; // square, gap, pitch, margin
  const centre = x => [O + A / 2 + (x % 9) * P, O + A / 2 + Math.floor(x / 9) * P];
  const slot = x => [O + A + G / 2 + (x % 8) * P, O + A + G / 2 + Math.floor(x / 8) * P];

  /* a clipped hedge: long bumpy strip with a lit top and leaves */
  function hedge(cx, cy, o, seed, cls = '') {
    const r = Art.rng(seed + 11), L = 49, W = 8.5; let top = '', bot = '', leaf = '';
    const n = 9, w = (2 * L) / n;
    for (let i = 0; i < n; i++) { top += `q${w / 2} ${-(3 + r() * 2.5).toFixed(1)} ${w} 0`; bot += `q${-w / 2} ${(3 + r() * 2.5).toFixed(1)} ${-w} 0`; }
    for (let i = 0; i < 16; i++) leaf += `M${(r() * 2 * L - L).toFixed(1)} ${(r() * 12 - 7).toFixed(1)}l3 -2.500`;
    const d = `M${-L} ${-W + 2}${top}v${2 * W - 4}${bot}z`;
    return `<g class="hedge ${cls}" transform="translate(${cx} ${cy})${o === 2 ? ' rotate(90)' : ''}"><g class="grow"><path class="cast" transform="translate(${o === 2 ? '4 -2' : '2 4'})" d="${d}"/><path class="leafy" d="${d}"/><path class="leaf" d="${leaf}"/></g></g>`;
  }

  function mount(box, ui) {
    box.innerHTML = `<svg class="board" viewBox="0 0 500 500" role="group" tabindex="0" aria-label="Board, nine by nine"><g id="world"${ui.flip ? ' transform="rotate(180 250 250)"' : ''}><rect class="lawn" width="500" height="500"/>
      ${[...Array(81).keys()].map(x => { const [cx, cy] = centre(x), r = Math.floor(x / 9); return `<rect class="flag${r === 0 ? ' p0' : r === 8 ? ' p1' : ''}" x="${cx - A / 2}" y="${cy - A / 2}" width="${A}" height="${A}" rx="6"/>`; }).join('')}
      <g id="hedges"></g><g id="hits"></g>
      ${[1, 0].map(p => `<g class="man" id="man${p}"><g class="turn${p}"><g transform="scale(.7)" class="body">${Art.walker(p)}</g></g></g>`).join('')}<g id="ghost"></g></g></svg>`;
    const svg = box.firstElementChild, at = id => box.querySelector('#' + id);
    let s, live, planting = false, g = null, seen = 0, drag = false;

    function ghost() {
      if (!planting) { at('ghost').innerHTML = ''; return ui.dock('Tap a square to step, or plant a hedge.', [{ text: s.left[s.t] ? 'Plant a hedge' : 'No hedges left', off: !s.left[s.t], act: () => { planting = true; g = null; draw(); } }]); }
      const cancel = { text: 'Cancel', act: () => { planting = false; draw(); } };
      if (!g) { at('ghost').innerHTML = ''; return ui.dock('Tap or drag on the board to place it.', [cancel]); }
      const c = E.check(s, g.x, g.o), [cx, cy] = slot(g.x);
      at('ghost').innerHTML = hedge(cx, cy, g.o, g.x, `ghost p${s.t}${c.ok ? '' : ' bad'}`);
      const steps = n => `${n} step${n === 1 ? '' : 's'}`, foe = c.cost?.[1 - s.t], own = c.cost?.[s.t];
      const text = c.why === 'overlap' ? 'Another hedge is in the way.' : c.why === 'sealed' ? 'Not allowed: it would close someone’s last route.'
        : `Costs ${ui.name(1 - s.t).replace('Bot', 'the bot')} ${foe ? steps(foe) : 'nothing'}` + (own ? `, and you ${steps(own)}.` : '.');
      ui.dock(text, [cancel, { text: 'Turn', act: turn }, { text: 'Plant', solid: true, off: !c.ok, act: plant }]);
    }
    const turn = () => { g.o = 3 - g.o; ghost(); };
    const plant = () => { if (g && E.check(s, g.x, g.o).ok) { planting = false; ui.play({ k: 'h', x: g.x, o: g.o }); } };

    function draw() {
      const n = s.f.filter(Boolean).length;
      at('hedges').innerHTML = s.f.map((o, x) => (o ? hedge(...slot(x), o, x, s.last?.k === 'h' && s.last.x === x ? (n > seen ? 'new last' : 'last') : '') : '')).join('');
      seen = n;
      for (const p of [0, 1]) { const [cx, cy] = centre(s.p[p]); at('man' + p).style.transform = `translate(${cx}px,${cy}px)`; at('man' + p).classList.toggle('pick', live && p === s.t && !planting); }
      let html = '';
      if (s.last?.k === 'm') { const [cx, cy] = centre(s.last.from); html += `<circle class="was p${s.last.me}" cx="${cx}" cy="${cy}" r="8"/>`; }
      if (live && !planting) html += E.moves(s).map(x => { const [cx, cy] = centre(x); return `<g class="hit p${s.t}" data-x="${x}" role="button" tabindex="0" aria-label="Step to row ${Math.floor(x / 9) + 1}, column ${x % 9 + 1}"><rect x="${cx - P / 2}" y="${cy - P / 2}" width="${P}" height="${P}"/><circle class="go" cx="${cx}" cy="${cy}" r="11"/></g>`; }).join('');
      at('hits').innerHTML = html;
      svg.classList.toggle('planting', live && planting);
      if (live) ghost(); else at('ghost').innerHTML = '';
    }

    const tap = e => { const el = e.target.closest?.('.hit'); if (el && live) ui.play({ k: 'm', to: +el.dataset.x }); };
    at('hits').addEventListener('click', tap);

    /* planting: the finger picks the nearest hedge slot; near a gap it also picks the direction */
    function aim(e, fresh) {
      const m = at('world').getScreenCTM(); if (!m) return;
      const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
      const f = v => Math.max(0, Math.min(7, Math.round((v - O - A - G / 2) / P)));
      const c = f(q.x), r = f(q.y), x = r * 8 + c, [sx, sy] = slot(x), dx = Math.abs(q.x - sx), dy = Math.abs(q.y - sy);
      let o = g?.o || 1;
      if (fresh && Math.abs(dx - dy) > 6) o = dx > dy ? 1 : 2;
      if (g && g.x === x && g.o === o) return;
      g = { x, o }; ghost();
    }
    svg.addEventListener('pointerdown', e => { if (!live || !planting) return; e.preventDefault(); drag = true; try { svg.setPointerCapture(e.pointerId); } catch { /* synthetic event */ } aim(e, true); });
    svg.addEventListener('pointermove', e => { if (drag && live && planting) aim(e, false); });
    for (const t of ['pointerup', 'pointercancel']) svg.addEventListener(t, () => { drag = false; });
    svg.addEventListener('keydown', e => {
      if (!live) return;
      if (!planting) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tap(e); } return; }
      const d = { ArrowUp: -8, ArrowDown: 8, ArrowLeft: -1, ArrowRight: 1 }[e.key] * (ui.flip ? -1 : 1);
      if (d) { e.preventDefault(); if (!g) g = { x: 27, o: 1 }; else { const c = g.x % 8; if (!(d === -1 && !c) && !(d === 1 && c === 7) && g.x + d >= 0 && g.x + d < 64) g.x += d; } ghost(); }
      else if (e.key === 'r' && g) turn(); else if (e.key === 'Enter' && g) plant();
    });

    return {
      draw(state, isLive) { s = state; live = isLive; planting = false; g = null; drag = false; draw(); },
      cancel() { if (!live || !planting) return false; planting = false; draw(); return true; },
      reset() { seen = 99; },
    };
  }

  /* home page picture: a corner of a hedge garden */
  function art() {
    const man = (p, x, y) => `<g transform="translate(${x} ${y})">${Art.walker(p)}</g>`;
    const h = [[70, 62, 1], [170, 62, 1], [220, 112, 2], [330, 40, 2], [120, 162, 1], [20, 162, 1], [270, 212, 1], [370, 212, 1], [170, 262, 2], [380, 112, 1], [60, 262, 1]];
    let tiles = ''; for (let r = 0; r < 6; r++) for (let c = 0; c < 8; c++) tiles += `<rect class="flag" x="${c * 50 + 3}" y="${r * 50 + 15}" width="44" height="44" rx="6"/>`;
    return `<svg class="art" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect class="lawn" width="400" height="300"/>${tiles}${h.map(([x, y, o], i) => hedge(x, y, o, i * 9)).join('')}${man(0, 275, 137)}<g transform="translate(125 112) rotate(180)">${Art.walker(1)}</g></svg>`;
  }

  Shell.register({
    id: 'long-way-round', name: 'Long Way Round',
    line: 'Race across the garden. Plant hedges to send your rival the long way.',
    goal: 'Each turn, step one square or plant one hedge. The first to reach the far side wins.',
    art,
    rules: `<p><strong>Goal.</strong> Reach any square in the row of your own colour, on the far side.</p>
      <p><strong>Your turn.</strong> Do one of these:</p>
      <ul><li>Step one square up, down, left or right. Hedges block the way.</li>
      <li>Plant one of your ten hedges. Each is two squares long and stays for the whole game.</li></ul>
      <p><strong>Planting.</strong> Tap or drag on the board, press Turn to switch direction, then Plant. Hedges can touch but can’t overlap or cross.</p>
      <p><strong>Always leave a route.</strong> A hedge that closes off a player’s last way across isn’t allowed.</p>
      <p><strong>Meeting face to face.</strong> If your rival is right in front of you, jump over them. If a hedge or the edge is behind them, step diagonally to either side of them instead.</p>
      <p><strong>Steps to go.</strong> The number beside each name is that player’s shortest route right now.</p>`,
    init: o => E.init({ first: o.first }),
    apply: E.apply,
    bot: (s, level, hist) => E.bot(s, level, 900, hist.slice(-16).filter(x => x.t === s.t).map(x => x.p[s.t])),
    seat: (s, p) => `<span><b>${E.distances(s)[p]}</b> to go</span><span><b>${s.left[p]}</b> hedge${s.left[p] === 1 ? '' : 's'}</span>`,
    result: s => 'First across the garden.',
    mount,
  });
}
