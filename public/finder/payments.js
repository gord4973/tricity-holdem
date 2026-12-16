// Shared weekly-payment math and disclaimer for the finder match cards (finder.js) and the trim tool (trim.js).
// One basis everywhere: MSRP + freight & PDI + A/C charge + tire duty + EHF + documentation fee, $0 down,
// each model's Mitsubishi Canada BC finance rate and term from finder-data.json.
(function(){
  function weeklyPayment(principal, aprPercent, termMonths, ppy){
    const n = termMonths * ppy / 12;
    const r = (aprPercent/100) / ppy;
    if (!r) return principal / n;
    return principal * r / (1 - Math.pow(1+r, -n));
  }
  function docFee(data, model){
    const f = data.finance || {}, mf = model.finance || {};
    return (mf.docFee != null ? mf.docFee : (f.docFee || 0));
  }
  function feesFor(data, model){
    const mf = model.finance || {};
    return (mf.freightPdi || 0) + (mf.acCharge || 0) + (mf.tireDuty || 0) + (mf.ehf || 0) + docFee(data, model);
  }
  function amountFor(data, model, trim){
    const f = data.finance || {};
    const msrp = trim ? trim.msrp : model.startingMsrp;
    return msrp + feesFor(data, model) - (f.downPayment || 0);
  }
  function weeklyFor(data, model, trim){
    const f = data.finance || {}, mf = model.finance || {};
    return weeklyPayment(amountFor(data, model, trim), mf.aprPercent, mf.termMonths, f.paymentsPerYear || 52);
  }
  function offerActive(data, model, now){
    const mf = model.finance || {}, exp = mf.offerExpiry || (data.finance || {}).offerExpiry;
    if (!mf.aprPercent || !mf.termMonths || !exp) return false;
    return (now || new Date()) <= new Date(exp + 'T23:59:59-08:00');
  }
  const plain = n => '$' + Number(n).toLocaleString('en-CA', { minimumFractionDigits: Number.isInteger(n)?0:2, maximumFractionDigits: 2 });
  function basisLine(data, model){
    const f = data.finance || {}, mf = model.finance || {}, ppy = f.paymentsPerYear || 52;
    const n = Math.round(mf.termMonths * ppy / 12);
    return `${model.yearLabel ? model.yearLabel+' '+model.name+': ' : ''}MSRP + freight & PDI (${plain(mf.freightPdi||0)}) + A/C charge (${plain(mf.acCharge||0)}) + tire duty (${plain(mf.tireDuty||0)}) + EHF (${plain(mf.ehf||0)}) + documentation fee (${plain(docFee(data, model))}), at ${mf.aprPercent}% APR over ${mf.termMonths} months (${n} weekly payments).`;
  }
  // Plain-text disclaimer for one or more models.
  function disclaimer(data, models){
    const f = data.finance || {};
    const loyal = [...new Set(models.map(m => (m.finance||{}).loyaltyNote).filter(Boolean).map(s => String(s).split(/(?<=\.)\s/)[0]))];
    return `\u2020Weekly payments are estimates for comparison purposes only. They include freight & PDI, the A/C charge, tire duty, EHF and the documentation fee, `+
      `but do not include applicable taxes or other fees (such as licensing, insurance and registration). `+
      models.map(m => basisLine(data, m)).join(' ') +
      ` $${f.downPayment||0} down, on approved credit, using Mitsubishi Canada BC finance rates valid ${f.offerWindowLabel || 'November 3\u201330, 2026'}.`+
      (loyal.length ? ' '+loyal.join(' ') : '') +
      ` Employee price adjustments are not included. Dealer may sell for less. Rates and programs can change. See dealer for details.`;
  }
  window.FinderPay = { weeklyPayment, docFee, feesFor, amountFor, weeklyFor, offerActive, basisLine, disclaimer };
})();
