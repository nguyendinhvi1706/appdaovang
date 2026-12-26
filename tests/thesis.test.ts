import { buildThesis, findSweep, liquidityPools, thesisToText } from '../apps/api/src/ai/thesis';
const ok = (c: boolean, m: string) => { console.log(c ? 'ok -' : 'FAIL -', m); if (!c) process.exitCode = 1; };
type C = { time: number; open: number; high: number; low: number; close: number };
const now = Date.UTC(2026, 10, 27, 12, 0) / 1000;
// H1: đi ngang quanh 3600 có 1 đáy rõ ở 3580 (nến 20), rồi nến 40 quét xuống 3572 và đóng cửa 3590, sau đó tăng mạnh phá đỉnh
function mk(path: number[], t0: number, dt: number, wick = 3): C[] {
  return path.map((c, i) => { const o = i ? path[i - 1] : c; return { time: t0 + i * dt, open: o, close: c, high: Math.max(o, c) + wick, low: Math.min(o, c) - wick }; });
}
const base: number[] = [];
for (let i = 0; i < 60; i++) base.push(3600 + Math.sin(i / 3) * 8);
base[20] = 3583; base[19] = 3592; base[21] = 3592; // đáy swing rõ ~3580 (low = 3580)
const h1 = mk(base, now - 60 * 3600, 3600);
h1[50] = { time: h1[50].time, open: 3596, high: 3598, low: 3572, close: 3591 }; // quét SSL 3580, đóng cửa quay lại
const m15: C[] = [];
// M15 sau cú quét: tạo swing high 3600 rồi phá lên 3615 → BOS/CHOCH tăng
const p15: number[] = [3590, 3594, 3600, 3596, 3592, 3595, 3605, 3612, 3618, 3620];
const pre15: number[] = []; for (let i = 0; i < 40; i++) pre15.push(3600 - i * 0.6);
const all15 = [...pre15, ...p15];
const t15 = h1[50].time - 40 * 900;
for (let i = 0; i < all15.length; i++) { const o = i ? all15[i - 1] : all15[i]; m15.push({ time: t15 + i * 900, open: o, close: all15[i], high: Math.max(o, all15[i]) + 1, low: Math.min(o, all15[i]) - 1 }); }
const sw = findSweep(h1, m15, 48, 3);
console.log(JSON.stringify(sw));
ok(!!sw && sw.side === 'SSL' && sw.closeBack, 'phát hiện quét SSL + đóng cửa quay lại');
ok(!!sw?.confirm && sw.confirm.time > sw.sweepTime, 'có CHoCH/BOS xác nhận SAU cú quét');
// Bóng nến không đóng cửa quay lại → không đạt điều kiện 2
const h1b = h1.map((c) => ({ ...c })); h1b[50] = { ...h1b[50], close: 3575 }; h1b[51] = { ...h1b[51], close: 3574, open: 3575, low: 3570, high: 3578 }; h1b[52] = { ...h1b[52], close: 3576, open: 3574, low: 3571, high: 3579 };
const swb = findSweep(h1b, m15, 48, 3);
ok(!swb || swb.level !== sw!.level || !swb.closeBack, 'chỉ có bóng/đóng cửa dưới vùng → cú quét đó không được tính là đủ điều kiện');

