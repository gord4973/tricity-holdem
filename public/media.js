// Rewrite offloaded media URLs to Supabase Storage so Render never streams those bytes.
(function (g) {
  const DEFAULT = 'https://jlyeinkoqfswvzxlrqaj.supabase.co/storage/v1/object/public/app-media/tricity-club';
  const BASE = String(g.MEDIA_BASE_URL || DEFAULT).replace(/\/$/, '');
  g.MEDIA_BASE_URL = BASE;
  const KEEP = {
    '/gorilla/media/manifest.json': 1,
    '/craps/voice/manifest.js': 1,
    '/roulette/voice/manifest.js': 1,
    '/madness/sfx/index.json': 1,
    '/madness/photo/wheel-rim.json': 1,
    '/host-dj/manual/videos/index.json': 1,
    '/host/dj/manual/videos/index.json': 1,
    '/training/guides.js': 1,
    '/training/training.css': 1,
    '/training/index.html': 1,
  };
  function pathOnly(u) {
    const s = String(u || '');
    const q = s.indexOf('?'), h = s.indexOf('#');
    let end = s.length;
    if (q >= 0) end = Math.min(end, q);
    if (h >= 0) end = Math.min(end, h);
    return s.slice(0, end);
  }
  function isOffloaded(p) {
    if (!p || KEEP[p]) return false;
    if (p.indexOf('/gorilla/media/') === 0) return true;
    if (p.indexOf('/club/songs/') === 0) return true;
    if (p.indexOf('/craps/voice/') === 0 || p.indexOf('/craps/sfx/') === 0) return true;
    if (p.indexOf('/roulette/voice/') === 0) return true;
    if (p.indexOf('/madness/art/') === 0 || p.indexOf('/madness/photo/') === 0 || p.indexOf('/madness/sfx/') === 0) return true;
    if (p.indexOf('/finder/img/') === 0) return true;
    if (p.indexOf('/host-dj/manual/') === 0 || p.indexOf('/host/dj/manual/') === 0) return true;
    return /^\/training\/[^/]+\.(?:pdf|jpe?g|png|webp|mp3|mp4|m4a)$/i.test(p);
  }
  function storagePath(p) {
    return p.indexOf('/host/dj/manual/') === 0 ? '/host-dj/manual/' + p.slice('/host/dj/manual/'.length) : p;
  }
  function mediaUrl(u) {
    if (!u || typeof u !== 'string') return u;
    if (/^(?:https?:|blob:|data:)/i.test(u)) return u;
    let path = pathOnly(u);
    const rest = String(u).slice(path.length);
    if (path.charAt(0) !== '/') {
      try { path = new URL(u, location.href).pathname; } catch (e) { return u; }
    }
    if (!isOffloaded(path)) return u;
    return BASE + storagePath(path).replace(/@/g, '%40') + rest;
  }
  g.mediaUrl = mediaUrl;

  function rewriteAttr(el, name) {
    if (!el || !el.getAttribute) return;
    const cur = el.getAttribute(name);
    if (!cur) return;
    const next = mediaUrl(cur);
    if (next !== cur) {
      if ((name === 'src' || name === 'href') && el.crossOrigin == null && /^(?:IMG|VIDEO|AUDIO|SOURCE|LINK)$/.test(el.tagName)) {
        try { el.crossOrigin = 'anonymous'; } catch (e) {}
      }
      el.setAttribute(name, next);
    }
  }
  function rewriteTree(root) {
    if (!root || !root.querySelectorAll) return;
    const nodes = root.querySelectorAll('img[src],video[src],audio[src],source[src],link[href],a[href],image[href]');
    for (let i = 0; i < nodes.length; i++) {
      rewriteAttr(nodes[i], nodes[i].hasAttribute('src') ? 'src' : 'href');
    }
    if (root.getAttribute) {
      if (root.hasAttribute && root.hasAttribute('src')) rewriteAttr(root, 'src');
      if (root.hasAttribute && root.hasAttribute('href')) rewriteAttr(root, 'href');
    }
  }

  const rawFetch = g.fetch;
  if (typeof rawFetch === 'function') {
    g.fetch = function (input, init) {
      if (typeof input === 'string') input = mediaUrl(input);
      else if (input && typeof Request !== 'undefined' && input instanceof Request) {
        const next = mediaUrl(input.url);
        if (next !== input.url) input = new Request(next, input);
      }
      return rawFetch.call(this, input, init);
    };
  }

  function patchSrc(proto) {
    if (!proto) return;
    const desc = Object.getOwnPropertyDescriptor(proto, 'src');
    if (!desc || !desc.set) return;
    Object.defineProperty(proto, 'src', {
      configurable: true,
      enumerable: desc.enumerable,
      get: desc.get,
      set: function (v) {
        const next = mediaUrl(v);
        if (next !== v && this.crossOrigin == null) {
          try { this.crossOrigin = 'anonymous'; } catch (e) {}
        }
        desc.set.call(this, next);
      },
    });
  }
  patchSrc(g.HTMLImageElement && HTMLImageElement.prototype);
  patchSrc(g.HTMLMediaElement && HTMLMediaElement.prototype);
  patchSrc(g.HTMLSourceElement && HTMLSourceElement.prototype);

  const rawSet = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (name, value) {
    if ((name === 'src' || name === 'href') && typeof value === 'string') value = mediaUrl(value);
    return rawSet.call(this, name, value);
  };

  const rawOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    if (typeof url === 'string') arguments[1] = mediaUrl(url);
    return rawOpen.apply(this, arguments);
  };

  function rewriteCssUrls(value) {
    if (!value || String(value).indexOf('url(') < 0) return value;
    return String(value).replace(/url\((['"]?)(\/[^'")]+)\1\)/g, (all, q, url) => 'url(' + q + mediaUrl(url) + q + ')');
  }
  function rewriteHtml(html) {
    if (!html || typeof html !== 'string') return html;
    return html.replace(/(src|href)=["']?(\/(?:gorilla\/media|club\/songs|craps\/(?:voice|sfx)|roulette\/voice|madness\/(?:art|photo|sfx)|finder\/img|host-dj\/manual|host\/dj\/manual|training)\/[^"' >]+)/g, (all, attr, url) => attr + '="' + mediaUrl(url) + '"')
      .replace(/url\((['"]?)(\/(?:gorilla\/media|madness\/photo)\/[^'")]+)\1\)/g, (all, q, url) => 'url(' + q + mediaUrl(url) + q + ')');
  }
  const rawInner = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
  if (rawInner && rawInner.set) {
    Object.defineProperty(Element.prototype, 'innerHTML', {
      configurable: true,
      enumerable: rawInner.enumerable,
      get: rawInner.get,
      set: function (v) { rawInner.set.call(this, rewriteHtml(v)); },
    });
  }
  const styleProto = g.CSSStyleDeclaration && CSSStyleDeclaration.prototype;
  if (styleProto) {
    const bg = Object.getOwnPropertyDescriptor(styleProto, 'background') || Object.getOwnPropertyDescriptor(styleProto, 'cssText');
    const rawBgSet = Object.getOwnPropertyDescriptor(styleProto, 'backgroundImage');
    if (rawBgSet && rawBgSet.set) {
      Object.defineProperty(styleProto, 'backgroundImage', {
        configurable: true,
        enumerable: rawBgSet.enumerable,
        get: rawBgSet.get,
        set: function (v) { rawBgSet.set.call(this, rewriteCssUrls(v)); },
      });
    }
    const rawCss = styleProto.setProperty;
    if (rawCss) {
      styleProto.setProperty = function (prop, value, prio) {
        if (typeof value === 'string') value = rewriteCssUrls(value);
        return rawCss.call(this, prop, value, prio);
      };
    }
    void bg;
  }

  rewriteTree(document);
  if (g.MutationObserver) {
    const mo = new MutationObserver(muts => {
      for (const m of muts) {
        if (m.type === 'attributes' && m.target) {
          if (m.attributeName === 'style') {
            const cur = m.target.getAttribute('style');
            const next = rewriteCssUrls(cur);
            if (next !== cur) m.target.setAttribute('style', next);
          } else rewriteAttr(m.target, m.attributeName);
        }
        for (const n of m.addedNodes || []) {
          if (n.nodeType === 1) rewriteTree(n);
        }
      }
    });
    mo.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['src', 'href', 'style'] });
  } else {
    document.addEventListener('DOMContentLoaded', () => rewriteTree(document));
  }
})(window);
