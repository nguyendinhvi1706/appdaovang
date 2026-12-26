import type { Candle } from '../market/market.service';

/**
 * Nơi duy nhất tính chỉ báo. Hàm dạng dãy trả về đúng số phần tử của dãy vào, chỗ chưa đủ dữ liệu là null.
 * Hàm có đuôi Last chỉ trả giá trị cuối, dùng cùng một vòng tính nên hai cách luôn ra một kết quả.
 */
export type Series = (number | null)[];
type At = (i: number, v: number) => void;
const series = (n: number, walk: (at: At) => void): Series => { const out: Series = new Array(n).fill(null); walk((i, v) => { out[i] = v; }); return out; };
const last = (walk: (at: At) => void): number | null => { let x: number | null = null; walk((_, v) => { x = v; }); return x; };

// ---------- Đường trung bình ----------
/** Bắt đầu bằng trung bình cộng của `period` giá đầu tiên */
function walkEma(v: number[], period: number, at: At) {
  if (v.length < period) return;
  const k = 2 / (period + 1);
  let e = 0;
  for (let i = 0; i < period; i++) e += v[i];
  at(period - 1, (e /= period));
  for (let i = period; i < v.length; i++) at(i, (e = v[i] * k + e * (1 - k)));
}
export const ema = (v: number[], period: number) => series(v.length, (at) => walkEma(v, period, at));
export const emaLast = (v: number[], period: number) => last((at) => walkEma(v, period, at));

// ---------- RSI (cách làm trơn của Wilder, giống MT5 và TradingView) ----------
function walkRsi(v: number[], period: number, at: At) {
  if (v.length < period + 1) return;
  let up = 0, down = 0;
  for (let i = 1; i <= period; i++) { const d = v[i] - v[i - 1]; if (d > 0) up += d; else down -= d; }
  up /= period; down /= period;
  const put = (i: number) => at(i, down === 0 ? 100 : 100 - 100 / (1 + up / down));
  put(period);
  for (let i = period + 1; i < v.length; i++) {
    const d = v[i] - v[i - 1];
    up = (up * (period - 1) + Math.max(d, 0)) / period;
    down = (down * (period - 1) + Math.max(-d, 0)) / period;
    put(i);
  }
}
export const rsi = (v: number[], period = 14) => series(v.length, (at) => walkRsi(v, period, at));
export const rsiLast = (v: number[], period = 14) => last((at) => walkRsi(v, period, at));

// ---------- ATR ----------
const trueRange = (c: Candle[], i: number) => Math.max(c[i].high - c[i].low, Math.abs(c[i].high - c[i - 1].close), Math.abs(c[i].low - c[i - 1].close));
/**
 * Có hai cách tính ATR đều phổ biến và ra số khác nhau, đừng dùng lẫn:
 *  - atr: trung bình cộng, là cách của MT5. Trang Biến động, AI, luận điểm và trang Thị trường dùng cách này.
 *  - atrWilder: làm trơn dần, là cách của TradingView. Các chiến lược cổ điển ở trang Backtest dùng cách này.
 */
export const atrLast = (c: Candle[], period = 14): number | null => (c.length < period + 1 ? null : atrAt(c, c.length - 1, period));
function atrAt(c: Candle[], i: number, period: number): number {
  let sum = 0;
  for (let k = i - period + 1; k <= i; k++) sum += trueRange(c, k);
  return sum / period;
}
export const atr = (c: Candle[], period = 14): Series => c.map((_, i) => (i < period ? null : atrAt(c, i, period)));
export const atrWilder = (c: Candle[], period = 14) => series(c.length, (at) => {
  if (c.length <= period) return;
  let a = 0;
  for (let i = 1; i <= period; i++) a += trueRange(c, i);
  at(period, (a /= period));
  for (let i = period + 1; i < c.length; i++) at(i, (a = (a * (period - 1) + trueRange(c, i)) / period));
});

