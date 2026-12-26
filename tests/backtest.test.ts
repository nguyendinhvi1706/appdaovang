import { runBacktest } from '../apps/api/src/backtest/backtest.engine';
import { BacktestService } from '../apps/api/src/backtest/backtest.service';
import { costInR, costsOf } from '../apps/api/src/backtest/costs';
import { ComputeService } from '../apps/api/src/compute/compute.service';
import { toBlocks } from '../apps/api/src/data/block';
import { group } from '../apps/api/src/data/frames';
import { detectEqualLevels, detectSwings } from '../apps/api/src/smc/smc.engine';
import { SLIP_BP, SPREAD_BP } from '../apps/api/src/daily/us-open';
import { Candle, walk } from './walk';
const ok = (c: boolean, m: string) => { console.log(c ? 'ok -' : 'FAIL -', m); if (!c) process.exitCode = 1; };
const near = (a: number, b: number, e = 0.0006) => Math.abs(a - b) <= e;
const fails = (p: Promise<any>) => p.then(() => null, (e) => e);
const base: any = { strategy: 'ema_cross', emaFast: 9, emaSlow: 21, rsiPeriod: 14, rsiLower: 30, rsiUpper: 70, atrPeriod: 14, slAtrMult: 1.5, rr: 2, riskPercent: 1, initialBalance: 1000, fisherPeriod: 10, fisherThreshold: 1.2, grid369Unit: 100, grid369Anchor: 0 };
const gold = costsOf('XAUUSD'), c = walk(12000, 900, 7);

// ---------- Phí ----------
ok(gold.spreadBp === SPREAD_BP && gold.slipBp === SLIP_BP, 'vàng dùng chung một mức phí với luật phiên Mỹ');
ok(near(gold.spreadBp * 1e-4 * 3650, 0.3, 0.001) && near(gold.slipBp * 1e-4 * 3650, 0.2, 0.001), 'ở giá 3.650$: spread 0,30$ và trượt giá 0,20$ như trang Kiểm định');
ok(near(costInR(gold, 3650, 5, 2), (0.2993 + 0.2008 * 2) / 5), 'cắt lỗ 5$, vào thị trường rồi chạm cắt lỗ: mất 0,14R tiền phí');
ok(costInR(undefined, 3650, 5, 2) === 0 && costInR(gold, 3650, 0, 2) === 0, 'không có phí hoặc không có cắt lỗ thì phí bằng 0');

const strategies = ['ema_cross', 'rsi_reversion', 'smc_bos', 'cyclical_extreme', 'grid_369', 'live_smc', 'live_sk', 'live_ict'];
let trades = 0, bad: string[] = [];
for (const strategy of strategies) {
  const free = runBacktest(c, { ...base, strategy }), net = runBacktest(c, { ...base, strategy, costs: gold }), entry = strategy.startsWith('live_') ? 0 : 1;
  trades += net.trades.length;
  if (JSON.stringify(free.stats) !== JSON.stringify(free.gross)) bad.push(`${strategy}: không phí mà trước và sau khác nhau`);
  if (JSON.stringify(net.gross) !== JSON.stringify(free.stats)) bad.push(`${strategy}: số "trước phí" khác lúc chạy không phí`);
  if (net.trades.length !== free.trades.length) bad.push(`${strategy}: phí làm đổi số lệnh`);
  net.trades.forEach((t, i) => {
    const f = free.trades[i], want = costInR(gold, t.entryPrice, Math.abs(t.entryPrice - t.sl), entry + (t.reason === 'TP' ? 0 : 1));
    if (t.entryTime !== f.entryTime || t.exitPrice !== f.exitPrice || !near(t.cost, want, 0.002) || !near(t.r, f.r - want, 0.003)) bad.push(`${strategy} lệnh ${i}: ${t.r} ≠ ${f.r} − ${want}`);
  });
  if (net.trades.length > 5 && !(net.stats.expectancyR < net.gross.expectancyR && net.stats.netProfit <= net.gross.netProfit)) bad.push(`${strategy}: trừ phí mà không kém đi`);
}
ok(!bad.length && trades > 500, `phí trừ đúng ở mọi lệnh của 8 chiến lược (${trades} lệnh) ${bad.slice(0, 3).join('; ')}`);

