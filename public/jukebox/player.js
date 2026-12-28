'use strict';
(function (root) {
  const SHORT_FADE_MS = 280;
  const PLAY_TIMEOUT_MS = 4000;

  function createPlayer(opts) {
    const audio = { A: opts.audioA, B: opts.audioB };
    const nowFn = typeof opts.now === 'function' ? opts.now : () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const raf = typeof opts.raf === 'function' ? opts.raf : (fn => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : setTimeout(() => fn(nowFn()), 16)));
    const caf = typeof opts.caf === 'function' ? opts.caf : (id => (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame(id) : clearTimeout(id)));
    const schedule = typeof opts.schedule === 'function' ? opts.schedule : (fn, ms) => setTimeout(fn, ms);
    const unschedule = typeof opts.unschedule === 'function' ? opts.unschedule : id => clearTimeout(id);
    const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : () => {};
    const onEnded = typeof opts.onEnded === 'function' ? opts.onEnded : () => {};
    const onNeedGesture = typeof opts.onNeedGesture === 'function' ? opts.onNeedGesture : () => {};
    const onError = typeof opts.onError === 'function' ? opts.onError : () => {};

    let active = 'A';
    let gen = 0;
    let fading = false;
    let fadeRaf = 0;
    let fadeTimer = 0;
    let primedQid = '';
    let volume = 0.85;
    let muted = false;
    let currentQid = '';

    function currentEl() { return audio[active]; }
    function otherEl() { return audio[active === 'A' ? 'B' : 'A']; }
    function targetVol() { return muted ? 0 : volume; }

    function clearFadeHandles() {
      if (fadeRaf) { caf(fadeRaf); fadeRaf = 0; }
      if (fadeTimer) { unschedule(fadeTimer); fadeTimer = 0; }
    }

    function haltDeck(el) {
      if (!el) return;
      try { el.pause(); } catch (e) {}
      try { el.volume = 0; } catch (e) {}
    }

    function unlockTransition() {
      fading = false;
      clearFadeHandles();
    }

    function applyIdleVolumes() {
      try { currentEl().volume = targetVol(); } catch (e) {}
      try { otherEl().volume = 0; } catch (e) {}
    }

    function playDeck(el) {
      if (!el) return Promise.resolve(false);
      let playResult;
      try { playResult = el.play(); } catch (e) { return Promise.resolve(false); }
      if (!playResult || typeof playResult.then !== 'function') return Promise.resolve(!el.paused);
      return new Promise(resolve => {
        let settled = false;
        const done = ok => { if (!settled) { settled = true; resolve(ok); } };
        const timer = schedule(() => done(!el.paused), PLAY_TIMEOUT_MS);
        playResult.then(() => { unschedule(timer); done(true); }, () => { unschedule(timer); done(false); });
      });
    }

    function loadTrack(el, track) {
      if (!el || !track) return;
      try { el.preload = 'none'; } catch (e) {}
      if (el.dataset.qid === track.qid && (el.src || (el.getAttribute && el.getAttribute('src')))) return;
      el.src = track.url;
      el.dataset.qid = track.qid;
    }

    function finishTransition(myGen, from, to) {
      if (myGen !== gen) return;
      haltDeck(from);
      try { to.volume = targetVol(); } catch (e) {}
      unlockTransition();
      primedQid = '';
      if (to.paused) {
        playDeck(to).then(ok => {
          if (myGen !== gen) return;
          if (!ok) onNeedGesture();
        });
      }
    }

    function startFade(myGen, from, to, fadeMs) {
      fading = true;
      const start = nowFn();
      const dur = Math.max(1, fadeMs);
      const step = tNow => {
        if (myGen !== gen) return;
        const t = Math.min(1, (tNow - start) / dur);
        try { from.volume = targetVol() * (1 - t); } catch (e) {}
        try { to.volume = targetVol() * t; } catch (e) {}
        if (t < 1) fadeRaf = raf(step);
        else finishTransition(myGen, from, to);
      };
      fadeRaf = raf(step);
      fadeTimer = schedule(() => finishTransition(myGen, from, to), dur + 80);
    }

    function interrupt() {
      gen += 1;
      unlockTransition();
      haltDeck(otherEl());
      applyIdleVolumes();
    }

    function setMix(st) {
      if (!st) return;
      if (typeof st.volume === 'number') volume = st.volume;
      muted = !!st.muted;
      if (!fading) applyIdleVolumes();
    }

    function prime(track) {
      if (!track || !track.url) return;
      const playing = currentEl();
      const dest = (!playing.paused && playing.dataset.qid && playing.dataset.qid !== track.qid) ? otherEl() : playing;
      loadTrack(dest, track);
      if (dest !== playing) dest.volume = 0;
      primedQid = track.qid;
      playDeck(dest);
    }

    function unlock() {
      playDeck(currentEl());
      playDeck(otherEl());
    }

    async function playTrack(track, options) {
      const fadeMs = options && options.fadeMs != null ? Number(options.fadeMs) : 0;
      if (!track) {
        interrupt();
        haltDeck(currentEl());
        haltDeck(otherEl());
        currentQid = '';
        primedQid = '';
        return;
      }
      const live = currentEl();
      if (live.dataset.qid === track.qid && !live.paused && !fading) {
        currentQid = track.qid;
        applyIdleVolumes();
        return;
      }
      if (fading && live.dataset.qid === track.qid) return;

      const myGen = ++gen;
      unlockTransition();
      currentQid = track.qid;

      const from = currentEl();
      const canFade = fadeMs > 0 && from && !from.paused && from.dataset.qid && from.dataset.qid !== track.qid && (from.src || (from.getAttribute && from.getAttribute('src')));
      if (canFade) {
        const to = otherEl();
        if (to.dataset.qid !== track.qid) haltDeck(to);
        loadTrack(to, track);
        if (to.paused) to.volume = 0;
        active = active === 'A' ? 'B' : 'A';
        const started = playDeck(to);
        startFade(myGen, from, to, fadeMs);
        const ok = await started;
        if (myGen !== gen) return;
        if (!ok) {
          finishTransition(myGen, from, to);
          onNeedGesture();
        }
        return;
      }

      haltDeck(otherEl());
      loadTrack(from, track);
      from.volume = targetVol();
      const ok = await playDeck(from);
      if (myGen !== gen) return;
      if (!ok) onNeedGesture();
    }

    function pauseAll() {
      interrupt();
      try { currentEl().pause(); } catch (e) {}
      try { otherEl().pause(); } catch (e) {}
    }

    function clear() {
      pauseAll();
      currentQid = '';
      primedQid = '';
      try { currentEl().removeAttribute('src'); } catch (e) {}
      try { otherEl().removeAttribute('src'); } catch (e) {}
      currentEl().dataset.qid = '';
      otherEl().dataset.qid = '';
    }

    function sync(st, options) {
      setMix(st);
      if (!st || !st.now) {
        clear();
        return Promise.resolve();
      }
      if (!st.playing) {
        pauseAll();
        return Promise.resolve();
      }
      const cut = !!(options && options.cut);
      const fadeMs = cut ? SHORT_FADE_MS : Math.max(0, Number(st.crossfade) || 0) * 1000;
      return playTrack(st.now, { fadeMs });
    }

    function bind(el) {
      el.addEventListener('ended', () => {
        if (el !== currentEl()) return;
        if (currentQid && el.dataset.qid && el.dataset.qid !== currentQid) return;
        onEnded();
      });
      el.addEventListener('timeupdate', () => {
        if (el !== currentEl()) return;
        if (currentQid && el.dataset.qid && el.dataset.qid !== currentQid) return;
        onProgress({ playhead: el.currentTime, duration: el.duration || 0 });
      });
      el.addEventListener('error', () => {
        if (el !== currentEl()) return;
        if (!el.src && !(el.getAttribute && el.getAttribute('src'))) return;
        interrupt();
        applyIdleVolumes();
        onError({ qid: currentQid || el.dataset.qid || '', src: el.src || '' });
      });
    }
    bind(audio.A);
    bind(audio.B);

    return {
      SHORT_FADE_MS,
      currentEl,
      otherEl,
      prime,
      unlock,
      playTrack,
      sync,
      pauseAll,
      clear,
      setMix,
      interrupt,
      isFading: () => fading,
      activeDeck: () => active,
      currentQid: () => currentQid,
      primedQid: () => primedQid,
    };
  }

  const api = { createPlayer, SHORT_FADE_MS };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.JukeboxPlayer = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
