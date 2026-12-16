// Customer-facing "Help me choose the right trim" quiz. Data: /finder/trim-data.json
// (built by scripts/build-trim-quiz-data.js from the verified Mitsubishi Canada data).
const LABELS = {
  awd:'All-wheel drive', heatFront:'Heated front seats', heatWheel:'Heated steering wheel', heatRear:'Heated rear seats',
  vent:'Ventilated (cooled) front seats', sunroof:'Sunroof / panoramic glass roof', synth:'Synthetic leather or microsuede seats',
  leather:'Leather-appointed seats', semiAniline:'Premium semi-aniline leather seats', massage:'Front seat massage',
  keyless:'FAST-Key keyless entry', liftgate:'Hands-free power liftgate', bsw:'Blind Spot Warning', acc:'Adaptive Cruise Control',
  accPlus:'Stop & Go adaptive cruise with active lane and blind-spot assist', cam360:'360° Multi View Camera',
  hud:'Head-up display', premiumAudio:'Premium audio upgrade', remoteStart:'Remote engine starter',
  wireless:'Wireless phone charger', nav:'Built-in navigation', memory:'Memory driver’s seat', noir:'NOIR blacked-out styling'
};
const MONEY = new Intl.NumberFormat('en-CA',{ style:'currency', currency:'CAD', maximumFractionDigits:0 });
let DATA = null, M = null, QS = [], state = null, FIN = null;
const MONEY2 = new Intl.NumberFormat('en-CA',{ style:'currency', currency:'CAD', minimumFractionDigits:2, maximumFractionDigits:2 });