// ---------- Hàm cấu trúc viết lại cho nhanh phải ra y hệt cách viết cũ ----------
const slowSwings = (x: Candle[], lb = 2) => {
  const out: any[] = [];
  for (let i = lb; i < x.length - lb; i++) {
    const win = x.slice(i - lb, i + lb + 1);
    if (x[i].high === Math.max(...win.map((y) => y.high))) out.push({ index: i, time: x[i].time, price: x[i].high, kind: 'high' });
    if (x[i].low === Math.min(...win.map((y) => y.low))) out.push({ index: i, time: x[i].time, price: x[i].low, kind: 'low' });
  }
  return out;
};
const slowEqual = (x: Candle[], swings: any[]) => {
  const n = Math.min(x.length, 50), tol = (x.slice(-n).reduce((s, y) => s + (y.high - y.low), 0) / n) * 0.25, out: any[] = [];
  for (const kind of ['high', 'low']) {
    const pts = swings.filter((s) => s.kind === kind), used = new Set<number>();
    for (let i = 0; i < pts.length; i++) {
      if (used.has(i)) continue;
      const g = [pts[i]];
      for (let j = i + 1; j < pts.length; j++) if (!used.has(j) && Math.abs(pts[j].price - pts[i].price) <= tol && pts[j].index - pts[i].index <= 120) { g.push(pts[j]); used.add(j); }
      if (g.length < 2) continue;
      const price = g.reduce((s, y) => s + y.price, 0) / g.length, after = Math.max(...g.map((y) => y.index));
      if (!x.slice(after + 1).some((y) => (kind === 'high' ? y.close > price + tol : y.close < price - tol))) out.push({ kind: kind === 'high' ? 'EQH' : 'EQL', price: +price.toFixed(4), times: g.map((y) => y.time) });
    }
  }
  return out.slice(-8);
};
let same = true;
for (let k = 0; k < 40; k++) {
  const x = walk(60 + k * 55, 900, 100 + k, { vol: 1 + (k % 9) }).map((y) => (k % 3 ? y : { ...y, high: Math.round(y.high), low: Math.round(y.low) })); // làm tròn để có nhiều đỉnh đáy bằng nhau
  const a = detectSwings(x), b = slowSwings(x);
  if (JSON.stringify(a) !== JSON.stringify(b) || JSON.stringify(detectEqualLevels(x, a)) !== JSON.stringify(slowEqual(x, b))) same = false;
}
ok(same, 'đỉnh đáy và vùng bằng nhau trùng khớp cách tính cũ trên 40 chuỗi giá');

