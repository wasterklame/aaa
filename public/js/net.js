// Клиент WebSocket. Все сообщения идут через сервер; хост — авторитет по физике и правилам.
export class Net {
  constructor() { this.h = {}; this.id = 0; this.hostId = 0; this.isHost = false; this.peers = new Set(); this.names = new Map(); this.ws = null; }
  on(t, f) { (this.h[t] = this.h[t] || []).push(f); }
  dispatch(m) { for (const f of this.h[m.t] || []) f(m); }
  send(m, to = 'all') { m.to = to; if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  sendHost(m) { if (this.isHost) { m.from = this.id; this.dispatch(m); } else this.send(m, 'host'); }
  emitAll(m) { this.send(m, 'all'); m.from = this.id; this.dispatch(m); }
  connect(code, create) {
    return new Promise((res, rej) => {
      const ws = this.ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
      let joined = false;
      ws.onopen = () => ws.send(JSON.stringify({ t: 'join', code, create }));
      ws.onerror = () => { if (!joined) rej(new Error('Не удалось подключиться к серверу')); };
      ws.onclose = () => this.dispatch({ t: 'close' });
      ws.onmessage = e => {
        const m = JSON.parse(e.data);
        if (m.t === 'joined') { joined = true; this.id = m.id; this.hostId = m.host; this.isHost = m.host === m.id; m.peers.forEach(p => this.peers.add(p)); res(m); }
        else if (m.t === 'err') rej(new Error(m.msg));
        else { if (m.t === 'peer+') this.peers.add(m.id); if (m.t === 'peer-') { this.peers.delete(m.id); this.names.delete(m.id); } this.dispatch(m); }
      };
    });
  }
}
