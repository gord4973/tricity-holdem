'use strict';
// Add-to-Home-Screen pop-up for the Team Quiz host and player apps (same pattern as the other casino games).
window.TQInstall = (() => {
  const isHost = /^\/host\/(team)?quiz\/?$/.test(location.pathname), V = (document.querySelector('meta[name=tq-v]') || {}).content || '1';
  const icon = '/icon-teamquiz-' + (isHost ? 'host' : 'player') + '-512.png?v=' + V, file = 'teamquiz-' + (isHost ? 'host' : 'player') + '-icon.png';
  const href = location.origin + (isHost ? '/host/quiz' : '/quiz/join'), title = isHost ? 'Team Quiz Host' : 'Tricity Team Quiz', KEY = 'teamquiz-a2hs-dismissed-' + (isHost ? 'host' : 'player');
  let deferred = null;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; const b = document.getElementById('a2hsGo'); if (b) b.hidden = false; });
  addEventListener('appinstalled', () => { deferred = null; remember(); close(false); });
  const standalone = () => matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true;
  const iOS = () => /iP(ad|hone|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const dismissed = () => { try { return !!localStorage.getItem(KEY); } catch (e) { return false; } };
  const remember = () => { try { localStorage.setItem(KEY, String(Date.now())); } catch (e) {} };
  const onStart = () => { const el = document.getElementById(isHost ? 'login' : 'joinS'); return !!(el && !el.classList.contains('hidden')); };
  function steps() { if (iOS()) return /CriOS/.test(navigator.userAgent) ? '<ol><li>Tap the <b>⋮</b> menu in the top right.</li><li>Tap <b>Share</b> ⬆︎.</li><li>Tap <b>Add to Home Screen</b>, then <b>Add</b>.</li></ol>' : '<ol><li>Tap the <b>Share</b> button ⬆︎.</li><li>Scroll and tap <b>Add to Home Screen</b>.</li><li>Tap <b>Add</b>.</li></ol>';
    return '<ol><li>Tap the <b>⋮</b> menu in Chrome.</li><li>Tap <b>Add to Home screen</b> or <b>Install app</b>.</li><li>Tap <b>Add</b> or <b>Install</b>.</li></ol>'; }
  function close(persist) { const m = document.getElementById('a2hsModal'); if (m) m.remove(); if (persist !== false) remember(); }
  async function install() { if (!deferred) return; const ev = deferred; deferred = null; ev.prompt(); try { await ev.userChoice; } catch (e) {} remember(); close(false); }
  function copyLink() { const n = document.getElementById('a2hsNote'); const done = () => n && (n.textContent = 'Link copied');
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(href).then(done).catch(() => n && (n.textContent = href)); else if (n) n.textContent = href; }
  async function downloadIcon() { try { const r = await fetch(icon); const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = file; document.body.appendChild(a); a.click(); a.remove(); } catch (e) { window.open(icon, '_blank'); } }
  function open(o) { if (standalone()) return; if (o && o.auto && (dismissed() || !onStart())) return; close(false);
    const m = document.createElement('div'); m.id = 'a2hsModal'; m.className = 'tqModal'; m.onclick = e => { if (e.target === m) close(); };
    m.innerHTML = '<div class=card style="width:min(420px,94vw);text-align:center"><div class=osw style="font-size:22px;color:#ffd75a">📲 Get the ' + title + ' app</div><p style="opacity:.85;margin:8px 0 12px">Opens straight onto the ' + (isHost ? 'quiz host screen' : 'quiz join screen') + '.</p>' +
      '<img src="' + icon + '" alt="" width=120 height=120 style="border-radius:26px;box-shadow:0 6px 20px #000a">' +
      '<button id=a2hsGo class=btn style="width:100%;margin-top:14px"' + (deferred ? '' : ' hidden') + ' onclick="TQInstall.install()">📲 Add to Home Screen</button>' +
      '<div style="text-align:left;background:#0006;border-radius:12px;padding:4px 12px;margin-top:12px">' + steps() + '</div>' +
      '<div style="display:flex;gap:8px;margin-top:10px"><button class="btn ghost" style="flex:1;font-size:15px" onclick="TQInstall.downloadIcon()">⬇️ Download icon</button><button class="btn ghost" style="flex:1;font-size:15px" onclick="TQInstall.copyLink()">📋 Copy link</button></div>' +
      '<div id=a2hsNote style="min-height:1.2em;margin-top:8px;color:#7dffa6;font-size:14px"></div><button class="btn ghost" style="width:100%;margin-top:6px" onclick="TQInstall.close()">Close</button></div>';
    document.body.appendChild(m); }
  function sync() { document.querySelectorAll('.a2hsBtn').forEach(el => el.classList.toggle('hidden', standalone())); }
  addEventListener('load', () => { sync(); setTimeout(() => open({ auto: true }), 900); });
  return { open, close, install, copyLink, downloadIcon };
})();
