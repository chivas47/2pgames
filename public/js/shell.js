/* The part every game shares: home page, setup, seats, undo, bot turns, saving.
   A game calls Shell.register({
     id, name, line, art(), rules, options,          what the home and setup screens show
     init(opts) -> state,                            state has .t (player to move) and .win (null, 0 or 1)
     apply(state, move) -> state,
     bot(state, level, history) -> move,
     seat(state, player) -> html,                    right-hand side of a player's strip
     result(state) -> text,                          why the game ended
     mount(stage, ui) -> { draw(state, live) },      ui: play(move), dock(text, buttons), sheet(title, html)
   }) */
const Shell = (() => {
  const games = [], NAMES = ['Red', 'Blue'];
  let app, stop = () => {};
  const $ = (s, el = app) => el.querySelector(s);
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem('two-seats:' + k)); } catch { return null; } },
    set(k, v) { try { v === null ? localStorage.removeItem('two-seats:' + k) : localStorage.setItem('two-seats:' + k, JSON.stringify(v)); } catch { /* private mode: play on without saving */ } },
  };
  const icon = {
    back: '<path d="M15 5l-7 7 7 7"/>', undo: '<path d="M9 6L4 11l5 5M4 11h10a5 5 0 0 1 0 10h-3"/>',
    help: '<path d="M9 9a3 3 0 1 1 4.5 2.6c-1 .6-1.5 1.200-1.500 2.400M12 18v.1"/>',
  };
  const ic = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${icon[n]}</svg>`;
  const go = h => { if (location.hash === '#' + h || (!h && !location.hash)) route(); else location.hash = h; };

  /* ---- sheet (rules, equipment) ---- */
  function sheet(title, html) {
    const d = document.createElement('dialog');
    d.innerHTML = `<h2>${title}</h2><div class="sheet-body">${html}</div><button class="btn solid" id="sheet-close">Close</button>`;
    d.addEventListener('click', e => { if (e.target === d || e.target.id === 'sheet-close') d.close(); });
    d.addEventListener('close', () => d.remove());
    app.append(d);
    d.showModal();
    return d;
  }

  /* ---- home ---- */
  function home() {
    const more = (window.MORE_GAMES || []).filter(g => g.url);
    app.innerHTML = `<main class="home"><header><h1>Two Seats</h1><p>Two players, one phone. Or just you and a bot.</p></header>
      ${games.map(g => `<a class="poster ${g.id}" href="#${g.id}">${g.art()}<span class="poster-text"><strong>${g.name}</strong><span>${g.line}</span></span></a>`).join('')}
      ${more.length ? '<nav aria-label="More games"></nav>' : ''}</main>`;
    for (const g of more) { const a = document.createElement('a'); a.href = g.url; a.textContent = g.name; $('nav').append(a); }
  }

  /* ---- setup ---- */
  const COMMON = [
    { id: 'vs', label: 'Opponent', values: [['person', 'A person'], ['bot', 'A bot']] },
    { id: 'seating', label: 'Sitting', values: [['side', 'Side by side'], ['facing', 'Face to face']], when: o => o.vs === 'person' },
    { id: 'level', label: 'Bot', values: [['0', 'Easy'], ['1', 'Medium'], ['2', 'Hard']], when: o => o.vs === 'bot' },
    { id: 'first', label: 'Goes first', values: [['0', 'Red'], ['1', 'Blue'], ['r', 'Random']] },
  ];
  function setup(g) {
    const fields = [...COMMON, ...(g.options || [])];
    const o = { vs: 'person', seating: 'side', level: '1', first: 'r', ...Object.fromEntries((g.options || []).map(f => [f.id, f.values[0][0]])), ...store.get(g.id + ':opts') };
    const saved = store.get(g.id);
    app.innerHTML = `<main class="setup ${g.id}"><div class="hero">${g.art()}<a class="icon-btn" href="#" aria-label="All games">${ic('back')}</a></div>
      <div class="setup-body"><h1>${g.name}</h1><p>${g.goal}</p><form id="setup-form"></form></div>
      <footer><button class="btn" id="how">How to play</button>${saved ? '<button class="btn" id="resume">Resume</button>' : ''}<button class="btn solid" id="start">New game</button></footer></main>`;
    const form = $('#setup-form');
    /* against the bot you are always Red, so say "You" and "Bot" instead of the colours */
    const who = t => (o.vs === 'bot' ? { Red: 'You', Blue: 'Bot', 'Red’s item': 'Your item', 'Blue’s item': 'Bot’s item' }[t] || t : t);
    const draw = () => {
      form.innerHTML = fields.filter(f => !f.when || f.when(o)).map(f => f.pick
        ? `<label class="field"><span>${who(f.label)}</span><select id="${g.id}-${f.id}" name="${f.id}">${f.values.map(([v, t]) => `<option value="${v}"${o[f.id] === v ? ' selected' : ''}>${t}</option>`).join('')}</select>${f.note ? `<small>${f.note(o) || ''}</small>` : ''}</label>`
        : `<fieldset><legend>${f.label}</legend><div class="seg">${f.values.map(([v, t]) => `<label><input type="radio" id="${g.id}-${f.id}-${v}" name="${f.id}" value="${v}"${o[f.id] === v ? ' checked' : ''}><span>${who(t)}</span></label>`).join('')}</div></fieldset>`).join('');
    };
    draw();
    form.addEventListener('submit', e => e.preventDefault());
    form.addEventListener('change', e => { o[e.target.name] = e.target.value; store.set(g.id + ':opts', o); const id = e.target.id; draw(); document.getElementById(id)?.focus({ preventScroll: true }); });
    $('#how').onclick = () => sheet('How to play', g.rules);
    if (saved) $('#resume').onclick = () => go(g.id + '-play');
    $('#start').onclick = () => { store.set(g.id, fresh(g, o, o.first === 'r' ? Math.round(Math.random()) : +o.first)); go(g.id + '-play'); };
  }
  const fresh = (g, o, first) => ({ o, hist: [g.init({ ...o, first })] });

  /* ---- playing ---- */
  function play(g) {
    const save = store.get(g.id) || pending[g.id];
    if (!save) return go(g.id);
    let { o, hist } = save, timer = 0;
    const bot = o.vs === 'bot', facing = !bot && o.seating === 'facing';
    const name = p => (bot ? ['You', 'Bot'][p] : NAMES[p]);
    const seat = p => `<section class="seat p${p}" id="seat${p}">${Art.token(p)}<strong>${name(p)}</strong><div class="stat"></div></section>`;
    const dock = p => `<section class="dock" id="dock${p}" aria-live="polite"></section>`;
    app.innerHTML = `<main class="game ${g.id}${facing ? ' facing' : ''}">
      <header class="bar"><a class="icon-btn" href="#${g.id}" aria-label="Leave game">${ic('back')}</a><h1>${g.name}</h1>
        <button class="icon-btn" id="undo" aria-label="Undo">${ic('undo')}</button><button class="icon-btn" id="help" aria-label="How to play">${ic('help')}</button></header>
      ${facing ? dock(1) : ''}${seat(1)}<div class="stage"><div class="square"></div></div>${seat(0)}${dock(0)}</main>`;
    const now = () => hist[hist.length - 1];
    const human = s => s.win === null && !(bot && s.t === 1);

    const ui = {
      name, sheet,
      play(move) { hist.push(g.apply(now(), move)); refresh(); },
      /* buttons: { text, act, solid, on, off } */
      dock(text, buttons = [], big = false) {
        const s = now(), who = s.win ?? s.t, box = $('#dock' + (facing ? who : 0));
        app.querySelectorAll('.dock').forEach(d => { d.innerHTML = ''; d.className = 'dock'; });
        box.className = `dock on p${who}${big ? ' big' : ''}`;
        const p = document.createElement('p'); p.innerHTML = text; box.append(p);
        if (!buttons.length) return;
        const row = document.createElement('div'); row.className = 'row';
        for (const b of buttons) {
          const el = document.createElement('button');
          el.className = 'btn' + (b.solid ? ' solid' : ''); el.textContent = b.text; el.disabled = !!b.off;
          if ('on' in b) el.setAttribute('aria-pressed', b.on);
          el.onclick = b.act; row.append(el);
        }
        box.append(row);
      },
    };
    const view = g.mount($('.square'), ui);

    function refresh() {
      clearTimeout(timer);
      const s = now();
      pending[g.id] = { o, hist };
      store.set(g.id, s.win === null ? { o, hist: hist.slice(-120) } : null);
      for (const p of [0, 1]) {
        $('#seat' + p).classList.toggle('on', s.win === null ? s.t === p : s.win === p);
        $('#seat' + p + ' .stat').innerHTML = g.seat(s, p);
      }
      $('#undo').disabled = !back();
      if (s.win !== null) {
        view.draw(s, false);
        const you = bot ? (s.win === 0 ? 'You win.' : 'The bot wins.') : `${NAMES[s.win]} wins.`;
        ui.dock(`<strong>${you}</strong> ${g.result(s, name)}`, [
          { text: 'Change setup', act: () => go(g.id) },
          { text: 'Play again', solid: true, act: () => { ({ o, hist } = fresh(g, o, 1 - s.first)); view.reset?.(); refresh(); } }], true);
      } else if (human(s)) view.draw(s, true);
      else {
        view.draw(s, false);
        ui.dock('Bot is thinking.');
        timer = setTimeout(() => { const m = g.bot(s, +o.level, hist); ui.play(m); }, 650);
      }
    }
    /* index to return to: the last position where a person was to move */
    function back() { let i = hist.length - 2; while (i > 0 && !human(hist[i])) i--; return i >= 0 && human(hist[i]) ? i + 1 : 0; }
    $('#undo').onclick = () => { if (view.cancel?.()) return; const n = back(); if (n) { hist = hist.slice(0, n); view.reset?.(); refresh(); } };
    $('#help').onclick = () => sheet('How to play', g.rules);
    stop = () => clearTimeout(timer);
    refresh();
  }
  const pending = {};

  function route() {
    stop(); stop = () => {};
    const h = location.hash.slice(1), playing = h.endsWith('-play');
    const g = games.find(x => x.id === h.replace(/-play$/, ''));
    document.title = g ? g.name : 'Two Seats board games';
    if (!g) home(); else if (playing) play(g); else setup(g);
    scrollTo(0, 0);
  }
  /* Opponent choice etc. also has to survive when storage is blocked, hence `pending`. */
  const set = store.set; store.set = (k, v) => { if (!k.includes(':')) { if (v) pending[k] = v; } set(k, v); };

  return {
    register: g => games.push(g), sheet,
    start(el) { app = el; addEventListener('hashchange', route); route(); },
  };
})();
