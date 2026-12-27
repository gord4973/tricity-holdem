// Dealer voice packs: every call the game can make exists for all 8 voices in both formats (m4a for WebKit, mp3 for Blink).
const test = require('node:test'), assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const D = path.join(__dirname, '../public/craps/voice'), ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(D, 'manifest.js'), 'utf8'), ctx);
const M = ctx.window.CRAPS_VOICE;
test('8 voices: 4 female + 4 male', () => { assert.equal(M.voices.length, 8); assert.equal(M.voices.filter(v => v.gender === 'female').length, 4); assert.equal(M.voices.filter(v => v.gender === 'male').length, 4); });
test('every game event maps to a voice line', () => {
  const need = ['comingOut', 'newShooter', 'placeBets', 'diceOut', 'pointMade', 'sevenOut', 'natural7', 'natural11', 'craps2', 'craps3', 'craps12', 'fieldWin', 'hardWin', 'hornWin', 'bigWin', 'hotShooter'];
  for (const n of [2, 3, 4, 5, 6, 8, 9, 10, 11, 12]) need.push('n' + n); for (const n of [4, 6, 8, 10]) need.push('h' + n, 'point' + n); need.push('point5', 'point9');
  for (const k of need) assert.ok(M.lines[k] >= 1, 'missing line ' + k);
  // the call picker in common.js must only produce keys that exist
  const src = fs.readFileSync(path.join(__dirname, '../public/craps/common.js'), 'utf8'), c = { window: { CrapsAudio: null }, navigator: { userAgent: 'node', platform: 'node', maxTouchPoints: 0 }, location: { pathname: '/craps', origin: 'http://x' }, localStorage: { getItem: () => null, setItem() {} }, matchMedia: () => ({ matches: false }), addEventListener() {}, setTimeout, clearTimeout, document: { readyState: 'complete', querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, addEventListener() {} } }; vm.runInNewContext(src + '\nthis.dvNumberKey = dvNumberKey; this.dvOutcome = dvOutcome; this.dvExtra = dvExtra;', c);
  for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) for (const co of [true, false]) { const k = c.dvNumberKey([a, b], co); if (k) assert.ok(M.lines[k], k); }
});
test('every line has m4a + mp3 for every voice (plus a preview sample)', async () => {
  const Media = require('../media-base');
  const urls = [];
  for (const v of M.voices) {
    for (const [k, n] of Object.entries(M.lines)) for (let i = 0; i < n; i++) for (const ext of ['m4a', 'mp3']) urls.push(Media.mediaUrl('/craps/voice/' + v.id + '/' + k + '_' + i + '.' + ext));
    for (const ext of ['m4a', 'mp3']) urls.push(Media.mediaUrl('/craps/voice/' + v.id + '/sample_0.' + ext));
  }
  async function headOk(u) {
    let last = 'fetch failed';
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const r = await fetch(u, { method: 'HEAD' });
        if (r.ok && Number(r.headers.get('content-length') || 0) > 1500) return null;
        last = u + ' ' + r.status;
      } catch (e) { last = u + ' ' + (e && e.message || e); }
      await new Promise(res => setTimeout(res, 200 * (attempt + 1)));
    }
    return last;
  }
  const missing = [];
  for (let i = 0; i < urls.length; i += 8) {
    const chunk = urls.slice(i, i + 8);
    missing.push(...(await Promise.all(chunk.map(headOk))).filter(Boolean));
  }
  assert.deepEqual(missing, []);
});
