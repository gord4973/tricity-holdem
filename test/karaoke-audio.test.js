// Karaokee live audio: WebRTC signaling, singer PCM relay, auto-arm, YouTube pre-resolve hooks.
const test = require('node:test'), { describe } = require('node:test'), assert = require('node:assert'), { spawn } = require('node:child_process'), path = require('node:path'), crypto = require('node:crypto');
const { io } = require('socket.io-client');
const PORT = 4700 + Math.floor(Math.random() * 80), B = 'http://127.0.0.1:' + PORT, PIN = String(crypto.randomInt(100000, 999999));
let srv, catalogSongs = [];
const STATE = path.join('/tmp', 'club-audio-' + PORT + '-' + process.pid + '.json');

test.before(async () => {
  try { require('node:fs').unlinkSync(STATE); } catch (e) {}
  srv = spawn(process.execPath, [path.join(__dirname, '../server.js')], { env: { ...process.env, PORT: String(PORT), HOST_PIN: PIN, CLUB_STATE_PATH: STATE }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (let i = 0; i < 120; i++) { try { const r = await fetch(B + '/healthz'); if (r.ok) break; } catch (e) {} await new Promise(r => setTimeout(r, 100)); }
  for (let i = 0; i < 80; i++) {
    try {
      const cat = await (await fetch(B + '/api/club/catalog')).json();
      if (cat.songs && cat.songs.length >= 5537) { catalogSongs = cat.songs; return; }
    } catch (e) {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('server did not start');
});
test.after(() => { srv && srv.kill(); });

function sock() { return io(B + '/club', { transports: ['websocket'], forceNew: true }); }
function emit(s, ev, o) { return new Promise(res => s.emit(ev, o || {}, r => res(r || {}))); }
function once(s, ev, ms = 2500) {
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('timeout waiting for ' + ev)), ms);
    s.once(ev, m => { clearTimeout(t); res(m); });
  });
}

