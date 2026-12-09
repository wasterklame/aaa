// NO BODY NO PROBLEM — LAN: HTTPS-сервер + WebSocket-лобби/сигналинг
const fs = require('fs'), path = require('path'), os = require('os'), https = require('https');
const express = require('express');
const { WebSocketServer } = require('ws');
const selfsigned = require('selfsigned');

const PORT = +process.env.PORT || 3000;

function lanIps() {
  const r = [];
  for (const list of Object.values(os.networkInterfaces()))
    for (const i of list || []) if (i.family === 'IPv4' && !i.internal) r.push(i.address);
  return r;
}

// Самоподписанный сертификат (нужен, чтобы браузер разрешил микрофон на http-адресах локалки)
function getCert(ips) {
  const dir = path.join(__dirname, '.cert'), file = path.join(dir, 'cert.json');
  try {
    const c = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (c.ips === ips.join(',') && c.exp > Date.now()) return c;
  } catch (e) {}
  console.log('Генерирую сертификат (один раз, пара секунд)...');
  const alt = [{ type: 2, value: 'localhost' }, { type: 7, ip: '127.0.0.1' }, ...ips.map(ip => ({ type: 7, ip }))];
  const p = selfsigned.generate([{ name: 'commonName', value: 'nobody-lan' }], {
    days: 365, keySize: 2048, algorithm: 'sha256',
    extensions: [{ name: 'subjectAltName', altNames: alt }],
  });
  const c = { ips: ips.join(','), exp: Date.now() + 300 * 864e5, key: p.private, cert: p.cert };
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(c));
  return c;
}

const app = express();
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));

const ips = lanIps();
const cert = getCert(ips);
const server = https.createServer({ key: cert.key, cert: cert.cert }, app);
const wss = new WebSocketServer({ server });

const rooms = new Map(); // code -> { host, clients: Map(id, ws) }
let nextId = 1;
const send = (ws, m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
const broadcast = (room, exceptId, m) => { for (const [id, c] of room.clients) if (id !== exceptId) send(c, m); };

wss.on('connection', ws => {
  ws.id = nextId++; ws.room = null;
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (m.t === 'join') {
      const code = String(m.code || '').trim().slice(0, 8);
      if (!code) return send(ws, { t: 'err', msg: 'Введи код комнаты' });
      let r = rooms.get(code);
      if (m.create) {
        if (r) return send(ws, { t: 'err', msg: 'Такая комната уже есть' });
        r = { host: ws.id, clients: new Map() }; rooms.set(code, r);
      } else if (!r) return send(ws, { t: 'err', msg: 'Комната не найдена' });
      if (r.clients.size >= 4) return send(ws, { t: 'err', msg: 'Комната заполнена (4/4)' });
      ws.room = code; r.clients.set(ws.id, ws);
      send(ws, { t: 'joined', id: ws.id, host: r.host, code, peers: [...r.clients.keys()].filter(i => i !== ws.id) });
      broadcast(r, ws.id, { t: 'peer+', id: ws.id });
      return;
    }
    const r = rooms.get(ws.room); if (!r) return;
    m.from = ws.id;
    if (m.to === 'all') broadcast(r, ws.id, m);
    else if (m.to === 'host') { const h = r.clients.get(r.host); if (h && h !== ws) send(h, m); }
    else { const o = r.clients.get(m.to); if (o) send(o, m); }
  });
  ws.on('close', () => {
    const r = rooms.get(ws.room); if (!r) return;
    r.clients.delete(ws.id);
    if (ws.id === r.host) { broadcast(r, 0, { t: 'closed' }); for (const c of r.clients.values()) c.close(); rooms.delete(ws.room); }
    else broadcast(r, ws.id, { t: 'peer-', id: ws.id });
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('\n  NO BODY NO PROBLEM — LAN сервер запущен\n');
  console.log('  Сам с этого ПК:   https://localhost:' + PORT);
  for (const ip of ips) console.log('  Для друзей (Wi-Fi): https://' + ip + ':' + PORT);
  console.log('\n  Браузер скажет "небезопасно" — жми «Дополнительно → Продолжить».\n');
});
