// Lumen – WebSocket-klient med automatisk gjenoppkobling.
export function connect({ role, pin, onState, onMessage, onStatus, onAuth }) {
  let ws, id = 0, closed = false, retry = 300;
  const pending = new Map();
  const queue = [];
  const api = {
    state: null,
    connected: false,
    pin,
    action(a) { send({ type: 'action', action: a }); },
    request(type, data = {}) {
      return new Promise((res) => { const i = ++id; pending.set(i, res); send({ type, id: i, ...data }); });
    },
    dispatch(a) { return api.request('action', { action: a }).then((r) => r.result); },
    raw: send,
    close() { closed = true; ws?.close(); },
    setPin(p) { api.pin = p; ws?.close(); },
  };
  function send(m) {
    const s = JSON.stringify(m);
    if (ws?.readyState === 1 && api.authed) ws.send(s);
    else if (m.type !== 'stats' && m.type !== 'meter') queue.push(s);
  }
  function open() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws`);
    api.authed = false;
    ws.onopen = () => { retry = 300; ws.send(JSON.stringify({ type: 'hello', role, pin: api.pin })); };
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.type === 'auth') {
        api.authed = m.ok; api.connected = m.ok;
        onAuth?.(m); onStatus?.(m.ok ? 'tilkoblet' : 'avvist');
        if (m.ok) while (queue.length) ws.send(queue.shift());
        return;
      }
      if (m.type === 'state') { api.state = m; onState?.(m); return; }
      if (m.type === 'reply') { const r = pending.get(m.id); pending.delete(m.id); r?.(m); return; }
      onMessage?.(m);
    };
    ws.onclose = () => {
      const was = api.connected; api.connected = false; api.authed = false;
      onStatus?.('frakoblet', was);
      if (!closed) setTimeout(open, retry), retry = Math.min(3000, retry * 1.5);
    };
    ws.onerror = () => {};
  }
  open();
  return api;
}