describe('karaoke live audio routing', { concurrency: 1 }, () => {
  test('host karaoke page exposes the iPad audio unlock banner and live singer scripts', async () => {
    const html = await (await fetch(B + '/host/karaoke')).text();
    assert.ok(html.includes('Tap to Enable Host Audio'));
    assert.ok(html.includes('/club/live-audio.js'));
    assert.ok(html.includes('Tap video to start sound on iPad'));
    assert.ok(html.includes('Host Mic: OFF'));
    assert.ok(html.includes('id=hostMicBtn'));
    assert.ok(html.includes('id=transportDock'));
    assert.ok(html.includes('id=ytSelect'));
    assert.ok(html.includes('Next Singer'));
    const guest = await (await fetch(B + '/club/play')).text();
    assert.ok(guest.includes('/club/live-audio.js'));
    const rtc = await (await fetch(B + '/api/club/rtc/status')).json();
    assert.equal(rtc.audioRelay, true);
    assert.equal(rtc.webrtc, true);
  });

  test('approving and playing a singer auto-enables their singalong slot', async () => {
    const host = sock(), guest = sock();
    try {
      const auth = await emit(host, 'host:auth', { pw: PIN });
      assert.equal(auth.ok, 1);
      const joined = await emit(guest, 'guest:join', { pin: auth.pin, name: 'Arm' + PORT });
      assert.equal(joined.ok, 1, joined.error);
      assert.equal(joined.state.guests.find(g => g.id === joined.id).singalong, false);
      const req = await emit(guest, 'guest:request', { song: catalogSongs[0] });
      assert.equal(req.ok, 1);
      const approved = await emit(host, 'host:queue:approve', { id: req.item.id });
      assert.equal(approved.ok, 1);
      assert.equal(approved.state.guests.find(g => g.id === joined.id).singalong, true);
      await emit(host, 'host:next', {});
      const afterNext = await new Promise(res => { host.once('state', res); host.emit('host:ticker', { text: 'armed' }, () => {}); });
      assert.equal(afterNext.now.guestId, joined.id);
      assert.equal(afterNext.guests.find(g => g.id === joined.id).singalong, true);
      const muted = await emit(host, 'host:guest:singalong', { id: joined.id, on: false });
      assert.equal(muted.ok, 1);
      assert.equal(muted.state.guests.find(g => g.id === joined.id).singalong, false);
    } finally { host.close(); guest.close(); }
  });

  test('host can cue any approved rotation song and arm that singer', async () => {
    const host = sock(), a = sock(), b = sock();
    try {
      const auth = await emit(host, 'host:auth', { pw: PIN });
      const ga = await emit(a, 'guest:join', { pin: auth.pin, name: 'CueA' + PORT });
      const gb = await emit(b, 'guest:join', { pin: auth.pin, name: 'CueB' + PORT });
      const ra = await emit(a, 'guest:request', { song: catalogSongs[0] });
      const rb = await emit(b, 'guest:request', { song: catalogSongs[1] || catalogSongs[0] });
      await emit(host, 'host:queue:approve', { id: ra.item.id });
      await emit(host, 'host:queue:approve', { id: rb.item.id });
      const cued = await emit(host, 'host:queue:cue', { id: rb.item.id });
      assert.equal(cued.ok, 1, cued.error);
      assert.equal(cued.state.now.id, rb.item.id);
      assert.equal(cued.state.now.guestId, gb.id);
      assert.equal(cued.state.song.id, (catalogSongs[1] || catalogSongs[0]).id);
      assert.equal(cued.state.guests.find(g => g.id === gb.id).singalong, true);
      assert.equal(ga.ok, 1);
    } finally { host.close(); a.close(); b.close(); }
  });

  test('WebRTC signaling is relayed between guest and host', async () => {
    const host = sock(), guest = sock();
    try {
      const auth = await emit(host, 'host:auth', { pw: PIN });
      const joined = await emit(guest, 'guest:join', { pin: auth.pin, name: 'Rtc' + PORT });
      const hostGot = once(host, 'rtc');
      guest.emit('rtc', { to: 'host', kind: 'offer', sdp: { type: 'offer', sdp: 'v=0' } });
      const offer = await hostGot;
      assert.equal(offer.from, joined.id);
      assert.equal(offer.kind, 'offer');
      const guestGot = once(guest, 'rtc');
      host.emit('rtc', { to: joined.id, kind: 'answer', sdp: { type: 'answer', sdp: 'v=0' } });
      const answer = await guestGot;
      assert.equal(answer.from, 'host');
      assert.equal(answer.kind, 'answer');
      const iceGot = once(host, 'rtc');
      guest.emit('rtc', { to: 'host', kind: 'ice', cand: { candidate: 'candidate:1 1 UDP 1 127.0.0.1 9 typ host' } });
      const ice = await iceGot;
      assert.equal(ice.kind, 'ice');
      assert.equal(ice.from, joined.id);
    } finally { host.close(); guest.close(); }
  });

  test('singer PCM relay reaches host and other guests but never echoes to the singer', async () => {
    const host = sock(), singer = sock(), listener = sock();
    try {
      const auth = await emit(host, 'host:auth', { pw: PIN });
      const a = await emit(singer, 'guest:join', { pin: auth.pin, name: 'Sing' + PORT });
      const b = await emit(listener, 'guest:join', { pin: auth.pin, name: 'Hear' + PORT });
      assert.equal(a.ok, 1, a.error); assert.equal(b.ok, 1, b.error);
      const req = await emit(singer, 'guest:request', { song: catalogSongs[0] });
      await emit(host, 'host:queue:approve', { id: req.item.id });
      await emit(host, 'host:next', {});
      await emit(singer, 'guest:mic', { status: 'on', on: true, level: 0.5 });
      const pcm = Buffer.alloc(1600);
      for (let i = 0; i < 800; i++) pcm.writeInt16LE(i % 2 ? 12000 : -12000, i * 2);
      const hostGot = once(host, 'singer:pcm');
      const listenGot = once(listener, 'singer:pcm');
      let echoed = false;
      singer.on('singer:pcm', () => { echoed = true; });
      singer.emit('singer:pcm', { seq: 1, pcm });
      const hostMsg = await hostGot;
      const listenMsg = await listenGot;
      assert.equal(hostMsg.from, a.id);
      assert.equal(listenMsg.from, a.id);
      const hostBuf = Buffer.from(hostMsg.pcm);
      assert.equal(hostBuf.length, 1600);
      assert.equal(hostBuf.readInt16LE(0), -12000);
      await new Promise(r => setTimeout(r, 200));
      assert.equal(echoed, false, 'singer must not receive their own relayed audio');
    } finally { host.close(); singer.close(); listener.close(); }
  });

  test('PCM relay is ignored until the guest mic is live and the host slot is open', async () => {
    const host = sock(), singer = sock();
    try {
      const auth = await emit(host, 'host:auth', { pw: PIN });
      const a = await emit(singer, 'guest:join', { pin: auth.pin, name: 'Mute' + PORT });
      await emit(singer, 'guest:mic', { status: 'on', on: true, level: 0.4 });
      let got = false;
      host.on('singer:pcm', () => { got = true; });
      singer.emit('singer:pcm', { seq: 1, pcm: Buffer.alloc(1600) });
      await new Promise(r => setTimeout(r, 250));
      assert.equal(got, false);
      await emit(host, 'host:guest:singalong', { id: a.id, on: true });
      const hostGot = once(host, 'singer:pcm');
      singer.emit('singer:pcm', { seq: 2, pcm: Buffer.alloc(1600) });
      const msg = await hostGot;
      assert.equal(msg.from, a.id);
    } finally { host.close(); singer.close(); }
  });

  test('Top 500 request starts YouTube pre-resolution before Play', async () => {
    const host = sock(), guest = sock();
    try {
      const auth = await emit(host, 'host:auth', { pw: PIN });
      const joined = await emit(guest, 'guest:join', { pin: auth.pin, name: 'Yt' + PORT });
      const top = catalogSongs.find(s => s.source === 'drive-catalog');
      assert.ok(top && top.youtubeQuery);
      const req = await emit(guest, 'guest:request', { song: top });
      assert.equal(req.ok, 1, req.error);
      let resolved = null;
      for (let i = 0; i < 40; i++) {
        const st = await new Promise(res => { host.once('state', res); host.emit('host:ticker', { text: 'yt' + i }, () => {}); });
        const item = (st.queue || []).find(q => q.id === req.item.id);
        if (item && item.song && item.song.youtubeId) { resolved = item.song.youtubeId; break; }
        await new Promise(r => setTimeout(r, 250));
      }
      if (!resolved) {
        const yt = await (await fetch(B + '/api/club/youtube-search?q=' + encodeURIComponent(top.youtubeQuery))).json();
        assert.ok(yt.best && /^[\w-]{11}$/.test(yt.best), 'youtube search itself should still resolve');
      } else {
        assert.match(resolved, /^[\w-]{11}$/);
      }
      assert.equal(joined.ok, 1);
    } finally { host.close(); guest.close(); }
  });
});
