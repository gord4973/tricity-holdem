'use strict';
// Shared idle logout for every app screen. Timeout lives here only.
// Use = touch, click, key, scroll. Socket traffic, polling and animation do not count.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.IdleLogout = api;
  if (root && root.document) api.boot(root);
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  const DEFAULT_IDLE_MS = 30 * 60 * 1000;
  const DEFAULT_WARN_MS = 60 * 1000;
  const TAB_KEY = 'idleLogoutTabs';
  const ACT_KEY = 'idleLogoutActivity';
  const HOST_SESSION_KEYS = ['holdemPw', 'clubPw', 'jukeboxPw'];
  const IDLE_STAGES = { lobby: 1, gameover: 1, ended: 1, idle: 1 };

  function isAutoAction(action) {
    return /\((away|time)\)\s*$/i.test(String(action || ''));
  }

  function humanPlayFingerprint(st) {
    if (!st || !Array.isArray(st.players)) return '';
    return st.players.filter(p => p && !p.bot).map(p => {
      const action = isAutoAction(p.lastAction) ? '' : String(p.lastAction || '');
      const bets = p.bets != null ? JSON.stringify(p.bets) : (p.bet != null ? JSON.stringify(p.bet) : '');
      return [p.id || '', action, bets, p.ready ? 1 : 0].join(':');
    }).join('|');
  }

  function isLiveTable(st) {
    if (!st || st.paused || st.ended) return false;
    if (!st.stage || IDLE_STAGES[st.stage]) return false;
    return Array.isArray(st.players);
  }

  function readTimeouts(search, fallbackIdle, fallbackWarn) {
    const q = new URLSearchParams(search || '');
    const idleMs = Math.max(500, +q.get('idleMs') || fallbackIdle || DEFAULT_IDLE_MS);
    const warnDefault = Math.min(fallbackWarn || DEFAULT_WARN_MS, Math.max(250, Math.floor(idleMs / 2)));
    const warnMs = Math.max(250, Math.min(idleMs - 100, +q.get('idleWarnMs') || warnDefault));
    return { idleMs, warnMs };
  }

  function parseTabs(raw) {
    try { const o = JSON.parse(raw || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; }
  }

  function otherTabActive(tabs, tabId, now, idleMs) {
    const cutoff = now - idleMs;
    for (const id of Object.keys(tabs || {})) {
      if (id === tabId) continue;
      const t = tabs[id];
      if (!t) continue;
      if (t.busy) return true;
      if ((t.t || 0) > cutoff) return true;
    }
    return false;
  }

  function pruneTabs(tabs, now, idleMs) {
    const keep = {};
    const cutoff = now - idleMs * 2;
    for (const id of Object.keys(tabs || {})) {
      const t = tabs[id];
      if (t && ((t.at || t.t || 0) > cutoff)) keep[id] = t;
    }
    return keep;
  }

  function navigationType(perf) {
    try {
      const nav = perf && perf.getEntriesByType && perf.getEntriesByType('navigation')[0];
      if (nav && nav.type) return nav.type;
      if (perf && perf.navigation) return ['navigate', 'reload', 'back_forward'][perf.navigation.type] || 'navigate';
    } catch (e) {}
    return 'navigate';
  }

  // A normal link or entrance tap starts a fresh 30 minutes. Reload / back-forward
  // of the same screen keeps the saved clock so sleep restore still logs out.
  function resolveInitialActivity(opts) {
    const now = opts.now;
    const saved = opts.saved || {};
    const navType = opts.navType || 'navigate';
    const path = opts.path || '';
    const restore = (navType === 'reload' || navType === 'back_forward')
      && saved.lastActivity
      && (!saved.path || saved.path === path);
    if (restore) return { lastActivity: saved.lastActivity, lastBusyEnded: saved.lastBusyEnded || 0, restored: true };
    return { lastActivity: now, lastBusyEnded: 0, restored: false };
  }

  function anySocketConnected(sockets) {
    return !!(sockets && sockets.some(s => s && s.connected));
  }

  function createIdleSession(opts) {
    const idleMs = opts.idleMs || DEFAULT_IDLE_MS;
    const warnMs = opts.warnMs || DEFAULT_WARN_MS;
    const nowFn = opts.now || (() => Date.now());
    let lastActivity = opts.initialActivity != null ? opts.initialActivity : nowFn();
    let lastBusyEnded = opts.initialBusyEnded || 0;
    let wasBusy = false;
    let warning = false;
    let loggedOut = false;

    function idleSince() { return Math.max(lastActivity, lastBusyEnded); }

    function persist() {
      if (opts.persist) opts.persist({ lastActivity, lastBusyEnded });
    }

    function publish(busy) {
      if (opts.publishTab) opts.publishTab({ t: lastActivity, busy: !!busy, at: nowFn() });
    }

    function noteActivity() {
      if (loggedOut) return;
      lastActivity = nowFn();
      if (warning) {
        warning = false;
        if (opts.onHideWarn) opts.onHideWarn();
      }
      persist();
      publish(false);
    }

    function tick() {
      if (loggedOut) return 'out';
      const t = nowFn();
      const busy = !!(opts.isBusy && opts.isBusy());
      if (busy) {
        wasBusy = true;
        if (warning) {
          warning = false;
          if (opts.onHideWarn) opts.onHideWarn();
        }
        publish(true);
        return 'busy';
      }
      if (wasBusy) {
        wasBusy = false;
        lastBusyEnded = t;
        persist();
      }
      const elapsed = t - idleSince();
      if (elapsed >= idleMs) {
        loggedOut = true;
        const other = opts.otherTabActive ? !!opts.otherTabActive() : false;
        if (opts.onLogout) opts.onLogout({ otherTabActive: other, elapsed });
        return 'logout';
      }
      if (elapsed >= idleMs - warnMs) {
        warning = true;
        if (opts.onWarn) opts.onWarn(Math.max(0, idleMs - elapsed));
        publish(false);
        return 'warn';
      }
      if (warning) {
        warning = false;
        if (opts.onHideWarn) opts.onHideWarn();
      }
      publish(false);
      return 'ok';
    }

    return {
      noteActivity,
      tick,
      wake: tick,
      stay: noteActivity,
      idleSince,
      get lastActivity() { return lastActivity; },
      get lastBusyEnded() { return lastBusyEnded; },
      get warning() { return warning; },
      get loggedOut() { return loggedOut; },
    };
  }

  function mediaPlaying(doc) {
    if (!doc || !doc.querySelectorAll) return false;
    return [...doc.querySelectorAll('audio,video')].some(el => el && !el.paused && !el.ended);
  }

  function djMixPlaying(doc) {
    if (!doc || !doc.querySelector) return false;
    return !!(doc.querySelector('[data-testid="play-a"].on, [data-testid="play-b"].on, button.play.on'));
  }

  function slotBusy(win) {
    try { if (win && win.G && win.G.busy) return true; } catch (e) {}
    return false;
  }

  function hookIoEarly(win) {
    if (win.__idleIoHook) return win.__idleIoHook;
    const sockets = [];
    const states = [];
    let lastHumanPlayAt = 0;
    let lastHumanPrint = '';
    let quizLiveAt = 0;
    let quizOpen = false;

    function noteSocketState(st) {
      if (!st || typeof st !== 'object') return;
      states.push(st);
      if (states.length > 8) states.shift();
      if (isLiveTable(st)) {
        const fp = humanPlayFingerprint(st);
        if (fp && lastHumanPrint && fp !== lastHumanPrint) lastHumanPlayAt = Date.now();
        if (fp) lastHumanPrint = fp;
      } else if (st.stage && IDLE_STAGES[st.stage]) {
        lastHumanPrint = '';
      }
    }

    function wrapSocket(sock) {
      if (!sock || sock.__idleTracked) return sock;
      sock.__idleTracked = true;
      sockets.push(sock);
      const on = sock.on && sock.on.bind(sock);
      if (on) {
        on('state', noteSocketState);
        on('tick', m => { if (m && typeof m === 'object') noteSocketState({ ...(states[states.length - 1] || {}), ...m }); });
        on('question', () => { quizOpen = true; quizLiveAt = Date.now(); });
        on('answered', () => { quizOpen = true; quizLiveAt = Date.now(); });
        on('reveal', () => { quizOpen = true; quizLiveAt = Date.now(); });
        on('end', () => { quizOpen = false; });
        on('hostgone', () => { quizOpen = false; });
      }
      return sock;
    }

    function hookIo() {
      const current = win.io;
      if (typeof current !== 'function' || current.__idleHooked) return;
      function wrapped() { return wrapSocket(current.apply(this, arguments)); }
      for (const k of Object.keys(current)) wrapped[k] = current[k];
      wrapped.__idleHooked = true;
      wrapped.prototype = current.prototype;
      win.io = wrapped;
    }

    try {
      let held = win.io;
      Object.defineProperty(win, 'io', {
        configurable: true,
        enumerable: true,
        get() { return held; },
        set(v) { held = v; hookIo(); },
      });
      if (held) hookIo();
    } catch (e) {
      hookIo();
      win.setInterval(hookIo, 50);
    }

    win.__idleIoHook = {
      sockets, states,
      latestState() { return states.length ? states[states.length - 1] : null; },
      get lastHumanPlayAt() { return lastHumanPlayAt; },
      get quizOpen() { return quizOpen; },
      get quizLiveAt() { return quizLiveAt; },
    };
    return win.__idleIoHook;
  }

  function boot(win) {
    const doc = win.document;
    if (!doc) return;
    hookIoEarly(win);
    const start = () => startBrowser(win);
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start);
    else start();
  }

  function startBrowser(win) {
    const doc = win.document;
    const body = doc.body;
    if (!body) return;
    if (body.dataset.page === 'hub' || body.classList.contains('hub')) return;
    if (win.__idleLogoutStarted) return;
    win.__idleLogoutStarted = true;

    const timeouts = readTimeouts(win.location.search, DEFAULT_IDLE_MS, DEFAULT_WARN_MS);
    const tabId = (() => {
      try {
        let id = win.sessionStorage.getItem('idleLogoutTab');
        if (!id) { id = Math.random().toString(36).slice(2) + Date.now().toString(36); win.sessionStorage.setItem('idleLogoutTab', id); }
        return id;
      } catch (e) { return 'tab'; }
    })();

    const hook = hookIoEarly(win);
    const sockets = hook.sockets;

    function isBusy() {
      if (mediaPlaying(doc) || djMixPlaying(doc) || slotBusy(win)) return true;
      if (!anySocketConnected(hook.sockets)) return false;
      const st = hook.latestState();
      if (st && st.playing) return true;
      if (isLiveTable(st) && hook.lastHumanPlayAt && (Date.now() - hook.lastHumanPlayAt) < timeouts.idleMs) return true;
      if (hook.quizOpen && hook.quizLiveAt && (Date.now() - hook.quizLiveAt) < timeouts.idleMs) return true;
      return false;
    }

    function readTabs() {
      try { return parseTabs(win.localStorage.getItem(TAB_KEY)); } catch (e) { return {}; }
    }
    function writeTabs(tabs) {
      try { win.localStorage.setItem(TAB_KEY, JSON.stringify(tabs)); } catch (e) {}
    }

    let saved = {};
    try { saved = JSON.parse(win.sessionStorage.getItem(ACT_KEY) || '{}') || {}; } catch (e) { saved = {}; }
    const initial = resolveInitialActivity({
      navType: navigationType(win.performance),
      saved,
      path: win.location.pathname,
      now: Date.now(),
    });

    const session = createIdleSession({
      idleMs: timeouts.idleMs,
      warnMs: timeouts.warnMs,
      initialActivity: initial.lastActivity,
      initialBusyEnded: initial.lastBusyEnded,
      isBusy,
      persist(v) { try { win.sessionStorage.setItem(ACT_KEY, JSON.stringify({ ...v, path: win.location.pathname })); } catch (e) {} },
      publishTab(info) {
        const tabs = pruneTabs(readTabs(), Date.now(), timeouts.idleMs);
        tabs[tabId] = info;
        writeTabs(tabs);
      },
      otherTabActive() { return otherTabActive(readTabs(), tabId, Date.now(), timeouts.idleMs); },
      onWarn(leftMs) { showWarn(leftMs); },
      onHideWarn() { hideWarn(); },
      onLogout(info) { doLogout(info); },
    });

    win.IdleLogout.session = session;
    win.IdleLogout.isBusy = isBusy;
    win.IdleLogout.timeouts = timeouts;

    const activityEvents = ['pointerdown', 'mousedown', 'touchstart', 'keydown', 'click', 'scroll', 'wheel', 'input'];
    const onUse = () => session.noteActivity();
    for (const ev of activityEvents) win.addEventListener(ev, onUse, { capture: true, passive: true });

    function ensureUi() {
      if (doc.getElementById('idleLogoutWarn')) return;
      const style = doc.createElement('style');
      style.textContent = '#idleLogoutWarn{position:fixed;inset:0;z-index:2147483646;display:none;align-items:center;justify-content:center;background:#000a;padding:20px;font-family:system-ui,-apple-system,sans-serif}#idleLogoutWarn.show{display:flex}#idleLogoutWarn .box{width:min(420px,100%);background:linear-gradient(160deg,#1a1224,#0b0812);color:#fff;border:1px solid #ffd75a88;border-radius:18px;padding:22px 20px;text-align:center;box-shadow:0 18px 50px #000c}#idleLogoutWarn h2{margin:0 0 8px;font-size:22px}#idleLogoutWarn p{margin:0 0 16px;line-height:1.45;opacity:.92}#idleLogoutWarn button{cursor:pointer;border:0;border-radius:12px;padding:12px 22px;font-weight:800;font-size:16px;color:#2a1600;background:linear-gradient(#ffe27a,#f0b429 55%,#c58a12)}';
      doc.head.appendChild(style);
      const el = doc.createElement('div');
      el.id = 'idleLogoutWarn';
      el.setAttribute('role', 'alertdialog');
      el.setAttribute('aria-live', 'assertive');
      el.innerHTML = '<div class="box"><h2>Still there?</h2><p>This screen will return to the entrance in <b id="idleLogoutSecs">60</b> seconds.</p><button type="button" id="idleLogoutStay">Stay</button></div>';
      body.appendChild(el);
      doc.getElementById('idleLogoutStay').addEventListener('click', e => { e.preventDefault(); session.stay(); });
    }

    function showWarn(leftMs) {
      ensureUi();
      const el = doc.getElementById('idleLogoutWarn');
      const secs = doc.getElementById('idleLogoutSecs');
      if (secs) secs.textContent = String(Math.max(1, Math.ceil(leftMs / 1000)));
      if (el) el.classList.add('show');
    }
    function hideWarn() {
      const el = doc.getElementById('idleLogoutWarn');
      if (el) el.classList.remove('show');
    }

    function stopMedia() {
      try {
        for (const el of doc.querySelectorAll('audio,video')) {
          try { el.pause(); } catch (e) {}
          try { el.removeAttribute('src'); el.load && el.load(); } catch (e) {}
        }
      } catch (e) {}
    }

    function disconnectSockets() {
      for (const sock of sockets) {
        try { sock.io && sock.io.reconnection(false); } catch (e) {}
        try { sock.disconnect(); } catch (e) {}
        try { sock.close && sock.close(); } catch (e) {}
      }
    }

    function clearHostSession(shared) {
      try { for (const k of HOST_SESSION_KEYS) win.sessionStorage.removeItem(k); } catch (e) {}
      if (!shared) {
        try { win.fetch('/api/logout', { method: 'POST', credentials: 'same-origin', keepalive: true }).catch(() => {}); } catch (e) {}
      }
    }

    function doLogout(info) {
      hideWarn();
      stopMedia();
      disconnectSockets();
      clearHostSession(info && info.otherTabActive);
      try {
        const tabs = readTabs();
        delete tabs[tabId];
        writeTabs(tabs);
      } catch (e) {}
      try { win.sessionStorage.removeItem(ACT_KEY); } catch (e) {}
      win.location.replace('/');
    }

    try { win.sessionStorage.setItem(ACT_KEY, JSON.stringify({ lastActivity: session.lastActivity, lastBusyEnded: session.lastBusyEnded, path: win.location.pathname })); } catch (e) {}
    session.tick();
    win.setInterval(() => session.tick(), 250);
    const wake = () => session.wake();
    doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'visible') wake(); });
    win.addEventListener('pageshow', wake);
    win.addEventListener('focus', wake);
  }

  return {
    DEFAULT_IDLE_MS,
    DEFAULT_WARN_MS,
    HOST_SESSION_KEYS,
    TAB_KEY,
    isAutoAction,
    humanPlayFingerprint,
    isLiveTable,
    readTimeouts,
    parseTabs,
    otherTabActive,
    pruneTabs,
    navigationType,
    resolveInitialActivity,
    anySocketConnected,
    createIdleSession,
    mediaPlaying,
    djMixPlaying,
    boot,
  };
});
