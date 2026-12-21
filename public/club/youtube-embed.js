'use strict';
(() => {
let apiReady = null;
function loadApi() {
  if (window.YT && YT.Player) return Promise.resolve();
  if (apiReady) return apiReady;
  apiReady = new Promise(resolve => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { if (typeof prev === 'function') prev(); resolve(); };
    if (![...document.scripts].some(s => /youtube.com\/iframe_api/.test(s.src))) {
      const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; document.head.appendChild(s);
    }
    const t = setInterval(() => { if (window.YT && YT.Player) { clearInterval(t); resolve(); } }, 50);
    setTimeout(() => { clearInterval(t); resolve(); }, 8000);
  });
  return apiReady;
}

function idFrom(s) {
  const m = String(s || '').match(/(?:v=|youtu\.be\/|embed\/|shorts\/)([\w-]{11})/) || String(s || '').match(/^([\w-]{11})$/);
  return m ? m[1] : null;
}

function wrapPlayer(player) {
  if (!player) return null;
  player.startSound = function () {
    try { if (player.unMute) player.unMute(); } catch (e) {}
    try { if (player.setVolume) player.setVolume(100); } catch (e) {}
    try { if (player.playVideo) player.playVideo(); } catch (e) {}
  };
  return player;
}

async function mount(el, videoId, opts) {
  if (!el || !videoId) return null;
  el.classList.remove('hidden');
  const muted = !!(opts && opts.muted);
  el.innerHTML = '<div class="ytFrame" id="' + (el.id || 'yt') + 'player"></div>';
  await loadApi();
  if (!(window.YT && YT.Player)) {
    const muteQ = muted ? '&mute=1' : '';
    el.innerHTML = '<iframe class="ytFrame" src="https://www.youtube.com/embed/' + encodeURIComponent(videoId) + '?playsinline=1&enablejsapi=1&rel=0' + muteQ + '" allow="autoplay; encrypted-media" allowfullscreen></iframe>';
    return wrapPlayer({ iframe: true, playVideo() {}, pauseVideo() {}, seekTo() {}, unMute() {}, mute() {}, setVolume() {} });
  }
  return new Promise(resolve => {
    const player = new YT.Player(el.querySelector('.ytFrame'), {
      height: (opts && opts.height) || '220',
      width: '100%',
      videoId,
      playerVars: { playsinline: 1, enablejsapi: 1, rel: 0, modestbranding: 1, controls: 1, origin: location.origin, mute: muted ? 1 : 0 },
      events: {
        onReady: () => {
          try { if (muted) player.mute(); else { player.unMute(); player.setVolume(100); } } catch (e) {}
          resolve(wrapPlayer(player));
        },
        onAutoplayBlocked: () => { if (opts && typeof opts.onAutoplayBlocked === 'function') opts.onAutoplayBlocked(); },
      },
    });
  });
}

window.KaraokeeYT = { loadApi, idFrom, mount };
})();
