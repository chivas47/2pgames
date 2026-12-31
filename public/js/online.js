/* Talking to the online server (server/worker.mjs). No screens here.
   Each room this browser plays in is kept as { token, game, seat, at, status }. The token is what owns the seat. */
const Online = (() => {
  const KEY = 'two-seats:rooms', KEEP = 30 * 24 * 3600 * 1000, FINAL = { 4401: 'not-yours', 4404: 'no-room', 4409: 'replaced' };
  let rooms = {};
  /* read again each time, since another tab may have changed it; `rooms` alone carries on when storage is blocked */
  function all() {
    try { rooms = JSON.parse(localStorage.getItem(KEY)) || rooms; } catch { /* private mode */ }
    return rooms;
  }
  function keep(code, change) {
    all();
    if (change) rooms[code] = { ...rooms[code], ...change, at: Date.now() }; else delete rooms[code];
    for (const c of Object.keys(rooms)) if (Date.now() - rooms[c].at > KEEP) delete rooms[c];
    try { localStorage.setItem(KEY, JSON.stringify(rooms)); } catch { /* private mode */ }
  }
  const newToken = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');

  /* resolves with the answer, or throws an Error whose message is the server's error code, or "offline" */
  async function api(path, body) {
    let data;
    try {
      const r = await fetch('api/' + path, { ...(body && { method: 'POST', body: JSON.stringify(body) }), signal: AbortSignal.timeout(10000) });
      data = await r.json();
    } catch { throw Error('offline'); }
    if (data.error) throw Error(data.error);
    return data;
  }
  async function create(game, opts) {
    const token = newToken(), { code, seat } = await api('rooms', { game, opts, token });
    keep(code, { token, game, seat });
    return code;
  }
  async function join(code) {
    const token = all()[code]?.token || newToken();
    keep(code, { token }); // before asking, so that a lost answer doesn't lose the seat
    try { keep(code, await api(`rooms/${code}/join`, { token })); }
    catch (e) { if (['full', 'no-room'].includes(e.message)) keep(code, null); throw e; }
  }

  /* Holds a connection open until stop(). on.state(view, first) for every position (`first` after each connect),
     on.refused() when the server turned a message down,
     on.up(bool) when the line drops or returns, on.gone(why) when there is no point in trying again. */
  function connect(code, on) {
    let ws = null, retry = 0, check = 0, tries = 0, fresh = true, ended = false;
    const url = new URL(`api/rooms/${code}/socket`, location.href);
    url.protocol = url.protocol.replace('http', 'ws'); url.hash = '';

    function drop() {
      clearTimeout(check); check = 0;
      if (ws) { ws.onopen = ws.onmessage = ws.onclose = null; ws.close(); ws = null; }
    }
    function open() {
      clearTimeout(retry); drop(); fresh = true;
      ws = new WebSocket(url, ['two-seats', all()[code].token]);
      check = setTimeout(lost, 10000);
      ws.onmessage = e => {
        clearTimeout(check); check = 0;
        if (e.data === 'pong') return;
        const m = JSON.parse(e.data);
        if (m.type === 'error') return on.refused(); // the right position follows it
        tries = 0;
        const first = fresh; fresh = false;
        if (first) on.up(true);
        on.state(m, first);
      };
      ws.onclose = e => { if (FINAL[e.code]) { stop(); on.gone(FINAL[e.code]); } else lost(); };
    }
    function lost() {
      drop(); on.up(false); clearTimeout(retry);
      retry = setTimeout(open, Math.min(10000, 500 * 2 ** tries++) * (0.7 + Math.random() * 0.6));
    }
    /* phones drop connections without saying so: ask, and start again when no answer comes */
    function ping(wait) {
      if (ended || check) return;
      if (ws?.readyState !== WebSocket.OPEN) return;
      ws.send('ping'); check = setTimeout(lost, wait);
    }
    const beat = setInterval(() => { if (!document.hidden) ping(8000); }, 20000);
    const wake = () => { if (document.hidden || ended) return; if (ws?.readyState === WebSocket.OPEN) ping(3000); else if (!ws) { tries = 0; open(); } };
    document.addEventListener('visibilitychange', wake); addEventListener('online', wake);
    function stop() {
      ended = true; clearInterval(beat); clearTimeout(retry); drop();
      document.removeEventListener('visibilitychange', wake); removeEventListener('online', wake);
    }
    open();
    return { stop, send(m) { if (ws?.readyState === WebSocket.OPEN && !fresh) ws.send(JSON.stringify(m)); } };
  }

  return { all, keep, create, join, look: code => api('rooms/' + code), connect };
})();
