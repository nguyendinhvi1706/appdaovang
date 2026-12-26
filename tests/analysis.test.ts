import { buildFacts, factsToText, validateReply } from '../apps/api/src/ai/analysis';
// random walk có seed để tái lập
let seed = 42; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
function walk(n: number, start: number, step: number, t0: number, dt: number) {
  const out = []; let p = start;
  for (let i = 0; i < n; i++) { const o = p; const c = o + (rnd() - 0.5) * step * 2; const h = Math.max(o, c) + rnd() * step; const l = Math.min(o, c) - rnd() * step; out.push({ time: t0 + i * dt, open: o, high: h, low: l, close: c }); p = c; }
  return out;
}
const d1 = walk(488, 4300, 45, 1736812800, 86400); // giảm dần ngẫu nhiên
const last = d1[d1.length - 1].close;
const h1 = walk(354, last - 20, 12, 1794175200, 3600);
const price = h1[h1.length - 1].close + 1;
const f = buildFacts({ symbol: 'XAUUSD', h1, d1, spot: { price, bid: price - 0.33, ask: price + 0.33 }, balance: 1000, currency: 'USD', question: 'Risk 2% thì lot bao nhiêu với SL 30 pips?' });
console.log(factsToText(f));
// kiểm tra bất biến
const assert = (c: boolean, m: string) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok -', m); };
assert(f.resistances.every((l) => l.price > f.price), 'kháng cự đều trên giá');
assert(f.supports.every((l) => l.price < f.price), 'hỗ trợ đều dưới giá');
assert(f.resistances.every((l) => Math.abs(l.distPips - Math.round((l.price - f.price) / 0.1)) <= 1), 'pips = $ × 10 cho vàng');
for (const s of f.scenarios) {
  assert(s.riskUsd >= 1.5 * f.atrH1! - 0.01 && s.riskUsd <= 3 * f.atrH1! + 0.01, `${s.side}: SL trong khoảng 1.5–3 ATR`);
  assert(s.side === 'BUY' ? s.sl < s.entry && s.tp1 > s.entry : s.sl > s.entry && s.tp1 < s.entry, `${s.side}: SL/TP đúng phía`);
  if (s.lot && !s.overRisk) assert(s.lossAtSlUsd! <= 10.0001, `${s.side}: lỗ khi chạm SL ≤ 1% của 1000$ (=${s.lossAtSlUsd})`);
}
assert(f.lotCalc?.lot === 0.06, `lot cho 1000$ risk 2% SL 30 pips = 0.06 (được ${f.lotCalc?.lot})`);
// câu trả lời sai thật của AI lúc nãy (đã thay số theo FACTS giả lập để test cơ chế)
const r0 = f.resistances[0];
const bad = `Kháng cự gần ${r0.price} cách +${r0.distUsd} pips. RSI 37.3 cho thấy mức quá bán. Dải ±5% (≈ ±182 pips). SL 3550. \\[ \\text{Lot} = \\frac{200}{30 \\times 10} = 0.67 \\text{ lot} \\] Lot = 0.67`;
const issues = validateReply(bad, { ...f, h1: { ...f.h1!, rsi14: 55.7 }, d1: { ...f.d1!, rsi14: 37.3 } }, 'Phân tích XAUUSD');
console.log(issues);
assert(issues.some((i) => i.includes('pips')), 'bắt lỗi pips sai đơn vị');
assert(issues.some((i) => i.includes('quá bán')), 'bắt lỗi nhãn quá bán');
assert(issues.some((i) => i.includes('LaTeX')), 'bắt LaTeX');
assert(issues.some((i) => i.includes('0.67')), 'bắt lot sai');
const s = f.scenarios[0];
const good = `Giá ${f.price}. Kháng cự ${r0.price} cách ${r0.distPips} pips. Kịch bản ${s.side}: entry ${s.entry}, SL ${s.sl} (${s.riskPips} pips), TP1 ${s.tp1}. Lot ${f.lotCalc!.lot} lot. RSI H1 ${f.h1!.rsi14}.`;
const gi = validateReply(good, f, 'Risk 2% thì lot bao nhiêu với SL 30 pips?');
assert(gi.length === 0, 'câu trả lời đúng không bị bắt nhầm ' + JSON.stringify(gi));
const big = buildFacts({ symbol: 'XAUUSD', h1, d1, spot: { price }, balance: 20000, currency: 'USD' });
for (const s of big.scenarios) assert(!s.overRisk && s.lossAtSlUsd! <= 200.0001 && s.lossAtSlUsd! > 150, `20k$: lot ${s.lot} mất ${s.lossAtSlUsd}$ ≈ 1%`);
const fx = buildFacts({ symbol: 'EURUSD', h1: walk(200, 1.08, 0.002, 0, 3600), d1: walk(300, 1.1, 0.006, 0, 86400), spot: null, balance: 5000, currency: 'USD' });
assert(validateReply(`R:R 1:1.5, giá ${fx.price}`, fx).length === 0, 'FX: không bắt nhầm tỉ lệ R:R');