// Weekly payments: exactly the finder match-card basis (shared payments.js + finder-data.json):
// MSRP + freight & PDI + A/C charge + tire duty + EHF + documentation fee, $0 down, model rate/term.
// Hidden once the BC finance offers expire, until new rates are entered in finder-data.json.
function finModel(m){ return FIN && FIN.models && FIN.models.find(x=>x.id===m.id) || null; }
function paymentsActive(m, now){ const fm = finModel(m); return !!(fm && window.FinderPay && FinderPay.offerActive(FIN, fm, now)); }
function weekly(m, t){ return FinderPay.weeklyFor(FIN, finModel(m), t ? { msrp:t.msrp } : null); }
function payDisclaimer(m){ return FinderPay.disclaimer(FIN, [finModel(m)]); }

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c=>({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const label = (k, m) => k==='premiumAudio' && m && m.audioLabel ? m.audioLabel : LABELS[k];
const has = (t, want) => want.every(w => t.features.includes(w));
const setKey = (m, want) => m.trims.map(t => has(t,want)?1:0).join('');

function modelById(id){ return DATA.models.find(m=>m.id===id); }
function questionsFor(m){
  const all = m.trims.length;
  // keep only options that change which trims qualify (and that at least one trim offers)
  const prune = opts => { const seen = new Set(); return opts.filter(o=>{
    const k = setKey(m, o.want||[]); if (!k.includes('1') || seen.has(k)) return false; seen.add(k); return true; }); };
  const multi = keys => keys.filter(k=>{ const n = m.trims.filter(t=>t.features.includes(k)).length; return n>0 && n<all; })
    .map(k=>({ label:label(k,m), want:[k] }));
  const prices = m.trims.map(t=>t.msrp);
  const lo = Math.min(...prices), hi = Math.max(...prices);
  const caps = [...new Set([Math.floor((all-1)/3), Math.floor(2*(all-1)/3)].map(i=>m.trims[i].msrp))].sort((a,b)=>a-b);
  const qs = [];
  qs.push({ id:'budget', type:'single', text:`What price range feels right for your ${m.name}?`,
    hint:`${m.yearLabel} ${m.name} trims run from ${MONEY.format(lo)} to ${MONEY.format(hi)} MSRP, before freight, fees and taxes.`,
    options: caps.map(c=>({ label:`Up to ${MONEY.format(c)} MSRP`, cap:c }))
      .concat([{ label:'Price matters less than getting the right features', cap:Infinity }]) });
  const drive = prune([{ label:'Yes, I want all-wheel drive (AWC)', want:['awd'], must:true }]);
  if (drive.length && setKey(m,['awd']).includes('0'))
    qs.push({ id:'drive', type:'single', text:'Do you want all-wheel drive for snow, rain and mountain trips?',
      options:[drive[0], { label:'No, front-wheel drive is fine', want:[] }] });
  const heat = prune([
    { label:'The standard setup is fine', want:[] },
    { label:'I’d like a heated steering wheel', want:['heatWheel'] },
    { label:'Heated rear seats for my passengers too', want:['heatWheel','heatRear'] },
    { label:'All of that, plus cooled (ventilated) front seats for summer', want:['heatWheel','heatRear','vent'] }]);
  if (heat.length>1) qs.push({ id:'heat', type:'single', text:'How much warmth do you want on cold BC mornings?', options:heat });
  const seats = prune([
    { label:'Cloth is fine', want:[] },
    { label:'Soft synthetic leather or microsuede', want:['synth'] },
    { label:'Leather-appointed seats', want:['leather'] },
    { label:'Top-grade semi-aniline leather', want:['semiAniline'] }]);
  if (seats.length>1) qs.push({ id:'seats', type:'single', text:'What kind of seats do you want?', options:seats });
  const assist = multi(['bsw','acc','cam360','accPlus','hud']);
  if (assist.length) qs.push({ id:'assist', type:'multi', text:'Which driver-assist features do you want?',
    hint:'Pick any that matter, or skip if the standard safety features are enough.', options:assist });
  const extras = multi(['sunroof','keyless','liftgate','premiumAudio','remoteStart','wireless','nav','memory','massage']);
  if (extras.length) qs.push({ id:'extras', type:'multi', text:'Any other must-haves?',
    hint:'Pick any that matter to you.', options:extras });
  const look = prune([{ label:'No preference', want:[] }, { label:'The blacked-out NOIR look (black wheels and accents)', want:['noir'] }]);
  if (look.length>1) qs.push({ id:'look', type:'single', text:'Which look do you prefer?', options:look });
  qs.push({ id:'tow', type:'single', text:'Will you tow a trailer, boat or toys?',
    options:[{ label:'No', tow:false }, { label:'Yes, sometimes', tow:true }] });
  if (m.charging) qs.push({ id:'charge', type:'single', text:'Where will you usually charge?',
    options:[{ label:'At home with a Level 2 (240V) charger', charge:'l2' }, { label:'At home on a regular outlet', charge:'l1' },
      { label:'Mostly at public chargers', charge:'pub' }, { label:'Not sure yet', charge:'none' }] });
  return qs;
}

function recommend(m, answers){
  const want = new Set(); let cap = Infinity, must = [], tow = false, charge = null;
  QS.forEach((q,i)=>{
    const a = answers[i]; if (a==null) return;
    const picks = q.type==='multi' ? a.map(j=>q.options[j]) : [q.options[a]];
    picks.forEach(o=>{ if (!o) return; (o.want||[]).forEach(w=>want.add(w));
      if (o.must) must = must.concat(o.want); if (o.cap!=null) cap = o.cap; if (o.tow) tow = true; if (o.charge) charge = o.charge; });
  });
  const W = [...want];
  let pool = m.trims.filter(t=>has(t,must));
  if (!pool.length) pool = m.trims.slice();
  const byPrice = (a,b)=>a.msrp-b.msrp;
  const full = pool.filter(t=>has(t,W)).sort(byPrice);
  const best = full[0] || null;
  let rec, stretch = null;
  if (best && best.msrp <= cap) rec = best;
  else {
    let inBudget = pool.filter(t=>t.msrp<=cap);
    if (!inBudget.length) inBudget = [pool.slice().sort(byPrice)[0]];
    const cover = t => W.filter(w=>t.features.includes(w)).length;
    rec = inBudget.sort((a,b)=>cover(b)-cover(a) || a.msrp-b.msrp)[0];
    stretch = best && best !== rec ? best : null;
  }
  const got = W.filter(w=>rec.features.includes(w) && !(w==='synth' && (W.includes('leather')||W.includes('semiAniline'))) && !(w==='leather' && W.includes('semiAniline')));
  const missing = W.filter(w=>!rec.features.includes(w));
  return { rec, stretch, want:W, got, missing, cap, tow, charge };
}

function inventoryUrl(m, t){
  const L = (DATA.links && DATA.links.inventory) || {};
  const u = new URL(L.base || 'https://www.tricitymits.com/vehicles/new/', 'https://www.tricitymits.com');
  Object.entries(L.params || {}).forEach(([k,v])=>{ if (v!=null && v!=='') u.searchParams.set(k,v); });
  u.searchParams.set(L.modelParam || 'md', m.inventoryModel || m.name);
  u.searchParams.set(L.yearParam || 'yr', String(m.year));
  if (t && (t.inventoryTrim || t.name)) u.searchParams.set(L.trimParam || 'tr', t.inventoryTrim || t.name);
  return u.toString();
}
function buildUrl(m, t){
  const base = m.buildAndPriceUrl || 'https://www.mitsubishi-motors.ca/en/buy/configure-your-mitsubishi';
  if (!t || !t.buildModelCode) return base;
  const u = new URL(base); u.searchParams.set('model', t.buildModelCode); return u.toString();
}
function setProgress(p){ $('progressBar').style.width = Math.round(Math.min(1,Math.max(0,p))*100)+'%'; }
function chrome(show){ $('nav').hidden = !show; $('restartBtn').hidden = !show; $('progressWrap').hidden = !show; }

const BASE = /^\/trim\/?$/.test(location.pathname) ? '/trim' : '/finder/trim';
let ORIGIN = 'direct'; // 'picker' (came from the model picker), 'finder' (came from the finder matches), or 'direct'
function showPicker(opts){
  opts = opts || {};
  state = { step:'pick' }; M = null; ORIGIN = 'direct'; chrome(false);
  if (!opts.noHistory) history.replaceState({ view:'pick' },'',BASE);
  document.title = 'Choose your Model, get help with your trim | Tricity Mitsubishi';
  const pay = DATA.models.map(m=>{ const fm = finModel(m); return fm && paymentsActive(m) ? fm : null; });
  const shown = pay.filter(Boolean);
  $('app').innerHTML = `<section class="screen" id="trimPicker">
    <p class="eyebrow">Tricity Mitsubishi · Port Coquitlam, BC</p>
    <h1>Choose your Model, get help with your trim</h1>
    <p class="lede">Already know which Mitsubishi you like? Tap it below, answer a few quick questions, and we’ll recommend the trim that fits you best, and show you what each step up adds.</p>
    <div class="cards model-grid">${DATA.models.map((m,i)=>`<button type="button" class="card model-pick" data-model="${esc(m.id)}">
      <img src="${esc(m.image)}" alt="${esc(m.yearLabel)} Mitsubishi ${esc(m.name)}">
      <span class="mp-name">${esc(m.yearLabel)} ${esc(m.name)}</span>
      <span class="mp-price">From ${MONEY.format(m.trims[0].msrp)} MSRP</span>
      ${pay[i]?`<span class="mp-wk">approx. ${MONEY2.format(FinderPay.weeklyFor(FIN, pay[i]))} / week\u2020</span>`:''}
      <span class="mp-sub">${m.trims.length} trims</span>
      <span class="mp-go">Help me choose a trim</span>
    </button>`).join('')}</div>
    <p class="not-sure">Not sure which model? <a href="/finder">Take our Find Your Perfect Mitsubishi quiz</a></p>
    ${shown.length?`<div class="disclaimer pay-disclaimer"><p>${esc(FinderPay.disclaimer(FIN, shown))}</p></div>`:''}
  </section>`;
  $('app').querySelectorAll('[data-model]').forEach(b=>b.onclick=()=>startModel(b.dataset.model, { push:true }));
  scrollTo(0,0);
}
function startModel(id, opts){
  opts = opts || {};
  M = modelById(id); if (!M) return showPicker();
  QS = questionsFor(M);
  state = { step:'intro', qi:0, answers:[] };
  const url = BASE+'?model='+encodeURIComponent(M.id);
  if (opts.push){ ORIGIN = 'picker'; history.pushState({ view:'model', origin:'picker' },'',url); }
  else if (!opts.noHistory) history.replaceState({ view:'model', origin:ORIGIN },'',url);
  document.title = `${M.yearLabel} ${M.name}: Choose the Right Trim | Tricity Mitsubishi`;
  render();
}
function leaveIntro(){
  if (ORIGIN==='picker' || ORIGIN==='finder') history.back(); else showPicker();
}
function render(){
  const app = $('app');
  if (state.step==='intro'){
    chrome(false);
    app.innerHTML = `<section class="screen" id="trimIntro">
      <p class="eyebrow">Help me choose the right trim</p>
      <div class="selected-model"><strong>${esc(M.yearLabel)} ${esc(M.name)}</strong> · ${M.trims.length} trims</div>
      <img class="hero-img" src="${esc(M.image)}" alt="${esc(M.yearLabel)} Mitsubishi ${esc(M.name)}">
      <h1>Which ${esc(M.name)} trim is right for you?</h1>
      <p class="lede">${QS.length} quick questions about what matters to you, then we’ll recommend the best-fit trim and explain why.</p>
      <button type="button" class="cta" id="goBtn">Let’s go</button>
      <button type="button" class="ghost wide" id="otherBtn">${ORIGIN==='finder'?'Back to your matches':'Choose a different model'}</button>
    </section>`;
    $('goBtn').onclick=()=>{ state.step='q'; state.qi=0; render(); };
    $('otherBtn').onclick=leaveIntro;
    scrollTo(0,0); return;
  }
  chrome(true);
  if (state.step==='q'){
    const q = QS[state.qi];
    setProgress(state.qi/(QS.length+1));
    const cur = state.answers[state.qi];
    app.innerHTML = `<section class="screen">
      <div class="selected-model"><strong>${esc(M.yearLabel)} ${esc(M.name)}</strong></div>
      <p class="step">Question ${state.qi+1} of ${QS.length}</p>
      <h2>${esc(q.text)}</h2>
      ${q.hint?`<p class="fine">${esc(q.hint)}</p>`:''}
      <div class="choices">${q.options.map((o,i)=> q.type==='multi'
        ? `<button type="button" class="choice multi${(cur||[]).includes(i)?' on':''}" data-i="${i}" aria-pressed="${(cur||[]).includes(i)}"><span class="tick" aria-hidden="true"></span>${esc(o.label)}</button>`
        : `<button type="button" class="choice" data-i="${i}">${esc(o.label)}</button>`).join('')}</div>
      ${q.type==='multi'?`<button type="button" class="cta" id="nextBtn">${(cur&&cur.length)?'Next':'None of these, next'}</button>`:''}
    </section>`;
    if (q.type==='multi'){
      if (!Array.isArray(state.answers[state.qi])) state.answers[state.qi] = [];
      app.querySelectorAll('.choice').forEach(b=>b.onclick=()=>{
        const i=+b.dataset.i, arr=state.answers[state.qi], k=arr.indexOf(i);
        if (k>=0) arr.splice(k,1); else arr.push(i);
        b.classList.toggle('on', k<0); b.setAttribute('aria-pressed', String(k<0));
        $('nextBtn').textContent = arr.length ? 'Next' : 'None of these, next';
      });
      $('nextBtn').onclick=advance;
    } else app.querySelectorAll('.choice').forEach(b=>b.onclick=()=>{ state.answers[state.qi]=+b.dataset.i; advance(); });
    scrollTo(0,0); return;
  }
  if (state.step==='result'){
    setProgress(1);
    const r = recommend(M, state.answers), t = r.rec;
    const pay = paymentsActive(M);
    const wk = x => pay ? weekly(M, x) : 0;
    const wkDiff = (a, b) => pay ? ` · +${MONEY2.format(wk(a)-wk(b))}/week` : '';
    const idx = M.trims.indexOf(t);
    const below = t.buildsOn!=null ? M.trims[t.buildsOn] : null;
    const next = M.trims[idx+1];
    const gotTxt = r.got.filter(w=>w!=='awd' || M.trims.some(x=>!x.features.includes('awd'))).map(w=>label(w,M));
    let why;
    if (!r.want.length) why = `You told us the standard features are enough, so the ${t.name} gives you the most for the lowest price.`;
    else if (!r.missing.length) why = gotTxt.length ? `It’s the lowest-priced ${M.name} trim with everything you asked for: ${gotTxt.join(', ')}.` : `It’s the lowest-priced ${M.name} trim with everything you asked for.`;
    else why = gotTxt.length ? `It’s the best match within your price range, with ${gotTxt.join(', ')}.` : `It’s the best value within your price range.`;
    const missTxt = r.missing.map(w=>label(w,M));
    const charge = M.charging && r.charge ? M.charging[r.charge] : null;
    app.innerHTML = `<section class="screen" id="trimResult">
      <p class="eyebrow">Your best-fit trim</p>
      <article class="card result-card">
        <span class="rank">Recommended for you</span>
        <img src="${esc(M.image)}" alt="${esc(M.yearLabel)} Mitsubishi ${esc(M.name)}">
        <h2 class="rec-name">${esc(M.yearLabel)} ${esc(M.name)} ${esc(t.name)}</h2>
        <p class="price">${MONEY.format(t.msrp)} MSRP${pay?` · approx. ${MONEY2.format(wk(t))} / week†`:''}</p>
        ${pay?`<p class="fine pay-note">${esc(payDisclaimer(M))}</p>`:''}
        <h3 class="sub">Why this trim</h3>
        <p class="why-strong">${esc(why)}</p>
        ${missTxt.length?`<p class="miss">Not included on this trim: ${esc(missTxt.join(', '))}.${r.stretch?` The <strong>${esc(r.stretch.name)}</strong> (${MONEY.format(r.stretch.msrp)} MSRP, +${MONEY.format(r.stretch.msrp-t.msrp)}${pay?`, about +${MONEY2.format(wk(r.stretch)-wk(t))}/week†`:''}) has everything on your list.`:''}</p>`:''}
        <h3 class="sub">${below?`What it adds over the ${esc(below.name)} (+${MONEY.format(t.msrp-below.msrp)} MSRP${wkDiff(t,below)}${pay?'†':''})`:'Key standard features'}</h3>
        <ul class="features">${t.adds.map(a=>`<li>${esc(a)}</li>`).join('')}</ul>
        <div class="cta-row card-ctas">
          <a class="red" href="${esc(inventoryUrl(M,t))}" target="_blank" rel="noopener">Check Out Our Inventory</a>
          <a class="dark" href="${esc(buildUrl(M,t))}" target="_blank" rel="noopener">Build Your Own</a>
        </div>
      </article>
      ${next && next!==r.stretch?`<article class="card step-up">
        <span class="rank dark-rank">One step up</span>
        <h3>${esc(next.name)} · ${MONEY.format(next.msrp)} MSRP <span class="delta">(+${MONEY.format(next.msrp-t.msrp)})</span></h3>
        ${pay?`<p class="move-up">Just <strong>+${MONEY2.format(wk(next)-wk(t))}/week more†</strong> (approx. ${MONEY2.format(wk(next))} / week)</p>`:''}
        <p class="fine">${next.buildsOn===idx?'Adds':'Highlights'}: ${esc(next.adds.slice(0,5).join(', '))}${next.adds.length>5?' and more':''}.</p>
      </article>`:''}
      ${M.powertrain==='phev' && DATA.links && DATA.links.fuelSavingsCalculator?`<div class="cta-row primary">
        <a class="red" href="${esc(DATA.links.fuelSavingsCalculator)}" target="_blank" rel="noopener">PHEV Fuel Savings Calculator</a>
      </div>`:''}
      ${(r.tow||charge)?`<div class="notes">
        ${r.tow?`<p><strong>Towing:</strong> ${esc(M.towing)}</p>`:''}
        ${charge?`<p><strong>Charging:</strong> ${esc(M.charging.range)} ${esc(charge)}</p>`:''}
      </div>`:''}
      <div class="cta-row secondary">
        <a class="outline" href="${esc(DATA.dealer.testDriveUrl)}" target="_blank" rel="noopener">Book a test drive</a>
        <a class="outline" href="${esc(DATA.dealer.phoneHref)}">Call ${esc(DATA.dealer.phone)}</a>
      </div>
      <div class="cta-row secondary">
        <a class="outline" href="#" id="againBtn">Compare another model</a>
        <a class="outline" href="/finder">Back to Find Your Perfect Mitsubishi</a>
      </div>
      <div class="disclaimer"><p>${esc(DATA.msrpNote)} Features are from Mitsubishi Canada’s published trim information and can change by model year and build. Please confirm details with Tricity Mitsubishi.</p></div>
    </section>`;
    $('againBtn').onclick=e=>{ e.preventDefault(); if (ORIGIN==='picker') history.back(); else showPicker(); };
    scrollTo(0,0);
  }
}
function advance(){
  if (state.qi < QS.length-1){ state.qi++; render(); }
  else { state.step='result'; render(); }
}
function goBack(){
  if (state.step==='result'){ state.step='q'; state.qi=QS.length-1; render(); return; }
  if (state.step==='q' && state.qi>0){ state.qi--; render(); return; }
  if (state.step==='q'){ state.step='intro'; render(); return; }
  leaveIntro();
}

window.addEventListener('DOMContentLoaded', async ()=>{
  $('backBtn').onclick=goBack;
  $('restartBtn').onclick=()=>{ if (confirm('Start the trim quiz over?')) showPicker(); };
  try {
    const [r, rf] = await Promise.all([fetch('/finder/trim-data.json'), fetch('/finder/finder-data.json').catch(()=>null)]);
    if (!r.ok) throw new Error('HTTP '+r.status);
    DATA = await r.json();
    try { if (rf && rf.ok) FIN = await rf.json(); } catch(e){ FIN = null; }
  } catch (err){
    $('app').innerHTML = `<section class="screen"><p class="lede">Couldn’t load trim details. Please refresh the page.</p></section>`;
    console.error(err); return;
  }
  const id = new URLSearchParams(location.search).get('model');
  try {
    const ref = document.referrer ? new URL(document.referrer) : null;
    if (ref && ref.origin===location.origin && /^\/finder\/?$/.test(ref.pathname)) ORIGIN = 'finder';
  } catch(e){}
  if (history.state && history.state.origin) ORIGIN = history.state.origin;
  if (id && modelById(id)) startModel(id); else showPicker();
  window.addEventListener('popstate', ()=>{
    const mid = new URLSearchParams(location.search).get('model');
    if (mid && modelById(mid)){ ORIGIN = (history.state && history.state.origin) || ORIGIN; startModel(mid, { noHistory:true }); }
    else showPicker({ noHistory:true });
  });
});
window.TrimCore = { questionsFor, recommend:(m,a)=>{ QS=questionsFor(m); return recommend(m,a); }, get DATA(){ return DATA; }, paymentsActive, weekly, payDisclaimer };
