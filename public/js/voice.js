// Голосовой чат: WebRTC (P2P по локалке) + Web Audio. Громкость зависит от расстояния: 1.0 до 2 м → 0.0 к 15 м.
export class Voice {
  constructor(net, posOf, myPos) {
    this.net = net; this.posOf = posOf; this.myPos = myPos;
    this.out = new Map(); this.inn = new Map(); this.pending = new Map();
    this.ctx = null; this.stream = null; this.on = false; this.muted = false;
    net.on('v-offer', m => this.onOffer(m));
    net.on('v-answer', m => this.onAnswer(m));
    net.on('v-ice', m => this.onIce(m));
    net.on('peer+', m => { if (this.on) this.call(m.id); });
    net.on('peer-', m => this.drop(m.id));
  }
  unlock() {
    if (!this.ctx) { const A = window.AudioContext || window.webkitAudioContext; if (A) this.ctx = new A(); }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }
  async enable() {
    this.unlock();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('Микрофон недоступен (нужен https)');
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    this.on = true;
    for (const id of this.net.peers) this.call(id);
  }
  toggleMute() { this.muted = !this.muted; if (this.stream) this.stream.getAudioTracks().forEach(t => t.enabled = !this.muted); return this.muted; }
  drop(id) {
    const o = this.out.get(id); if (o) { o.close(); this.out.delete(id); }
    const i = this.inn.get(id); if (i) { i.pc.close(); this.inn.delete(id); }
  }
  async call(id) {
    if (this.out.has(id)) return;
    const pc = new RTCPeerConnection({ iceServers: [] }); this.out.set(id, pc);
    this.stream.getTracks().forEach(t => pc.addTrack(t, this.stream));
    pc.onicecandidate = e => { if (e.candidate) this.net.send({ t: 'v-ice', dir: 'out', c: e.candidate }, id); };
    await pc.setLocalDescription(await pc.createOffer());
    this.net.send({ t: 'v-offer', sdp: pc.localDescription }, id);
  }
  async onOffer(m) {
    this.unlock();
    const old = this.inn.get(m.from); if (old) old.pc.close();
    const pc = new RTCPeerConnection({ iceServers: [] }), entry = { pc, gain: null }; this.inn.set(m.from, entry);
    pc.onicecandidate = e => { if (e.candidate) this.net.send({ t: 'v-ice', dir: 'in', c: e.candidate }, m.from); };
    pc.ontrack = e => {
      const stream = e.streams[0];
      const el = new Audio(); el.srcObject = stream; el.muted = true; el.play().catch(() => {}); // обход бага Chrome
      if (!this.ctx) return;
      const src = this.ctx.createMediaStreamSource(stream), gain = this.ctx.createGain(); gain.gain.value = 0;
      src.connect(gain); gain.connect(this.ctx.destination); entry.gain = gain;
    };
    await pc.setRemoteDescription(m.sdp);
    await this.flush(pc, 'in:' + m.from);
    await pc.setLocalDescription(await pc.createAnswer());
    this.net.send({ t: 'v-answer', sdp: pc.localDescription }, m.from);
  }
  async onAnswer(m) { const pc = this.out.get(m.from); if (!pc) return; await pc.setRemoteDescription(m.sdp); await this.flush(pc, 'out:' + m.from); }
  async onIce(m) {
    // dir 'out' — кандидат от отправителя звука (мы приёмник → inn); dir 'in' — от приёмника (мы отправитель → out)
    const pc = m.dir === 'out' ? (this.inn.get(m.from) || {}).pc : this.out.get(m.from);
    const key = (m.dir === 'out' ? 'in:' : 'out:') + m.from;
    if (pc && pc.remoteDescription) { try { await pc.addIceCandidate(m.c); } catch (e) {} }
    else { if (!this.pending.has(key)) this.pending.set(key, []); this.pending.get(key).push(m.c); }
  }
  async flush(pc, key) { const l = this.pending.get(key) || []; this.pending.delete(key); for (const c of l) { try { await pc.addIceCandidate(c); } catch (e) {} } }
  update() {
    if (!this.ctx) return;
    const me = this.myPos();
    for (const [id, e] of this.inn) {
      if (!e.gain) continue;
      const p = this.posOf(id); if (!p) continue;
      const d = Math.hypot(p.x - me.x, p.y - me.y, p.z - me.z);
      const v = d <= 2 ? 1 : d >= 15 ? 0 : 1 - (d - 2) / 13;
      e.gain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.08);
    }
  }
}