const d1 = mk(Array.from({ length: 120 }, (_, i) => 4300 - i * 6 + Math.sin(i) * 20), now - 120 * 86400, 86400, 15);
const h4 = mk(Array.from({ length: 120 }, (_, i) => 3800 - i * 1.6 + Math.sin(i / 2) * 10), now - 120 * 14400, 14400, 6);
const mac: any = {
  fredConfigured: true, time: '', errors: [],
  rates: { y2: { last: { date: '2026-11-26', value: 3.6 }, change5dBp: -12, history: [] }, real10: { last: { date: '2026-11-26', value: 1.9 }, change5dBp: -8, history: [] }, y10: null, breakeven10: null },
  dxy: { value: 99.1, change5dPct: -0.5, history: [], source: 'ICE-6 cặp' },
  surprises: [{ title: 'Core PCE Price Index m/m', time: new Date((now - 2 * 86400) * 1000).toISOString(), forecast: 0.3, actual: 0.2, unit: '%', diff: -0.1, tilt: 'DOVISH', fredSeries: 'PCEPILFE' }],
  upcoming: [{ title: 'Non-Farm Employment Change', country: 'USD', impact: 'High', time: new Date((now + 20 * 60) * 1000).toISOString(), forecast: '120K', previous: '100K' }],
  recent: [],
};
const t = buildThesis({ symbol: 'XAUUSD', price: 3618, h1: h1.concat(), h4, d1, m15, macro: mac, recentTrades: [{ result: 'LOSS', closedAt: new Date((now - 3600) * 1000) }, { result: 'LOSS', closedAt: new Date((now - 7200) * 1000) }], balance: 10000, now: now * 1000 });
console.log(thesisToText(t));
ok(t.dir === 'BULL', 'vĩ mô dovish + lợi suất thực giảm + DXY giảm → nghiêng TĂNG');
const f = Object.fromEntries(t.factors.map((x) => [x.key, x.score]));
ok(f.surprise === 1 && f.rateChannel === 1 && f.dxy === 1, 'surprise, kênh lãi suất, DXY đều +1 (không có dữ liệu tương quan → đủ điểm)');
ok(t.factors.filter((x) => x.key === 'rateChannel').length === 1 && !t.factors.some((x) => x.key === 'realYield' || x.key === 'rates'), '2Y và lợi suất thực gộp thành 1 yếu tố');
ok(f.structure === -1, 'cấu trúc H4/D1 giảm → −1 (mâu thuẫn), không bị bỏ qua');
ok(t.score === t.factors.reduce((s, x) => s + x.score, 0), 'tổng điểm = tổng từng yếu tố');
ok(t.standAside.find((s) => s.rule.startsWith('Sát giờ'))!.active, 'NFP trong 20 phút → bắt buộc đứng ngoài');
ok(t.standAside.find((s) => s.rule.startsWith('Đang cố gỡ'))!.active, '2 lệnh thua liền trong 24h → cảnh báo gỡ lệnh');
ok(t.mustStandAside, 'mustStandAside = true');
ok(!!t.plan && t.plan.invalidation! < t.price, 'mức vô hiệu của luận điểm tăng nằm dưới giá');
ok(t.plan!.lossUsd! <= 10000 * t.plan!.riskPct / 100 + 0.01 || t.plan!.lot === 0.01, 'khối lượng không vượt % rủi ro');
// không có dữ liệu FRED → các yếu tố vĩ mô = 0, ghi rõ thiếu dữ liệu
const t2 = buildThesis({ symbol: 'XAUUSD', price: 3618, h1, h4, d1, m15, macro: { ...mac, fredConfigured: false, rates: { y2: null, real10: null, y10: null, breakeven10: null }, dxy: null, surprises: [] }, recentTrades: [], balance: null, now: now * 1000 });
ok(t2.factors.filter((x) => ['rateChannel', 'dxy', 'surprise'].includes(x.key)).every((x) => x.score === 0), 'thiếu FRED → yếu tố vĩ mô = 0');
ok(t2.dataGaps.some((g) => g.includes('FRED')), 'báo thiếu FRED_API_KEY');
const pools = liquidityPools(h4, 3618);
ok(pools.bsl.every((x) => x > 3618) && pools.ssl.every((x) => x < 3618), 'BSL trên giá, SSL dưới giá');

