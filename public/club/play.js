'use strict';
(() => {
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sock = io('/club');
const pathPin = (location.pathname.match(/\/k\/(\d{4})/) || [])[1] || new URLSearchParams(location.search).get('pin') || '';
if (pathPin) $('pin').value = pathPin;
let token = localStorage.getItem('karaokeeToken') || '';
let st = null, me = null, catalog = [], lrc = [], offset = 0;

function emit(ev, o) { return new Promise(res => sock.emit(ev, o || {}, r => res(r || {}))); }

async function join() {
  const pin = $('pin').value.replace(/\D/g, '').slice(0, 4);
  const name = $('name').value.trim();
  const r = await emit('guest:join', { pin, name, token });
  if (r.error) {
    $('joinErr').textContent = r.error;
    if (r.code === 'readmit') $('joinErr').textContent = r.error;
    return;
  }
  token = r.token; me = r.id; localStorage.setItem('karaokeeToken', token); localStorage.setItem('karaokeePin', pin); localStorage.setItem('karaokeeName', r.name);
  st = r.state; $('join').classList.add('hidden'); $('room').classList.remove('hidden');
  $('status').textContent = 'PIN ' + pin;
  render();
}
async function rejoin() {
  const pin = localStorage.getItem('karaokeePin') || $('pin').value;
  if (!token || !pin) return;
  const r = await emit('guest:join', { pin, token, name: localStorage.getItem('karaokeeName') || '' });
  if (!r.error) { st = r.state; me = r.id; $('join').classList.add('hidden'); $('room').classList.remove('hidden'); render(); }
}

function render() {
  if (!st) return;
  const song = st.song;
  $('now').textContent = st.now ? (st.now.name + ' · ' + st.now.song.title) : (song ? song.title : 'Waiting for the host');
  $('rtc').textContent = st.webrtc ? 'Cloudflare Realtime is configured. In-room guests stay on lyrics unless the host opens singalong.' : 'In-room synced lyrics + local audio. Live cloud audio badge: fallback until CLOUDFLARE_APP_ID and CLOUDFLARE_APP_TOKEN are set.';
  const mine = (st.queue || []).filter(q => q.guestId === me && !['done', 'rejected', 'skipped'].includes(q.status));
  $('mine').textContent = mine.length ? ('Your requests: ' + mine.map(q => q.song.title + ' (' + q.status + ')').join(', ')) : 'No songs requested yet.';
  paint();
}
function paint() {
  if (!st) return;
  const t = ((st._base || st.playhead || 0) + (st.playing ? (Date.now() - (st._rx || Date.now())) / 1000 : 0)) + offset / 1000 + ((st.settings && st.settings.lyricsOffset) || 0) / 1000;
  const L = lineAt(lrc, t);
  $('lyrics').innerHTML = '<div class=cur>' + esc(L.cur ? L.cur.text : '') + '</div><div class=next>' + esc(L.next ? L.next.text : '') + '</div>';
}
async function loadLyrics(song) {
  lrc = [];
  if (song && song.lrc && String(song.lrc).startsWith('/')) { try { lrc = parseLrc(await (await fetch(song.lrc)).text()); } catch (e) {} }
}

$('joinGo').onclick = join;
$('pin').addEventListener('input', () => { $('pin').value = $('pin').value.replace(/\D/g, '').slice(0, 4); });
$('lat').oninput = () => { offset = +$('lat').value; $('latV').textContent = offset; };
$('listen').onchange = () => { $('rtc').textContent = $('listen').checked ? 'Remote listen is on. Keep the phone away from the host speakers.' : 'Speaker muted for in-room lyrics.'; };
$('songs').onclick = async e => {
  const b = e.target.closest('[data-song]'); if (!b) return;
  const song = catalog.find(s => s.id === b.dataset.song); if (!song) return;
  const r = await emit('guest:request', { song });
  if (r.error) $('mine').textContent = r.error;
};

sock.on('state', async s => {
  const prev = st && st.song && st.song.id;
  st = s; st._rx = Date.now(); st._base = s.playhead || 0;
  if (s.song && s.song.id !== prev) await loadLyrics(s.song);
  if (!$('room').classList.contains('hidden')) render();
});
sock.on('kicked', m => { $('join').classList.remove('hidden'); $('room').classList.add('hidden'); $('joinErr').textContent = (m && m.msg) || 'Removed'; });
sock.on('readmitted', () => rejoin());
sock.on('connect', () => rejoin());

document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') rejoin(); });
addEventListener('pageshow', () => rejoin());
addEventListener('online', () => rejoin());
setInterval(() => { if (token) rejoin(); paint(); }, 8000);
setInterval(paint, 150);

fetch('/api/club/catalog').then(r => r.json()).then(j => {
  catalog = j.songs || [];
  $('songs').innerHTML = catalog.map(s => '<button type=button class=ghost data-song="' + esc(s.id) + '" style="width:100%;margin:4px 0;justify-content:flex-start">' + esc(s.title) + (s.duet ? ' · Duet' : '') + '</button>').join('');
});
if (localStorage.getItem('karaokeeName')) $('name').value = localStorage.getItem('karaokeeName');
if (pathPin || token) rejoin();
})();
