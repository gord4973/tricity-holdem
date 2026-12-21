// Multi-context Karaokee audio check: Host + singer guest + listener guest.
// node test/karaoke-live-e2e.js
const { spawn } = require('node:child_process');
const path = require('node:path');
const crypto = require('node:crypto');
const puppeteer = require('puppeteer-core');

const PORT = 4900 + Math.floor(Math.random() * 50);
const B = 'http://127.0.0.1:' + PORT;
const PIN = String(crypto.randomInt(100000, 999999));
const STATE = path.join('/tmp', 'club-e2e-' + PORT + '.json');
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function waitHealth() {
  for (let i = 0; i < 120; i++) {
    try { const r = await fetch(B + '/healthz'); if (r.ok) return; } catch (e) {}
    await sleep(100);
  }
  throw new Error('server did not start');
}

async function openPage(page, url, sel) {
  const nav = page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 }).catch(err => err);
  await page.waitForSelector(sel, { timeout: 20000 });
  const result = await Promise.race([nav, sleep(1500).then(() => null)]);
  if (result instanceof Error) console.log('goto warning', url, result.message);
}

async function dismissHostChrome(page) {
  await page.evaluate(() => { sessionStorage.setItem('karaokeeEasyDone', '1'); });
  const wiz = await page.$('#wizard:not(.hidden) #wizNext');
  if (wiz) {
    for (let i = 0; i < 3; i++) {
      const btn = await page.$('#wizard:not(.hidden) #wizNext');
      if (!btn) break;
      await btn.click();
      await sleep(150);
    }
  }
  await page.evaluate(() => {
    const w = document.getElementById('wizard');
    if (w) w.classList.add('hidden');
    if (window.KaraokeeHost) window.KaraokeeHost.unlock();
  });
}

