/** Chỉ báo: so với cách tính ngây thơ viết lại từ định nghĩa, và với bảng số đã biết */
import { readdirSync, readFileSync } from 'fs';
import * as rounded from '../apps/api/src/ai/indicators';
import { atr, atrLast, atrWilder, bollinger, ema, emaLast, macd, rsi, rsiLast, Series } from '../apps/api/src/data/indicators';
import { chartOf, rowOf } from '../apps/api/src/data/view';
import { walk } from './walk';
const ok = (c: boolean, m: string) => { console.log(c ? 'ok -' : 'FAIL -', m); if (!c) process.exitCode = 1; };
const near = (a: number | null, b: number | null, e = 1e-9) => (a == null || b == null ? a === b : Math.abs(a - b) <= e);
const same = (a: Series, b: Series, e?: number) => a.length === b.length && a.every((x, i) => near(x, b[i], e));

// Bảng RSI 14 trong tài liệu gốc của Wilder, được chép lại ở rất nhiều nơi
const closes = [44.3389, 44.0902, 44.1497, 43.6124, 44.3278, 44.8264, 45.0955, 45.4245, 45.8433, 46.0826, 45.8931, 46.0328, 45.614, 46.282, 46.282, 46.0028, 46.0328, 46.4116, 46.2222, 45.6439];
ok(rsi(closes).slice(14).every((x, i) => near(x, [70.53, 66.32, 66.55, 69.41, 66.36, 57.97][i], 0.06)), 'RSI khớp bảng số mẫu của Wilder');

const c = walk(900, 3600, 9), v = c.map((x) => x.close), n = v.length, mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
const slowEma = (x: number[], p: number): Series => { const k = 2 / (p + 1); let e = 0; return x.map((y, i) => (i < p - 1 ? null : (e = i === p - 1 ? mean(x.slice(0, p)) : e + k * (y - e)))); };
ok([5, 20, 50, 200].every((p) => same(ema(v, p), slowEma(v, p), 1e-6)), 'EMA bốn chu kỳ');
const m = macd(v), f = slowEma(v, 12), s = slowEma(v, 26), line = v.map((_, i) => (s[i] == null ? null : f[i]! - s[i]!)), sig = slowEma(line.slice(25) as number[], 9);
ok(same(m.macd, line, 1e-6) && same(m.signal.slice(25), sig, 1e-6) && m.hist.every((h, i) => near(h, m.signal[i] == null ? null : m.macd[i]! - m.signal[i]!)), 'MACD 12 26 9: hiệu hai EMA, đường tín hiệu bắt đầu đúng chỗ, cột bằng hiệu hai đường');
const b = bollinger(v);
ok(v.every((_, i) => { if (i < 19) return b.mid[i] == null && b.up[i] == null; const w = v.slice(i - 19, i + 1), q = mean(w), d = 2 * Math.sqrt(mean(w.map((x) => (x - q) ** 2))); return near(b.mid[i], q, 1e-7) && near(b.up[i], q + d, 1e-7) && near(b.low[i], q - d, 1e-7); }), 'Bollinger 20 và 2 lần độ lệch chuẩn');
const tr = c.map((x, i) => (i ? Math.max(x.high, c[i - 1].close) - Math.min(x.low, c[i - 1].close) : 0));
ok(atr(c).every((x, i) => near(x, i < 14 ? null : mean(tr.slice(i - 13, i + 1)), 1e-8)), 'ATR trung bình cộng, kiểu MT5');
let w = 0;
ok(atrWilder(c).every((x, i) => near(x, i < 14 ? null : (w = i === 14 ? mean(tr.slice(1, 15)) : (w * 13 + tr[i]) / 14), 1e-8)), 'ATR làm trơn dần, kiểu TradingView');

let last = true;
for (let k = 0; k < 230; k += 7) { const x = c.slice(0, k), y = x.map((z) => z.close), end = (a: Series) => a[a.length - 1] ?? null; if (emaLast(y, 20) !== end(ema(y, 20)) || rsiLast(y) !== end(rsi(y)) || atrLast(x) !== end(atr(x))) last = false; }
ok(last, 'hàm lấy giá trị cuối trùng với phần tử cuối của dãy, kể cả khi thiếu nến');
ok(rounded.ema(v, 20) === +emaLast(v, 20)!.toFixed(4) && rounded.rsi(v) === +rsiLast(v)!.toFixed(1) && rounded.atr(c) === +atrLast(c)!.toFixed(4) && rounded.ema([1, 2], 20) === null, 'bản dùng cho AI chỉ là bản làm tròn');
ok(rsiLast(Array.from({ length: 40 }, (_, i) => 100 + i)) === 100 && [ema([], 5), rsi([1, 2]), macd([1, 2]).hist, bollinger([1]).mid].every((x) => x.every((y) => y == null)), 'giá chỉ tăng thì RSI bằng 100, dãy rỗng hoặc quá ngắn không lỗi');

const view = chartOf(c, 100);
ok(view.bars.length === 100 && Object.values(view.ind).every((x) => x.length === 100) && view.ind.ema200.every((x) => x != null) && view.bars[99][4] === v[n - 1], 'biểu đồ nhận đủ 100 nến, chỉ báo đã tính sẵn từ các nến trước đó');
const row = rowOf('1h', c)!, up = b.up[n - 1]!, low = b.low[n - 1]!;
ok(row.boll === Math.round(((v[n - 1] - low) / (up - low)) * 100) && row.atr === +atrLast(c)!.toFixed(2) && rowOf('1d', c.slice(0, 30)) === null, 'bảng theo khung giờ dùng cùng số, thiếu nến thì bỏ trống');

// Từ nay công thức chỉ được nằm một chỗ
const src = '../apps/api/src', copies = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((x) => x.endsWith('.ts') && x !== 'data/indicators.ts' && /2 \/ \(\w+ \+ 1\)|100 - 100 \/ \(1 \+/.test(readFileSync(`${src}/${x}`, 'utf8')));
ok(!copies.length, `không còn bản chép nào của công thức EMA, RSI ${copies.join(', ')}`);