// ---------- MACD và Bollinger ----------
/** Đường tín hiệu là EMA như TradingView. MT5 vẽ đường này bằng trung bình cộng nên hơi khác. */
export function macd(v: number[], fast = 12, slow = 26, signal = 9): { macd: Series; signal: Series; hist: Series } {
  const f = ema(v, fast), s = ema(v, slow), line = v.map((_, i) => (f[i] == null || s[i] == null ? null : f[i]! - s[i]!));
  const from = line.findIndex((x) => x != null), sig: Series = new Array(v.length).fill(null);
  if (from >= 0) ema(line.slice(from) as number[], signal).forEach((x, i) => { sig[from + i] = x; });
  return { macd: line, signal: sig, hist: line.map((x, i) => (x == null || sig[i] == null ? null : x - sig[i]!)) };
}
/** Dải giá quanh trung bình cộng, rộng `width` lần độ lệch chuẩn */
export function bollinger(v: number[], period = 20, width = 2): { mid: Series; up: Series; low: Series } {
  const mid: Series = [], up: Series = [], low: Series = [];
  for (let i = 0; i < v.length; i++) {
    if (i < period - 1) { mid.push(null); up.push(null); low.push(null); continue; }
    let m = 0, q = 0;
    for (let k = i - period + 1; k <= i; k++) m += v[k];
    m /= period;
    for (let k = i - period + 1; k <= i; k++) q += (v[k] - m) ** 2;
    const d = width * Math.sqrt(q / period);
    mid.push(m); up.push(m + d); low.push(m - d);
  }
  return { mid, up, low };
}

// ---------- Fisher Transform ----------
export type FisherPoint = { time: number; fisher: number; signal: number };
export type CyclicalExtreme = { time: number; type: 'high' | 'low'; fisher: number };

/**
 * Fisher Transform (John Ehlers, "Cybernetic Analysis for Stocks and Futures") — công thức công
 * khai, không phải hộp đen. Chuẩn hóa vị trí giá trong N nến gần nhất về đường cong Gauss, làm
 * NHỌN các điểm đảo chiều theo chu kỳ — rõ ràng và dứt khoát hơn RSI/Stochastic (vốn dễ "phẳng lì"
 * khi giá đi ngang lâu ở vùng quá mua/quá bán). Đây là lấy cảm hứng từ ý tưởng "điểm cực trị theo
 * chu kỳ" kiểu KCX của CRAZII, nhưng công thức hoàn toàn minh bạch, tự kiểm chứng được.
 */
export function fisherTransform(c: Candle[], period = 10): FisherPoint[] {
  const out: FisherPoint[] = [];
  let value = 0;
  let fisher = 0;
  for (let i = 0; i < c.length; i++) {
    if (i < period - 1) {
      out.push({ time: c[i].time, fisher: 0, signal: 0 });
      continue;
    }
    const window = c.slice(i - period + 1, i + 1);
    const hi = Math.max(...window.map((x) => x.high));
    const lo = Math.min(...window.map((x) => x.low));
    const mid = (c[i].high + c[i].low) / 2;
    const raw = hi === lo ? 0 : 2 * ((mid - lo) / (hi - lo) - 0.5);
    value = 0.33 * raw + 0.67 * value;
    value = Math.max(-0.999, Math.min(0.999, value));
    const prevFisher = fisher;
    fisher = 0.5 * Math.log((1 + value) / (1 - value)) + 0.5 * prevFisher;
    // Đường tín hiệu = Fisher của chính nó, trễ 1 nến (cách dùng chuẩn của Ehlers)
    out.push({ time: c[i].time, fisher: +fisher.toFixed(4), signal: +prevFisher.toFixed(4) });
  }
  return out;
}

/** Điểm cực trị theo chu kỳ: Fisher cắt qua đường tín hiệu NGAY TỪ vùng cực trị (|Fisher| vượt ngưỡng trước khi cắt) */
export function detectCyclicalExtremes(points: FisherPoint[], threshold = 1.2): CyclicalExtreme[] {
  const out: CyclicalExtreme[] = [];
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const cur = points[i];
    if (prev.fisher <= prev.signal && cur.fisher > cur.signal && prev.fisher < -threshold) {
      out.push({ time: cur.time, type: 'low', fisher: cur.fisher }); // cực trị đáy → khả năng đảo chiều tăng
    }
    if (prev.fisher >= prev.signal && cur.fisher < cur.signal && prev.fisher > threshold) {
      out.push({ time: cur.time, type: 'high', fisher: cur.fisher }); // cực trị đỉnh → khả năng đảo chiều giảm
    }
  }
  return out;
}

/** Swing high/low gần nhất làm hỗ trợ/kháng cự thô */
export function swingLevels(candles: Candle[], lookback = 3) {
  const highs: number[] = [], lows: number[] = [];
  for (let i = lookback; i < candles.length - lookback; i++) {
    const w = candles.slice(i - lookback, i + lookback + 1);
    if (candles[i].high === Math.max(...w.map((c) => c.high))) highs.push(candles[i].high);
    if (candles[i].low === Math.min(...w.map((c) => c.low))) lows.push(candles[i].low);
  }
  return {
    resistances: [...new Set(highs.slice(-5))].sort((a, b) => b - a),
    supports: [...new Set(lows.slice(-5))].sort((a, b) => b - a),
  };
}