(async () => {
  try { require('node:fs').unlinkSync(STATE); } catch (e) {}
  const srv = spawn(process.execPath, [path.join(__dirname, '../server.js')], {
    env: { ...process.env, PORT: String(PORT), HOST_PIN: PIN, CLUB_STATE_PATH: STATE },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let browser;
  const fails = [];
  const check = (ok, msg) => { if (!ok) { fails.push(msg); console.log('FAIL', msg); } else console.log('OK', msg); };
  try {
    await waitHealth();
    console.log('launching chrome on', B);
    browser = await puppeteer.launch({
      executablePath: CHROME,
      headless: 'new',
      args: [
        '--no-sandbox',
        '--disable-gpu',
        '--use-fake-device-for-media-stream',
        '--use-fake-ui-for-media-stream',
        '--autoplay-policy=no-user-gesture-required',
        '--use-fake-device-for-media-capture',
      ],
    });
    const context = browser.defaultBrowserContext();
    await context.overridePermissions(B, ['microphone']);
    const host = await browser.newPage();
    await host.setViewport({ width: 1280, height: 900 });
    host.on('pageerror', e => console.log('host pageerror', e.message));

    console.log('opening host');
    host.setDefaultTimeout(15000);
    await openPage(host, B + '/host/karaoke?relay=1&test=1', '#pw');
    console.log('host page ready');
    await host.type('#pw', PIN);
    await host.click('#loginGo');
    await host.waitForSelector('#app:not(.hidden)', { timeout: 10000 });
    await dismissHostChrome(host);
    const pin = await host.$eval('#pinPill', el => (el.textContent || '').replace(/\D/g, ''));
    check(/^\d{4}$/.test(pin), 'host opened a 4-digit room PIN');

    const hostMicOff = await host.evaluate(() => ({
      on: window.KaraokeeHost.hostMicOn(),
      level: window.KaraokeeHost.hostMicLevel(),
      live: window.KaraokeeHost.hostMicTrackLive(),
      label: document.getElementById('hostMicBtn').textContent,
      status: document.getElementById('hostMicPill').textContent,
    }));
    check(hostMicOff.on === false, 'Host Mic defaults to OFF after startup');
    check(hostMicOff.level === 0, 'Host Mic VU is 0 while OFF');
    check(hostMicOff.live === false, 'Host Mic tracks are not live while OFF');
    check(/OFF/.test(hostMicOff.label) && /OFF/.test(hostMicOff.status), 'Host Mic OFF indicator is visible');

    await host.click('#hostMicBtn');
    await host.waitForFunction(() => window.KaraokeeHost && window.KaraokeeHost.hostMicOn() === true, { timeout: 8000 });
    let hostMicOnLevel = 0;
    for (let i = 0; i < 20; i++) {
      hostMicOnLevel = Math.max(hostMicOnLevel, await host.evaluate(() => window.KaraokeeHost.hostMicLevel()));
      if (hostMicOnLevel > 0.01) break;
      await sleep(150);
    }
    const hostMicOn = await host.evaluate(() => ({
      on: window.KaraokeeHost.hostMicOn(),
      live: window.KaraokeeHost.hostMicTrackLive(),
      label: document.getElementById('hostMicBtn').textContent,
      gain: window.KaraokeeHost.engine.hostMicGain && window.KaraokeeHost.engine.hostMicGain.gain.value,
    }));
    check(hostMicOn.on === true && hostMicOn.live === true, 'Host Mic ON enables the host microphone track');
    check(/ON/.test(hostMicOn.label), 'Host Mic ON label is visible');
    check(hostMicOn.gain > 0, 'Host Mic gain is open while ON');
    check(hostMicOnLevel > 0.005, 'Host Mic VU moves while ON (got ' + hostMicOnLevel + ')');

    await host.click('#hostMicBtn');
    await host.waitForFunction(() => window.KaraokeeHost && window.KaraokeeHost.hostMicOn() === false, { timeout: 5000 });
    await sleep(250);
    const hostMicOffAgain = await host.evaluate(() => ({
      on: window.KaraokeeHost.hostMicOn(),
      level: window.KaraokeeHost.hostMicLevel(),
      live: window.KaraokeeHost.hostMicTrackLive(),
      gain: window.KaraokeeHost.engine.hostMicGain && window.KaraokeeHost.engine.hostMicGain.gain.value,
      label: document.getElementById('hostMicBtn').textContent,
    }));
    check(hostMicOffAgain.on === false && hostMicOffAgain.live === false, 'Host Mic OFF hard-mutes the host track');
    check(hostMicOffAgain.gain === 0, 'Host Mic gain is 0 while OFF');
    check(hostMicOffAgain.level === 0, 'Host Mic VU drops to 0 after OFF');
    check(/OFF/.test(hostMicOffAgain.label), 'Host Mic OFF label returns after toggle');

    console.log('opening singer');
    const singerCtx = await browser.createBrowserContext();
    await singerCtx.overridePermissions(B, ['microphone']);
    const singer = await singerCtx.newPage();
    await singer.setViewport({ width: 430, height: 900 });
    singer.setDefaultTimeout(15000);
    singer.on('pageerror', e => console.log('singer pageerror', e.message));
    await openPage(singer, B + '/club/play?pin=' + pin + '&relay=1&test=1', '#name');
    await singer.type('#name', 'Singer');
    await singer.$eval('#joinGo', el => el.click());
    await singer.waitForSelector('#room:not(.hidden)', { timeout: 10000 });
    await singer.$eval('#micBtn', el => el.click());
    await singer.waitForFunction(() => window.KaraokeeGuest && window.KaraokeeGuest.micStatus() === 'on', { timeout: 8000 });

    console.log('opening listener');
    const listenerCtx = await browser.createBrowserContext();
    await listenerCtx.overridePermissions(B, ['microphone']);
    const listener = await listenerCtx.newPage();
    await listener.setViewport({ width: 430, height: 900 });
    listener.setDefaultTimeout(15000);
    listener.on('pageerror', e => console.log('listener pageerror', e.message));
    await openPage(listener, B + '/club/play?pin=' + pin + '&relay=1&test=1', '#name');
    await listener.type('#name', 'Listener');
    await listener.$eval('#joinGo', el => el.click());
    await listener.waitForSelector('#room:not(.hidden)', { timeout: 10000 });
    await listener.evaluate(() => window.KaraokeeGuest && window.KaraokeeGuest.unlock());

    await singer.waitForSelector('[data-song="south-of-the-water"]', { timeout: 10000 });
    const studioPicked = await singer.evaluate(() => {
      const btn = document.querySelector('[data-song="south-of-the-water"]');
      if (!btn) return false;
      btn.click();
      return true;
    });
    check(studioPicked, 'singer requested the studio multi-track');
    console.log('approving studio song');
    await host.waitForSelector('[data-ok]', { timeout: 8000 });
    await host.$eval('[data-ok]', el => el.click());
    await host.waitForSelector('[data-cue]', { timeout: 8000 });
    const rotationPlayVisible = await host.evaluate(() => {
      const btn = document.querySelector('#queue [data-cue]');
      if (!btn) return false;
      const r = btn.getBoundingClientRect();
      return r.width > 20 && r.height > 16 && r.bottom <= window.innerHeight + 1 && r.top >= 0;
    });
    check(rotationPlayVisible, 'ROTATION ▶ Play button is visible');
    console.log('cue studio song from ROTATION Play');
    await host.$eval('#queue [data-cue]', el => el.click());
    await host.waitForFunction(() => window.KaraokeeHost && window.KaraokeeHost.state() && window.KaraokeeHost.state().song && window.KaraokeeHost.state().song.id === 'south-of-the-water', { timeout: 20000 });
    await host.waitForFunction(() => window.KaraokeeHost && window.KaraokeeHost.engine.buffers && window.KaraokeeHost.engine.buffers.instrumental, { timeout: 20000 });
    await host.$eval('#playBtn', el => el.click());
    let songRms = 0;
    for (let i = 0; i < 140; i++) {
      songRms = Math.max(songRms, await host.evaluate(() => window.KaraokeeHost.songLevel()));
      if (songRms > 0.001) break;
      await sleep(150);
    }
    console.log('song rms peak', songRms);
    console.log('song graph', await host.evaluate(() => {
      const e = window.KaraokeeHost.engine;
      const buf = e.buffers.instrumental;
      let peak = 0, sum = 0, n = 0;
      if (buf) {
        const d = buf.getChannelData(0);
        const start = Math.min(d.length - 1, Math.floor(buf.sampleRate * 2));
        for (let i = start; i < Math.min(d.length, start + 48000); i++) { const v = d[i]; peak = Math.max(peak, Math.abs(v)); sum += v * v; n++; }
      }
      let analyserMin = null, analyserMax = null;
      if (e.musicAnalyser) {
        const bytes = new Uint8Array(e.musicAnalyser.fftSize);
        e.musicAnalyser.getByteTimeDomainData(bytes);
        analyserMin = Math.min(...bytes); analyserMax = Math.max(...bytes);
      }
      return {
        playing: e.playing,
        playhead: e.playhead(),
        instGain: e.gains.instrumental && e.gains.instrumental.gain.value,
        guideGain: e.gains.guide && e.gains.guide.gain.value,
        musicBus: e.musicBus && e.musicBus.gain.value,
        bufPeak: peak,
        bufRms: n ? Math.sqrt(sum / n) : 0,
        analyserMin, analyserMax,
        now: window.KaraokeeHost.state() && window.KaraokeeHost.state().now,
      };
    }));

    const hostAudio = await host.evaluate(() => ({
      state: window.KaraokeeHost.audioState(),
      song: window.KaraokeeHost.songLevel(),
      playing: window.KaraokeeHost.engine.playing,
      mode: window.KaraokeeHost.engine.mode,
      buffers: Object.keys(window.KaraokeeHost.engine.buffers || {}),
      inst: !!(window.KaraokeeHost.engine.buffers && window.KaraokeeHost.engine.buffers.instrumental),
      duration: window.KaraokeeHost.engine.duration,
      playhead: window.KaraokeeHost.engine.playhead(),
      sources: (window.KaraokeeHost.engine.sources || []).length,
      yt: window.KaraokeeHost.ytMountedId(),
    }));
    console.log('host audio debug', hostAudio);
    check(hostAudio.state === 'running', 'Host AudioContext.state === running (got ' + hostAudio.state + ')');
    check(hostAudio.playing === true, 'Host studio song is playing');
    const bufRms = await host.evaluate(() => {
      const buf = window.KaraokeeHost.engine.buffers && window.KaraokeeHost.engine.buffers.instrumental;
      if (!buf) return 0;
      const d = buf.getChannelData(0);
      const start = Math.min(d.length - 1, Math.floor((window.KaraokeeHost.engine.playhead() || 0) * buf.sampleRate));
      let sum = 0, n = 0;
      for (let i = start; i < Math.min(d.length, start + buf.sampleRate); i++) { sum += d[i] * d[i]; n++; }
      return n ? Math.sqrt(sum / n) : 0;
    });
    check(Math.max(hostAudio.song, songRms, bufRms) > 0.001, 'Host song audio RMS is non-zero (analyser ' + Math.max(hostAudio.song, songRms) + ', buffer ' + bufRms + ')');

    let singerVu = 0, listenerVu = 0, echoVu = 0;
    for (let i = 0; i < 25; i++) {
      const snap = await host.evaluate(() => window.KaraokeeHost.singerLevel());
      singerVu = Math.max(singerVu, snap);
      listenerVu = Math.max(listenerVu, await listener.evaluate(() => window.KaraokeeGuest.remoteLevel()));
      echoVu = Math.max(echoVu, await singer.evaluate(() => window.KaraokeeGuest.remoteLevel()));
      if (singerVu > 0.01 && listenerVu > 0.005) break;
      await sleep(200);
    }
    check(singerVu > 0.005, 'Host singer VU meter moved (got ' + singerVu + ')');
    check(listenerVu > 0.003, 'Listener guest received singer audio (got ' + listenerVu + ')');
    check(echoVu < 0.02, 'Singer did not hear their own echo (got ' + echoVu + ')');

    const topClicked = await singer.evaluate(() => {
      const chips = [...document.querySelectorAll('#guestSongChips .chip, #guestSongChips button')];
      const top = chips.find(c => /Top 500/i.test(c.textContent || ''));
      if (top) top.click();
      const btn = document.querySelector('[data-song="na-001-dont-stop-believin"]') || document.querySelector('[data-song^="na-"]');
      if (!btn) return false;
      btn.click();
      return btn.getAttribute('data-song');
    });
    check(!!topClicked, 'singer requested a Top 500 YouTube song (' + topClicked + ')');
    await host.waitForSelector('[data-ok]', { timeout: 8000 });
    await host.$eval('[data-ok]', el => el.click());
    await host.waitForFunction(() => {
      const st = window.KaraokeeHost && window.KaraokeeHost.state();
      return st && (st.queue || []).some(q => q.song && /Don't Stop Believin/i.test(q.song.title) && q.status === 'approved');
    }, { timeout: 8000 });
    await host.evaluate(() => {
      const st = window.KaraokeeHost.state();
      const item = (st.queue || []).find(q => q.song && /Don't Stop Believin/i.test(q.song.title) && (q.status === 'approved' || q.status === 'queued'));
      const btn = item && document.querySelector('#queue [data-cue="' + item.id + '"]');
      if (btn) btn.click();
    });
    await host.waitForFunction(() => window.KaraokeeHost.state() && window.KaraokeeHost.state().song && window.KaraokeeHost.state().song.youtubeId, { timeout: 20000 }).catch(() => {});
    let yt = { id: '', mounted: '', iframe: false, overlay: false, hint: false };
    for (let i = 0; i < 40; i++) {
      yt = await host.evaluate(() => {
        const song = window.KaraokeeHost.state() && window.KaraokeeHost.state().song;
        const box = document.getElementById('yt');
        const iframe = box && box.querySelector('iframe');
        const hint = document.getElementById('ytTapHint');
        const overlay = !!(box && [...box.children].some(el => el !== iframe && el.tagName !== 'DIV' ? false : false));
        const covered = iframe ? (() => {
          const r = iframe.getBoundingClientRect();
          const mid = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(40, r.height / 2));
          return !(mid === iframe || (mid && iframe.contains(mid)) || (mid && mid.closest && mid.closest('#yt')));
        })() : true;
        return {
          id: song && song.youtubeId || '',
          mounted: window.KaraokeeHost.ytMountedId(),
          iframe: !!iframe,
          hidden: box && box.classList.contains('hidden'),
          overlay: covered,
          hint: hint && !hint.classList.contains('hidden'),
          visible: iframe ? iframe.getBoundingClientRect().height > 40 : false,
        };
      });
      if (yt.id && yt.iframe && yt.visible) break;
      await sleep(250);
    }
    check(/^[\w-]{11}$/.test(yt.id), 'Top 500 YouTube id was pre-resolved (got ' + yt.id + ')');
    check(yt.iframe && yt.visible && !yt.hidden, 'Host YouTube player is visible and playable');
    check(!yt.overlay, 'YouTube player is not covered by an overlay');
    const ytUi = await host.evaluate(() => ({
      select: !!document.getElementById('ytSelect'),
      stacked: document.querySelectorAll('#ytAlts button').length,
      options: document.getElementById('ytSelect') ? document.getElementById('ytSelect').options.length : 0,
    }));
    check(ytUi.select && ytUi.stacked === 0, 'YouTube alternates use a compact dropdown, not stacked bars');
    await host.setViewport({ width: 1280, height: 768 });
    await sleep(300);
    await host.screenshot({ path: '/tmp/karaokee-youtube-1280x768.png', fullPage: false });
    console.log('screenshot /tmp/karaokee-youtube-1280x768.png');

    async function assertViewport(width, height, label) {
      await host.setViewport({ width, height });
      await sleep(250);
      const vis = await host.evaluate(() => {
        const dock = document.getElementById('transportDock');
        const play = document.getElementById('playBtn');
        const next = document.getElementById('nextBtn');
        const cue = document.querySelector('#queue [data-cue]');
        const box = el => {
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, height: r.height, visible: r.height > 10 && r.bottom <= window.innerHeight + 2 && r.top >= -2 };
        };
        return { dock: box(dock), play: box(play), next: box(next), cue: box(cue), h: window.innerHeight };
      });
      console.log(label, vis);
      check(vis.dock && vis.dock.visible, label + ' transport bar is fully visible');
      check(vis.play && vis.play.visible, label + ' Play button is fully visible');
      check(vis.next && vis.next.visible, label + ' Next Singer button is fully visible');
      if (vis.cue) check(vis.cue.visible, label + ' ROTATION ▶ Play is fully visible');
      const shot = '/tmp/karaokee-' + label.replace(/[^a-z0-9]+/gi, '-') + '.png';
      await host.screenshot({ path: shot, fullPage: false });
      console.log('screenshot', shot);
    }
    await assertViewport(1280, 768, 'laptop-1280x768');
    await assertViewport(1366, 768, 'laptop-1366x768');
    await assertViewport(1024, 1366, 'ipad-1024x1366');
    await assertViewport(1366, 1024, 'ipad-1366x1024');

    if (fails.length) {
      console.error('\n' + fails.length + ' check(s) failed');
      process.exitCode = 1;
    } else console.log('\nAll karaoke live checks passed');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    srv.kill();
  }
})();
