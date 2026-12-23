// Karaokee singer sync: Host PA delay, voice delay, and lyric clocks.
const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const path = require('node:path');
const crypto = require('node:crypto');
const { io } = require('socket.io-client');
const Sync = require('../club/sync');

test('positive Singer Sync delays Host PA so the remote voice can land on or ahead of the beat', () => {
  assert.equal(Sync.paDelayMs(0), 0);
  assert.equal(Sync.paDelayMs(350), 350);
  assert.equal(Sync.paDelayMs(5000), 5000);
  assert.equal(Sync.paDelayMs(9000), 5000);
  assert.equal(Sync.voiceDelayMs(350), 0);
  assert.equal(Sync.paPlayheadSec(0.2, 400, 0), 0);
  assert.equal(Sync.paPlayheadSec(0.4, 400, 0), 0);
  assert.equal(Sync.paPlayheadSec(1.0, 400, 0), 0.6);
  assert.equal(Sync.singerPlayheadSec(1.0), 1);
  // 400 ms lead with 300 ms phone latency leaves the voice 100 ms ahead of Host music.
  const leadMs = 400, latencyMs = 300, perfSec = 2;
  const paSec = Sync.paPlayheadSec(perfSec, leadMs, 0);
  const voiceHeardAtPerf = perfSec - latencyMs / 1000;
  assert.ok(voiceHeardAtPerf > paSec, 'singer voice can be pulled ahead of Host PA music');
});

test('negative Singer Sync delays the remote voice and leaves Host music on the performance clock', () => {
  assert.equal(Sync.voiceDelayMs(-180), 180);
  assert.equal(Sync.paDelayMs(-180), 0);
  assert.equal(Sync.paPlayheadSec(1.25, -180, 0), 1.25);
});

test('PA delay follows tempo so slowed or sped-up stems stay aligned', () => {
  assert.equal(Sync.tempoFactor(0), 1);
  assert.equal(Sync.tempoFactor(10), 1.1);
  assert.ok(Math.abs(Sync.paDelaySongSec(400, 10) - 0.44) < 1e-9);
  assert.ok(Math.abs(Sync.paPlayheadSec(1.1, 400, 10) - 0.66) < 1e-9);
});

test('performance clock extrapolation uses tempo and pause holds the last position', () => {
  const t0 = 1_000_000;
  assert.equal(Sync.performanceNow(1.5, false, t0, t0 + 800, 0), 1.5);
  assert.equal(Sync.performanceNow(1.5, true, t0, t0 + 500, 0), 2.0);
  assert.equal(Sync.performanceNow(1.5, true, t0, t0 + 500, 10), 2.05);
});

test('phone-ahead equation holds for +1000 ms on both start and mid-song clocks', () => {
  const lead = 1000;
  assert.equal(Sync.paPlayheadSec(5.0, lead, 0), 4.0);
  assert.equal(Sync.singerPlayheadSec(5.0) - Sync.paPlayheadSec(5.0, lead, 0), 1.0);
  // Voice with 300 ms WebRTC latency arrives at wall 5.3 s, when Host PA is at 4.3 s: 0.7 s ahead.
  const voiceAtPa = Sync.paPlayheadSec(5.3, lead, 0);
  assert.ok(5.0 > voiceAtPa);
});

test('Host PA playhead stays behind the singer performance clock while Singer Sync is positive', async () => {
  const PORT = 4900 + Math.floor(Math.random() * 80);
  const PIN = String(crypto.randomInt(100000, 999999));
  const STATE = path.join('/tmp', 'club-sync-' + PORT + '-' + process.pid + '.json');
  try { require('node:fs').unlinkSync(STATE); } catch (e) {}
  const srv = spawn(process.execPath, [path.join(__dirname, '../server.js')], {
    env: { ...process.env, PORT: String(PORT), HOST_PIN: PIN, CLUB_STATE_PATH: STATE },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const B = 'http://127.0.0.1:' + PORT;
  try {
    for (let i = 0; i < 120; i++) {
      try { const r = await fetch(B + '/healthz'); if (r.ok) break; } catch (e) {}
      await new Promise(r => setTimeout(r, 100));
    }
    const host = io(B + '/club', { transports: ['websocket'], forceNew: true });
    try {
      const auth = await new Promise(res => host.emit('host:auth', { pw: PIN }, res));
      assert.equal(auth.ok, 1, auth.error);
      const synced = await new Promise(res => host.emit('host:sync', { singerLeadMs: 400 }, res));
      assert.equal(synced.state.settings.singerLeadMs, 400);
      const played = await new Promise(res => host.emit('host:play', { on: true, playhead: 0 }, res));
      assert.equal(played.ok, 1, played.error);
      assert.equal(played.state.settings.singerLeadMs, 400);
      assert.ok(played.state.performancePlayhead >= 0);
      assert.equal(played.state.playhead, 0);
      await new Promise(r => setTimeout(r, 220));
      const mid = await new Promise(res => { host.once('state', res); host.emit('host:ticker', { text: 'sync-mid' }, () => {}); });
      assert.ok(mid.performancePlayhead >= 0.18, 'performance clock advances immediately, got ' + mid.performancePlayhead);
      assert.ok(mid.playhead <= 0.05, 'Host PA stays held during the delay window, got ' + mid.playhead);
      await new Promise(r => setTimeout(r, 280));
      const later = await new Promise(res => { host.once('state', res); host.emit('host:ticker', { text: 'sync-later' }, () => {}); });
      assert.ok(later.performancePlayhead >= 0.45, 'performance clock continues, got ' + later.performancePlayhead);
      assert.ok(later.playhead >= 0.05, 'Host PA starts after the Singer Sync delay, got ' + later.playhead);
      assert.ok(later.performancePlayhead - later.playhead >= 0.3, 'singer remains ahead of Host PA');
      const behind = await new Promise(res => host.emit('host:sync', { singerLeadMs: -200 }, res));
      assert.equal(behind.state.settings.singerLeadMs, -200);
      assert.ok(Math.abs(behind.state.performancePlayhead - behind.state.playhead) < 0.05);
      await new Promise(r => setTimeout(r, 700));
      const midSong = await new Promise(res => host.emit('host:sync', { singerLeadMs: 1000 }, res));
      assert.equal(midSong.state.settings.singerLeadMs, 1000);
      assert.ok(midSong.state.performancePlayhead >= 1.05, 'performance clock past 1s before +1000 ms check, got ' + midSong.state.performancePlayhead);
      assert.ok(Math.abs((midSong.state.performancePlayhead - midSong.state.playhead) - 1) < 0.08, 'mid-song +1000 ms keeps phone 1s ahead of Host PA');
    } finally {
      host.close();
    }
  } finally {
    srv.kill();
  }
});
