/* The part every game shares: home page, setup, seats, undo, bot turns, saving, online play.
   A game calls Shell.register({
     id, name, line, art(), rules, options,          what the home and setup screens show
     init(opts) -> state,                            state has .t (player to move) and .win (null, 0 or 1)
     apply(state, move) -> state,
     bot(state, level, history) -> move,
     seat(state, player) -> html,                    right-hand side of a player's strip
     result(state) -> text,                          why the game ended
     mount(stage, ui) -> { draw(state, live) },      ui: play(move), dock(text, buttons), sheet(title, html), name(player),
                                                         flip (draw the board turned around, for Blue online)
   }) */
const Shell = (() => {
  const games = [], NAMES = ['Red', 'Blue'];
  let app, stop = () => {}, visit = 0; // visit: which screen this is, so late answers can tell they are too late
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
    const online = Object.entries(Online.all()).map(([code, r]) => [code, r, games.find(g => g.id === r.game)])
      .filter(([, r, g]) => g && r.seat !== undefined && r.status !== 'Finished').sort((a, b) => b[1].at - a[1].at);
    app.innerHTML = `<main class="home"><header><h1>Two Seats</h1><p>Two players, on one phone or two. Or just you and a bot.</p></header>
      ${online.length ? `<nav class="rooms" aria-label="Your online games">${online.map(([code, r, g]) => `<a href="#room-${code}"><strong>${g.name}</strong><span>${r.status || 'Online game'}</span></a>`).join('')}</nav>` : ''}
      ${games.map(g => `<a class="poster ${g.id}" href="#${g.id}">${g.art()}<span class="poster-text"><strong>${g.name}</strong><span>${g.line}</span></span></a>`).join('')}
      ${more.length ? '<nav id="more" aria-label="More games"></nav>' : ''}</main>`;
    for (const g of more) { const a = document.createElement('a'); a.href = g.url; a.textContent = g.name; $('#more').append(a); }
  }

  /* ---- setup ---- */
  const COMMON = [
    { id: 'vs', label: 'Play', values: [['person', 'Same device'], ['online', 'Online'], ['bot', 'A bot']] },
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
    /* against the bot, or in an online game you set up, you are always Red, so say "You" instead of the colour */
    const other = () => (o.vs === 'bot' ? 'Bot' : 'Friend');
    const who = t => (o.vs === 'person' ? t : { Red: 'You', Blue: other(), 'Red’s item': 'Your item', 'Blue’s item': other() + '’s item' }[t] || t);
    const draw = () => {
      form.innerHTML = fields.filter(f => !f.when || f.when(o)).map(f => f.pick
        ? `<label class="field"><span>${who(f.label)}</span><select id="${g.id}-${f.id}" name="${f.id}">${f.values.map(([v, t]) => `<option value="${v}"${o[f.id] === v ? ' selected' : ''}>${t}</option>`).join('')}</select>${f.note ? `<small>${f.note(o) || ''}</small>` : ''}</label>`
        : `<fieldset><legend>${f.label}</legend><div class="seg">${f.values.map(([v, t]) => `<label><input type="radio" id="${g.id}-${f.id}-${v}" name="${f.id}" value="${v}"${o[f.id] === v ? ' checked' : ''}><span>${who(t)}</span></label>`).join('')}</div></fieldset>`).join('') + '<p id="problem" role="alert"></p>';
      $('#start').textContent = o.vs === 'online' ? 'Create game' : 'New game';
      if (saved) $('#resume').hidden = o.vs === 'online';
    };
    draw();
    form.addEventListener('submit', e => e.preventDefault());
    form.addEventListener('change', e => { o[e.target.name] = e.target.value; store.set(g.id + ':opts', o); const id = e.target.id; draw(); document.getElementById(id)?.focus({ preventScroll: true }); });
    $('#how').onclick = () => sheet('How to play', g.rules);
    if (saved) $('#resume').onclick = () => go(g.id + '-play');
    $('#start').onclick = async e => {
      if (o.vs === 'online') {
        const here = visit, button = e.currentTarget; button.disabled = true;
        try { const code = await Online.create(g.id, o); if (here === visit) go('room-' + code); }
        catch (x) { if (here === visit) { $('#problem').textContent = problem(x); button.disabled = false; } }
        return;
      }
      store.set(g.id, fresh(g, o, o.first === 'r' ? Math.round(Math.random()) : +o.first)); go(g.id + '-play');
    };
  }
  const fresh = (g, o, first) => ({ o, hist: [g.init({ ...o, first })] });

  /* ---- playing: the screen itself, for local and online games ---- */
  /* `me` sits at the bottom. set(state) updates the seats; the game's view draws the board. */
  function table(g, { name, me = 0, facing = false, leave, play, undo }) {
    const seat = p => `<section class="seat p${p}" id="seat${p}">${Art.token(p)}<strong>${name(p)}</strong><span class="net"></span><div class="stat"></div></section>`;
    const dock = p => `<section class="dock" id="dock${p}" aria-live="polite"></section>`;
    app.innerHTML = `<main class="game ${g.id}${facing ? ' facing' : ''}">
      <header class="bar"><a class="icon-btn" href="#${leave}" aria-label="Leave game">${ic('back')}</a><h1>${g.name}</h1>
        <button class="icon-btn" id="undo" aria-label="Undo">${ic('undo')}</button><button class="icon-btn" id="help" aria-label="How to play">${ic('help')}</button></header>
      ${facing ? dock(1) : ''}${seat(1 - me)}<div class="stage"><div class="square"></div></div>${seat(me)}${dock(0)}</main>`;
    let s = null;
    const ui = {
      name, sheet, play, flip: me === 1,
      /* buttons: { text, act, solid, on, off } */
      dock(text, buttons = [], big = false) {
        const who = s ? s.win ?? s.t : me, box = $('#dock' + (facing ? who : 0));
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
    $('#undo').onclick = () => { if (!view.cancel?.()) undo(); };
    $('#help').onclick = () => sheet('How to play', g.rules);
    return {
      ui, view,
      set(state) {
        s = state;
        for (const p of [0, 1]) {
          $('#seat' + p).classList.toggle('on', s.win === null ? s.t === p : s.win === p);
          $('#seat' + p + ' .stat').innerHTML = g.seat(s, p);
        }
      },
    };
  }

  /* ---- one device ---- */
  function play(g) {
    const save = store.get(g.id) || pending[g.id];
    if (!save) return go(g.id);
    let { o, hist } = save, timer = 0;
    const bot = o.vs === 'bot', facing = !bot && o.seating === 'facing';
    const name = p => (bot ? ['You', 'Bot'][p] : NAMES[p]);
    const now = () => hist[hist.length - 1];
    const human = s => s.win === null && !(bot && s.t === 1);
    const { ui, view, set } = table(g, {
      name, facing, leave: g.id,
      play(move) { hist.push(g.apply(now(), move)); refresh(); },
      undo() { const n = back(); if (n) { hist = hist.slice(0, n); view.reset?.(); refresh(); } },
    });

    function refresh() {
      clearTimeout(timer);
      const s = now();
      pending[g.id] = { o, hist };
      store.set(g.id, s.win === null ? { o, hist: hist.slice(-120) } : null);
      set(s);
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
    stop = () => clearTimeout(timer);
    refresh();
  }
  const pending = {};

  /* ---- online ---- */
  const problem = e => ({
    offline: 'Can’t reach the game server. Check your connection and try again.',
    'slow-down': 'Too many tries. Wait a minute, then try again.',
    full: 'This game already has two players.',
    'no-room': 'This game is over or the link is wrong. Unused games are deleted after 30 days.',
    'not-yours': 'This browser no longer has a seat in this game.',
    replaced: 'This game is open in too many tabs. Carry on in the newest one.',
  }[e.message] || 'Something went wrong. Try again.');

  /* a full screen with a message and one or two buttons; also the invitation */
  function notice(g, title, text, buttons) {
    app.innerHTML = `<main class="setup ${g ? g.id : ''}"><div class="hero">${(g || games[0]).art()}<a class="icon-btn" href="#" aria-label="All games">${ic('back')}</a></div>
      <div class="setup-body"><h1>${title}</h1><p>${text}</p><p id="problem" role="alert"></p></div><footer></footer></main>`;
    for (const b of buttons) {
      const el = document.createElement('button');
      el.className = 'btn' + (b.solid ? ' solid' : ''); el.textContent = b.text; el.onclick = () => b.act(el);
      $('footer').append(el);
    }
  }
  const HOME = { text: 'All games', act: () => go('') };

  async function invitation(code) {
    const here = visit;
    notice(null, 'Online game', 'Looking up the invitation.', []);
    let r;
    try { r = await Online.look(code); } catch (e) {
      if (here === visit) notice(null, 'Online game', problem(e), e.message === 'no-room' ? [HOME] : [HOME, { text: 'Try again', solid: true, act: route }]);
      return;
    }
    if (here !== visit) return;
    const g = games.find(x => x.id === r.game);
    document.title = g.name;
    /* a token without a seat: we asked to join before and never heard back, so the taken seat may be ours */
    if (!r.open && !Online.all()[code]) return notice(g, g.name, problem(Error('full')), [HOME]);
    notice(g, g.name, `A friend invited you to play online. ${g.goal}`, [
      { text: 'How to play', act: () => sheet('How to play', g.rules) },
      { text: 'Join game', solid: true, async act(el) {
        el.disabled = true;
        try { await Online.join(code); if (here === visit) route(); }
        catch (e) { if (here === visit) { $('#problem').textContent = problem(e); el.disabled = false; } }
      } }]);
  }

  function room(code) {
    const mine = Online.all()[code], g = games.find(x => x.id === mine?.game);
    if (!g || mine.seat === undefined) return invitation(code);
    const me = mine.seat, them = 1 - me, rival = NAMES[them], name = p => (p === me ? 'You' : rival);
    const link = `${location.href.split('#')[0]}#room-${code}`;
    /* v: the server's last word. ahead: our own move, shown before the server has confirmed it. */
    let v = null, ahead = null, up = false, drawn = '';
    const send = (type, more) => line.send({ type, n: v.n, ...more });

    const { ui, view, set } = table(g, {
      name, me, leave: '',
      play(move) { ahead = { n: v.n, move, state: g.apply(v.state, move) }; send('move', { move }); show(); },
      undo() { if (v?.canUndo && up && !ahead) send('undo'); },
    });
    $('#undo').disabled = true;
    ui.dock('Connecting.');

    const line = Online.connect(code, {
      state(next, first) {
        /* the line dropped with our move on its way: if the position hasn't moved on, it never arrived */
        const again = first && ahead && ahead.n === next.n;
        if (!v || next.n < v.n || next.n > v.n + 1 || next.state.last === null || (v.undo !== null && next.n !== v.n)) view.reset?.();
        v = next;
        if (again) send('move', { move: ahead.move }); else if (ahead && next.n !== ahead.n) ahead = null;
        show();
      },
      refused() { ahead = null; },
      up(now) { up = now; if (v) show(); else if (!now) ui.dock('Can’t reach the game server. Trying again.'); },
      gone(why) { if (why !== 'replaced') Online.keep(code, null); notice(g, g.name, problem(Error(why)), [HOME]); },
    });
    stop = line.stop;

    function show() {
      const s = ahead ? ahead.state : v.state, asked = v.undo !== null && !ahead;
      const live = v.joined && s.win === null && s.t === me && !asked && !ahead;
      set(s);
      $(`#seat${them} .net`).textContent = !v.joined ? 'not here yet' : up && !v.online[them] ? 'away' : '';
      $(`#seat${me} .net`).textContent = up ? '' : 'reconnecting';
      $('#undo').disabled = !up || !v.canUndo || !!ahead;
      const status = !v.joined ? 'Waiting for your friend' : s.win !== null ? 'Finished' : s.t === me ? 'Your turn' : `${rival}’s turn`;
      if (Online.all()[code]?.status !== status) Online.keep(code, { status });
      document.title = status === 'Your turn' ? `Your turn: ${g.name}` : g.name;

      /* Redraw only when the board changed: news such as "Blue is away" must not wipe a half-made move. */
      const key = JSON.stringify([s, live]);
      if (key !== drawn) { drawn = key; view.draw(s, live); }
      if (live) return;

      if (!v.joined) return ui.dock(`Send your friend the link. They play ${rival}.`, [
        { text: 'Copy link', solid: !navigator.share, act: copy },
        ...(navigator.share ? [{ text: 'Share link', solid: true, act: () => navigator.share({ title: g.name, text: `Play ${g.name} with me`, url: link }).catch(() => {}) }] : [])]);
      if (ahead) return ui.dock(up ? 'Sending your move.' : 'Your move will be sent when the connection is back.');
      if (s.win !== null) {
        const text = `<strong>${s.win === me ? 'You win.' : `${rival} wins.`}</strong> ${g.result(s, name)}`;
        return ui.dock(text + (v.rematch[me] ? ` Waiting for ${rival}.` : v.rematch[them] ? ` ${rival} wants a rematch.` : ''), [
          { text: 'All games', act: HOME.act }, { text: v.rematch[me] ? 'Rematch asked' : 'Rematch', solid: true, off: !up || v.rematch[me], act: () => send('rematch') }], true);
      }
      if (v.undo === them) return ui.dock(`${rival} asks to take back their last move.`, [
        { text: 'No', off: !up, act: () => send('undo-answer', { yes: false }) }, { text: 'Allow', solid: true, off: !up, act: () => send('undo-answer', { yes: true }) }]);
      if (v.undo === me) return ui.dock(`You asked ${rival} to let you take back your last move.`, [{ text: 'Never mind', off: !up, act: () => send('undo-cancel') }]);
      ui.dock(`${rival}’s turn.`);
    }
    async function copy(e) {
      const el = e.currentTarget;
      try { await navigator.clipboard.writeText(link); el.textContent = 'Copied'; setTimeout(() => { el.textContent = 'Copy link'; }, 2000); }
      catch { sheet('Invite link', `<input id="link" aria-label="Invite link" readonly value="${link.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}">`); $('#link').select(); }
    }
  }

  function route() {
    stop(); stop = () => {}; visit++;
    const h = location.hash.slice(1), playing = h.endsWith('-play');
    const code = h.match(/^room-([2-9A-HJKMNP-Z]{8})$/)?.[1];
    const g = games.find(x => x.id === h.replace(/-play$/, ''));
    document.title = g ? g.name : 'Two Seats board games';
    if (code) room(code); else if (!g) home(); else if (playing) play(g); else setup(g);
    scrollTo(0, 0);
  }
  /* Opponent choice etc. also has to survive when storage is blocked, hence `pending`. */
  const set = store.set; store.set = (k, v) => { if (!k.includes(':')) { if (v) pending[k] = v; } set(k, v); };

  return {
    register: g => games.push(g), sheet,
    start(el) { app = el; addEventListener('hashchange', route); route(); },
  };
})();