// ---------- Lượt chạy nền ----------
(async () => {
  const compute = new ComputeService(), hold: { go?: () => void } = {};
  let wait = false;
  const market: any = { deepCandles: async (_s: string, _i: string, n: number, onPage?: (p: number) => void) => { onPage?.(0.5); if (wait) await new Promise<void>((r) => { hold.go = r; }); return n < 100 ? c.slice(0, 20) : c.slice(-n); } };
  let store: any = null;
  const data: any = { forBacktest: async (_s: string, tf: string, n: number) => store?.(tf, n) ?? null };
  const svc = new BacktestService(market, compute, data), dto: any = { ...base, symbol: 'XAUUSD', interval: '15m', maxBars: 5000 };
  const until = async (id: string, user = 'u') => { for (let i = 0; i < 400; i++) { const j = svc.get(user, id); if (!['TAI', 'CHO', 'TINH'].includes(j.state)) return j; await new Promise((r) => setTimeout(r, 25)); } throw new Error('chờ mãi không xong'); };

  const a = svc.start('u', dto), done: any = await until(a.id);
  ok(a.state === 'TAI' && done.state === 'XONG' && done.result.stats.totalTrades > 20 && done.result.config.strategy === 'ema_cross', 'lượt chạy nền xong, có kết quả và cấu hình');
  ok(done.result.split.firstHalf.trades + done.result.split.secondHalf.trades === done.result.stats.totalTrades && done.result.candles.length === 3000, 'chia đôi đủ lệnh, biểu đồ chỉ nhận 3.000 nến cuối');
  ok((await fails(Promise.resolve().then(() => svc.get('nguoi-khac', a.id))))?.status === 404, 'người khác không xem được lượt chạy của mình');
  const old: any = await svc.run(dto);
  ok(JSON.stringify(old.stats) === JSON.stringify(done.result.stats), 'đường gọi cũ vẫn dùng được, cùng kết quả');

  wait = true;
  const b1 = svc.start('u', dto); await new Promise((r) => setTimeout(r, 20));
  ok(svc.get('u', b1.id).progress === 50, 'đang tải nến có báo tiến độ');
  wait = false; const release = hold.go!;
  const b2 = svc.start('u', dto); release();
  ok((await until(b1.id)).state === 'DUNG' && (await until(b2.id)).state === 'XONG', 'bấm chạy lần nữa thì bỏ lượt cũ');
  svc.cancel('nguoi-khac', b2.id);
  const few = await until(svc.start('u', { ...dto, maxBars: 50 }).id);
  ok(few.state === 'LOI' && /Không đủ dữ liệu nến/.test(few.error!), 'thiếu nến thì báo rõ lý do');
  for (let i = 0; i < 8; i++) await until(svc.start(`u${i}`, dto).id, `u${i}`);
  ok((svc as any).jobs.size <= 5, 'kết quả cũ được bỏ bớt, không phình bộ nhớ');

  // Đọc từ kho nến
  const direct: any = await svc.run({ ...dto, maxBars: 9000 });
  let asked: any[] = [];
  store = (tf: string, n: number) => { asked = [tf, n]; return { tf: tf === '30m' ? '15m' : tf, blocks: toBlocks(c, '15m') }; };
  const kept: any = await svc.run({ ...dto, maxBars: 9000 });
  ok(kept.source === 'kho' && direct.source === 'nguon' && asked.join() === '15m,9000' && JSON.stringify(kept.stats) === JSON.stringify(direct.stats) && JSON.stringify(kept.candles) === JSON.stringify(direct.candles), 'cùng số nến thì đọc từ kho hay tải từ nguồn đều ra một kết quả');
  const m30: any = await svc.run({ ...dto, interval: '30m', maxBars: 3000 }), byHand = runBacktest(group(c, '30m').slice(-3000), { ...base, costs: gold });
  ok(JSON.stringify(m30.stats) === JSON.stringify(byHand.stats) && m30.candleCount === 3000, 'khung 30 phút được gộp từ nến 15 phút trong kho');
  const long: any = await svc.run({ ...dto, strategy: 'grid_369', maxBars: 500000 }), full = runBacktest(c, { ...base, strategy: 'grid_369', costs: gold });
  ok(full.trades.length > 600 && long.trades.length === 300 && long.stats.totalTrades === full.trades.length && JSON.stringify(long.trades[299]) === JSON.stringify(full.trades[full.trades.length - 1]), `nhiều lệnh quá thì chỉ gửi 300 lệnh cuối, thống kê vẫn đủ ${full.trades.length} lệnh`);
  ok(long.equity.length <= 1500 && long.equity[0].value === 1000 && long.equity[long.equity.length - 1].value === full.stats.finalBalance, 'đường vốn được bớt điểm nhưng giữ đúng hai đầu');
  const poor = runBacktest(c, { ...base, strategy: 'grid_369', initialBalance: 10, costs: gold }), rate = +((poor.trades.filter((t) => t.r > 0).length / poor.trades.length) * 100).toFixed(1);
  ok(Math.abs(poor.stats.winRate - rate) < 0.2 && Math.abs(rate - full.stats.winRate) < 3, 'vốn cạn gần hết thì tỷ lệ thắng vẫn đúng, không đếm nhầm lệnh lãi vài xu thành lệnh thua');
  compute.onModuleDestroy();
})();
