// t158u: CASH OUT asks for a second confirmation. KEEP PLAYING is the bigger default; tap outside keeps playing; SPIN cannot fire through the modal.
// node test/madness-cash.js   env: MT_VP=phone|ipad
const P = require('puppeteer-core'), assert = require('assert');
const BASE = process.env.MADNESS_URL || 'http://localhost:3490', wait = ms => new Promise(r => setTimeout(r, ms));
const VPS = { phone: { width: 412, height: 915 }, ipad: { width: 1024, height: 1366 } }, tag = process.env.MT_VP || 'phone', SH = '/workspace/madness-notes/shots';
(async () => { const b = await P.launch({ protocolTimeout: 600000, executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] }); let fails = 0;
  const p = await b.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
  try {
    await p.setViewport({ ...VPS[tag], isMobile: true, hasTouch: true }); await p.goto(BASE + '/madness?debug=1&autostart=1&speed=0.3'); await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForFunction(() => window.G && !G.busy);
    await p.evaluate(() => { dbg.style.display = 'none'; const a = document.getElementById('audDiag'); if (a) a.style.display = 'none'; }); await p.click('#billBtn'); await p.waitForFunction(() => !G.busy && G.st.cents === 10000, { timeout: 30000 }); await wait(200);
    const open = async () => { await p.waitForFunction(() => !G.busy); await p.click('#cashBtn'); await p.waitForSelector('#cashConfirm:not(.hidden)', { timeout: 10000 }); };
    const info = () => p.evaluate(() => {
      const el = document.getElementById('cashConfirm'), card = el.querySelector('.cashCard'), keep = document.getElementById('cashKeep'), yes = document.getElementById('cashYes');
      const k = keep.getBoundingClientRect(), y = yes.getBoundingClientRect(), s = document.getElementById('spinBtn').getBoundingClientRect();
      const mid = document.elementFromPoint(s.left + s.width / 2, s.top + s.height / 2);
      return { open: !el.classList.contains('hidden'), q: document.getElementById('cashConfirmQ').textContent, keep: keep.textContent.trim(), yes: yes.textContent.trim(),
        keepH: k.height, keepW: k.width, yesH: y.height, yesW: y.width, keepArea: k.width * k.height, yesArea: y.width * y.height,
        overSpin: !!(mid && mid.closest('#cashConfirm')), midTag: mid && (mid.id || mid.className || mid.tagName),
        cents: G.st.cents, ticket: !document.getElementById('ticket').classList.contains('hidden'), busy: G.busy,
        z: parseInt(getComputedStyle(el).zIndex, 10), pos: getComputedStyle(el).position,
        cardOn: card.getBoundingClientRect().top >= 0 && card.getBoundingClientRect().bottom <= innerHeight };
    });

    // 1) open: wording, KEEP PLAYING is bigger, modal covers SPIN
    await open(); let s = await info();
    assert.strictEqual(s.q, 'Cash out $100.00?', 'prompt ' + s.q);
    assert.strictEqual(s.keep, 'KEEP PLAYING'); assert.strictEqual(s.yes, 'YES, CASH OUT');
    assert.ok(s.keepArea > s.yesArea, 'KEEP PLAYING is the bigger button ' + s.keepArea + ' vs ' + s.yesArea);
    assert.ok(s.overSpin, 'modal sits over SPIN, top element: ' + s.midTag);
    assert.ok(s.z >= 70 && s.pos === 'fixed', 'fixed overlay on top of the bar ' + s.pos + ' z' + s.z);
    assert.ok(s.cardOn, 'card fully on screen');
    await p.screenshot({ path: `${SH}/cash-confirm-${tag}.png` });

    // 2) KEEP PLAYING leaves credits alone, no ticket
    await p.click('#cashKeep'); await wait(200); s = await info();
    assert.ok(!s.open, 'closed after KEEP PLAYING'); assert.strictEqual(s.cents, 10000, 'credits unchanged'); assert.ok(!s.ticket, 'no ticket');

    // 3) tap the dimmed backdrop (outside the card) = keep playing
    await open();
    await p.evaluate(() => { const el = document.getElementById('cashConfirm'), r = el.getBoundingClientRect(); el.click(); }); // click the backdrop itself (handler checks target.id)
    // also a real pointer tap at a corner of the overlay, away from the card
    await open();
    const tap = await p.evaluate(() => { const el = document.getElementById('cashConfirm'), card = el.querySelector('.cashCard').getBoundingClientRect(); return { x: 8, y: 8, card: { t: card.top, l: card.left } }; });
    assert.ok(tap.card.t > 40 && tap.card.l > 20, 'corner is outside the card');
    await p.mouse.click(tap.x, tap.y); await wait(200); s = await info();
    assert.ok(!s.open, 'tap outside closes'); assert.strictEqual(s.cents, 10000, 'credits unchanged after tap outside'); assert.ok(!s.ticket);

    // 4a) a direct click on #spinBtn while the modal is open is ignored by spin()
    await open();
    const before = await p.evaluate(() => ({ cents: G.st.cents, played: G.st.played }));
    await p.evaluate(() => document.getElementById('spinBtn').click()); await wait(300);
    let after = await p.evaluate(() => ({ cents: G.st.cents, played: G.st.played, busy: G.busy, open: !document.getElementById('cashConfirm').classList.contains('hidden') }));
    assert.ok(after.open, 'modal stays open when SPIN is clicked under it');
    assert.strictEqual(after.cents, before.cents, 'credits not debited by a programmatic SPIN click');
    assert.strictEqual(after.played, before.played, 'no spin started');

    // 4b) a real tap at the SPIN button's screen position hits the backdrop (keep playing), never SPIN
    const xy = await p.evaluate(() => { const s = document.getElementById('spinBtn').getBoundingClientRect(); return { x: s.left + s.width / 2, y: s.top + s.height / 2 }; });
    await p.mouse.click(xy.x, xy.y); await wait(300);
    after = await p.evaluate(() => ({ cents: G.st.cents, played: G.st.played, busy: G.busy, open: !document.getElementById('cashConfirm').classList.contains('hidden'), ticket: !document.getElementById('ticket').classList.contains('hidden') }));
    assert.ok(!after.open, 'tap over SPIN is treated as tap-outside = keep playing');
    assert.strictEqual(after.cents, before.cents, 'credits not debited by a tap over SPIN');
    assert.strictEqual(after.played, before.played, 'no spin started through the modal');
    assert.ok(!after.ticket, 'no ticket from a tap over SPIN');
    await open();

    // 5) YES, CASH OUT prints the voucher and zeroes credits
    await p.click('#cashYes'); await p.waitForFunction(() => G.st.cents === 0 && !G.busy, { timeout: 30000 }); await wait(200);
    s = await info();
    assert.ok(!s.open, 'confirm gone after yes'); assert.strictEqual(s.cents, 0); assert.ok(s.ticket, 'ticket printed');
    await p.screenshot({ path: `${SH}/cash-ticket-${tag}.png` });
    assert.deepStrictEqual(errs, []);
    console.log(`cash ${tag}: confirm $100.00, KEEP PLAYING is bigger, covers SPIN, keep/outside/spin-through leave credits, YES prints ticket`);
  } catch (e) { fails++; console.log('FAIL', e.message); try { await p.screenshot({ path: `${SH}/cash-FAIL-${tag}.png` }); } catch (e2) {} }
  await b.close(); console.log(fails ? 'FAIL madness-cash' : 'PASS madness-cash'); process.exit(fails ? 1 : 0); })();