// ---- trọng số theo tương quan ----
const days = d1.map((c) => new Date(c.time * 1000).toISOString().slice(0, 10));
const goldRet = d1.map((c, i) => (i ? c.close / d1[i - 1].close - 1 : 0));
// lợi suất thực "đúng chiều": giảm khi vàng tăng (r ≈ −1); "sai chiều": cùng chiều với vàng (r ≈ +1)
let v = 2; const ryGood = days.map((d, i) => ({ date: d, value: (v -= goldRet[i] * 10) }));
v = 2; const ryBad = days.map((d, i) => ({ date: d, value: (v += goldRet[i] * 10) }));
const withRy = (hist: any[]) => ({ ...mac, upcoming: [], rates: { ...mac.rates, real10: { ...mac.rates.real10, history: hist } } });
const tg = buildThesis({ symbol: 'XAUUSD', price: 3618, h1, h4, d1, m15, macro: withRy(ryGood), recentTrades: [], balance: null, now: now * 1000 });
const tb = buildThesis({ symbol: 'XAUUSD', price: 3618, h1, h4, d1, m15, macro: withRy(ryBad), recentTrades: [], balance: null, now: now * 1000 });
const rc = (t: any) => t.factors.find((x: any) => x.key === 'rateChannel');
console.log('r tốt', tg.correlations.realYield, 'điểm', rc(tg).score, '| r sai chiều', tb.correlations.realYield, 'điểm', rc(tb).score);
ok(tg.correlations.rateWeight === 1 && rc(tg).score === 1, 'tương quan đúng chiều (r ≤ −0.2) → kênh lãi suất đủ 1 điểm');
ok(tb.correlations.rateWeight === 0.5 && rc(tb).score === 0.5, 'tương quan sai chiều → kênh lãi suất chỉ ½ điểm');
ok(tb.score === tb.factors.reduce((s: number, x: any) => s + x.score, 0), 'tổng điểm có ½ vẫn khớp');
// 2Y giảm nhưng lợi suất thực tăng → kênh lãi suất = 0
const mix = { ...mac, upcoming: [], rates: { ...mac.rates, y2: { ...mac.rates.y2, change5dBp: -12 }, real10: { ...mac.rates.real10, change5dBp: 9 } } };
const tm = buildThesis({ symbol: 'XAUUSD', price: 3618, h1, h4, d1, m15, macro: mix, recentTrades: [], balance: null, now: now * 1000 });
ok(rc(tm).bear === undefined && tm.factors.find((x: any) => x.key === 'rateChannel')!.score === 0, '2Y và lợi suất thực ngược chiều → kênh lãi suất = 0');
// ---- lực không nhạy lãi suất ----
const iso = (d: number) => new Date((now + d * 86400) * 1000).toISOString();
const ts = buildThesis({ symbol: 'XAUUSD', price: 3618, h1, h4, d1, m15, macro: { ...mac, upcoming: [] }, recentTrades: [], balance: null, now: now * 1000, nonRate: { dir: 'SUPPORT', note: 'Căng thẳng Trung Đông', setAt: iso(-1), expiresAt: iso(6) } });
const nrf = (t: any) => t.factors.find((x: any) => x.key === 'nonRate');
ok(ts.dir === 'BULL' && nrf(ts).score === 1, 'lực hỗ trợ vàng → +1 cho luận điểm tăng');
const tp = buildThesis({ symbol: 'XAUUSD', price: 3618, h1, h4, d1, m15, macro: { ...mac, upcoming: [] }, recentTrades: [], balance: null, now: now * 1000, nonRate: { dir: 'PRESSURE', note: '', setAt: iso(-1), expiresAt: iso(6) } });
ok(nrf(tp).score === -1 || tp.dir !== 'BULL', 'lực gây áp lực → −1 cho luận điểm tăng');
const te = buildThesis({ symbol: 'XAUUSD', price: 3618, h1, h4, d1, m15, macro: { ...mac, upcoming: [] }, recentTrades: [], balance: null, now: now * 1000, nonRate: { dir: 'SUPPORT', note: '', setAt: iso(-10), expiresAt: iso(-3) } });
ok(nrf(te).score === 0 && te.nonRate!.expired && /hết hạn/.test(nrf(te).state), 'đánh giá hết hạn → 0 điểm, báo cần cập nhật');
