import { ComputeService, Stopped } from '../apps/api/src/compute/compute.service';
import { pack, unpack } from '../apps/api/src/compute/pack';
import { runBacktest } from '../apps/api/src/backtest/backtest.engine';
import { walk } from './walk';
const ok = (c: boolean, m: string) => { console.log(c ? 'ok -' : 'FAIL -', m); if (!c) process.exitCode = 1; };
const fails = (p: Promise<any>) => p.then(() => null, (e) => e);

const cfg: any = { strategy: 'live_smc', emaFast: 9, emaSlow: 21, rsiPeriod: 14, rsiLower: 30, rsiUpper: 70, atrPeriod: 14, slAtrMult: 1.5, rr: 2, riskPercent: 1, initialBalance: 1000, fisherPeriod: 10, fisherThreshold: 1.2, grid369Unit: 100, grid369Anchor: 0, costs: { spreadBp: 0.82, slipBp: 0.55 } };
const candles = walk(5000, 900, 1), big = walk(40000, 900, 2);

(async () => {
  ok(JSON.stringify(unpack(pack(candles))) === JSON.stringify(candles), 'đóng gói nến không mất số nào');
  const svc = new ComputeService();

  // Luồng chính vẫn chạy trong lúc tính
  let worst = 0, last = Date.now(), seen: number[] = [];
  const beat = setInterval(() => { worst = Math.max(worst, Date.now() - last); last = Date.now(); }, 5);
  const r = await svc.run('backtest', { candles: pack(candles), cfg }, { onProgress: (p) => seen.push(p) });
  worst = Math.max(worst, Date.now() - last); // tính luôn đoạn khựng ngay trước khi xong
  clearInterval(beat);
  const { data, ...rest } = r;
  ok(JSON.stringify(rest) === JSON.stringify(runBacktest(candles, cfg)) && data.count === 5000 && data.tail.length === 3000, `luồng riêng ra đúng kết quả như tính thẳng (${r.stats.totalTrades} lệnh)`);
  ok(worst < 250, `luồng chính không bị chặn (khựng lâu nhất ${worst} ms)`);

  // Xếp hàng, mỗi lúc một lượt
  const log: string[] = [];
  const job = (n: string, c = candles, opts = {}) => svc.run('backtest', { candles: pack(c), cfg }, { onStart: () => log.push(`${n}+`), ...opts }).then((x) => { log.push(`${n}-`); return x; });
  await Promise.all([job('a'), job('b'), job('c')]);
  ok(log.join(' ') === 'a+ a- b+ b- c+ c-', `mỗi lúc một lượt, đúng thứ tự (${log.join(' ')})`);

  // Dừng lượt đang chạy và lượt đang chờ
  const s1 = new AbortController(), s2 = new AbortController();
  const p1 = fails(job('x', big, { signal: s1.signal, onStart: () => setTimeout(() => s1.abort(), 50) })), p2 = fails(job('y', big, { signal: s2.signal })), p3 = job('z');
  s2.abort();
  const [e1, e2, z] = await Promise.all([p1, p2, p3]);
  ok(e1 instanceof Stopped && e2 instanceof Stopped && z.stats.totalTrades === r.stats.totalTrades, 'dừng được lượt đang chạy và đang chờ, lượt sau vẫn chạy tiếp');

  const slow = await fails(job('quá giờ', big, { limitMs: 60 }));
  ok(slow?.status === 408, 'quá hạn giờ thì dừng và báo');

  const many = Array.from({ length: 8 }, () => fails(job('n', big, { limitMs: 30 })));
  ok((await Promise.all(many)).filter((e) => e?.status === 429).length === 1, 'chờ quá đông thì từ chối, không dồn thêm');

  const bad = await fails(svc.run('thesis', { h1: pack(candles.slice(0, 10)), h4: pack([]), d1: pack([]), y2: [], real10: [], dxy: [] }));
  ok(/Thiếu dữ liệu nến/.test(bad?.message), 'lỗi trong luồng riêng được báo lại, máy chủ không chết');
  ok((await job('sau lỗi')).stats.totalTrades === r.stats.totalTrades, 'sau khi lỗi vẫn chạy được lượt mới');

  const w1 = fails(job('t1', big)), w2 = fails(job('t2', big));
  svc.onModuleDestroy();
  ok([await w1, await w2].every((e) => e instanceof Stopped), 'tắt máy chủ thì dừng hết');
  setTimeout(() => { console.log('FAIL - còn thứ gì đó giữ tiến trình không thoát'); process.exit(1); }, 5000).unref();
})();
