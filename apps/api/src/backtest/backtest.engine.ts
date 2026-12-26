import { Candle } from '../market/market.service';
import { detectStructure, detectSwings } from '../smc/smc.engine';
import { detectCyclicalExtremes, fisherTransform } from '../ai/indicators';
import { Costs, costInR } from './costs';
import { decideIctSetup, decideLiveSetup } from './live-setup.strategy';

export type StrategyId =
  | 'ema_cross' | 'rsi_reversion' | 'smc_bos' | 'cyclical_extreme' | 'grid_369'
  | 'live_smc' | 'live_sk' | 'live_ict';

export type BacktestConfig = {
  strategy: StrategyId;
  emaFast: number;
  emaSlow: number;
  rsiPeriod: number;
  rsiLower: number;
  rsiUpper: number;
  atrPeriod: number;
  slAtrMult: number;   // SL = ATR × hệ số
  rr: number;          // TP = RR × khoảng SL
  riskPercent: number; // % vốn rủi ro mỗi lệnh
  initialBalance: number;
  fisherPeriod: number;    // Cyclical Extreme (Fisher Transform)
  fisherThreshold: number;
  grid369Unit: number;     // Lưới 369: chu kỳ lặp lại (đơn vị giá, VD 100 cho XAUUSD theo đúng tài liệu gốc)
  grid369Anchor: number;   // Lưới 369: pha dịch lưới
  costs?: Costs;           // spread và trượt giá, bỏ trống = không trừ phí
};

export type Trade = {
  direction: 'BUY' | 'SELL';
  entryTime: number; entryPrice: number;
  exitTime: number; exitPrice: number;
  sl: number; tp: number;
  r: number;      // kết quả theo R, đã trừ phí
  cost: number;   // phí của lệnh, theo R
  pnl: number;    // USD, đã trừ phí
  reason: 'TP' | 'SL' | 'END';
};

export type BacktestStats = {
  totalTrades: number; wins: number; losses: number;
  winRate: number; netProfit: number; finalBalance: number;
  profitFactor: number | null; expectancyR: number; expectancyUsd: number;
  maxDrawdownPct: number; maxLoseStreak: number;
  avgWinUsd: number; avgLossUsd: number;
  /** Độ lệch chuẩn của kết quả R từng lệnh — cần để tính khoảng tin cậy ĐÚNG. Không thể ước
   *  lượng bằng cách giả định "thắng = 2R" vì TP thực tế trải từ 1.5R đến 5R. */
  stdDevR: number;
};

export type BacktestResult = {
  trades: Trade[];
  equity: { time: number; value: number }[];
  stats: BacktestStats;
  /** Cùng những lệnh đó nếu không mất phí, để thấy phí ăn bao nhiêu */
  gross: BacktestStats;
};

/** Báo tiến độ: đã xong bao nhiêu trên tổng số */
export type Tick = (done: number, total: number) => void;

// ---------- Chỉ báo dạng chuỗi ----------
function emaSeries(closes: number[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(closes.length).fill(null);
  if (closes.length < period) return out;
  const k = 2 / (period + 1);
  let e = closes.slice(0, period).reduce((a, b) => a + b, 0) / period;
  out[period - 1] = e;
  for (let i = period; i < closes.length; i++) {
    e = closes[i] * k + e * (1 - k);
    out[i] = e;
  }
  return out;
}

function rsiSeries(closes: number[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(closes.length).fill(null);
  if (closes.length < period + 1) return out;
  let avgGain = 0, avgLoss = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) avgGain += d; else avgLoss -= d;
  }
  avgGain /= period; avgLoss /= period;
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    avgGain = (avgGain * (period - 1) + Math.max(d, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-d, 0)) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

function atrSeries(c: Candle[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(c.length).fill(null);
  const trs: number[] = [0];
  for (let i = 1; i < c.length; i++) {
    trs.push(Math.max(c[i].high - c[i].low, Math.abs(c[i].high - c[i - 1].close), Math.abs(c[i].low - c[i - 1].close)));
  }
  let a = 0;
  for (let i = 1; i <= period && i < trs.length; i++) a += trs[i];
  a /= period;
  if (period < c.length) out[period] = a;
  for (let i = period + 1; i < c.length; i++) {
    a = (a * (period - 1) + trs[i]) / period;
    out[i] = a;
  }
  return out;
}

// ---------- Tín hiệu theo chiến lược ----------
function buildSignals(c: Candle[], cfg: BacktestConfig): ('buy' | 'sell' | null)[] {
  const closes = c.map((x) => x.close);
  const signals: ('buy' | 'sell' | null)[] = new Array(c.length).fill(null);

  if (cfg.strategy === 'ema_cross') {
    const fast = emaSeries(closes, cfg.emaFast);
    const slow = emaSeries(closes, cfg.emaSlow);
    for (let i = 1; i < c.length; i++) {
      if (fast[i - 1] == null || slow[i - 1] == null || fast[i] == null || slow[i] == null) continue;
      if (fast[i - 1]! <= slow[i - 1]! && fast[i]! > slow[i]!) signals[i] = 'buy';
      if (fast[i - 1]! >= slow[i - 1]! && fast[i]! < slow[i]!) signals[i] = 'sell';
    }
  } else if (cfg.strategy === 'rsi_reversion') {
    const rsi = rsiSeries(closes, cfg.rsiPeriod);
    for (let i = 1; i < c.length; i++) {
      if (rsi[i - 1] == null || rsi[i] == null) continue;
      if (rsi[i - 1]! < cfg.rsiLower && rsi[i]! >= cfg.rsiLower) signals[i] = 'buy';
      if (rsi[i - 1]! > cfg.rsiUpper && rsi[i]! <= cfg.rsiUpper) signals[i] = 'sell';
    }
  } else if (cfg.strategy === 'smc_bos') {
    const swings = detectSwings(c);
    const events = detectStructure(c, swings);
    const byTime = new Map(c.map((x, i) => [x.time, i]));
    for (const ev of events) {
      if (ev.type !== 'BOS') continue;
      const i = byTime.get(ev.time);
      if (i != null) signals[i] = ev.direction === 'bull' ? 'buy' : 'sell';
    }
  } else if (cfg.strategy === 'cyclical_extreme') {
    const points = fisherTransform(c, cfg.fisherPeriod);
    const extremes = detectCyclicalExtremes(points, cfg.fisherThreshold);
    const byTime = new Map(c.map((x, i) => [x.time, i]));
    for (const e of extremes) {
      const i = byTime.get(e.time);
      // Cực trị đáy (type 'low') → kỳ vọng đảo chiều tăng → BUY; đỉnh → SELL
      if (i != null) signals[i] = e.type === 'low' ? 'buy' : 'sell';
    }
  } else if (cfg.strategy === 'grid_369') {
    // Lưới "369" — dịch nguyên mẫu số học từ tài liệu gốc (chu kỳ lặp mỗi `grid369Unit` đơn vị giá,
    // 18 mốc/chu kỳ theo đúng khoảng cách 3-4-3-10-10 đã dạy, tỷ lệ theo % của chu kỳ 100 gốc).
    // Test HOÀN TOÀN khách quan: mỗi nến chỉ dùng close nến trước + high/low nến hiện tại (đã đóng),
    // không dùng thông tin tương lai — không vẽ lại sau khi biết kết quả như trong video quảng cáo.
    const unit = cfg.grid369Unit;
    const anchor = cfg.grid369Anchor;
    // 18 offset tương đối (tính theo % của chu kỳ 100 đơn vị) suy ra trực tiếp từ bảng "Điểm gốc /
    // Điểm biên / Vùng giao thoa" trong tài liệu: mẫu khoảng cách lặp lại 3,4,3,10,10 × 4 lần = 100.
    const relOffsets = [0, 3, 7, 10, 20, 30, 33, 37, 40, 50, 60, 63, 67, 70, 80, 90, 93, 97];
    const scale = unit / 100;
    const levelsNear = (price: number): number[] => {
      const base = Math.floor((price - anchor) / unit) * unit + anchor;
      const lv: number[] = [];
      for (const off of relOffsets) {
        lv.push(base - unit + off * scale, base + off * scale, base + unit + off * scale);
      }
      return lv;
    };
    for (let i = 1; i < c.length; i++) {
      const prevClose = c[i - 1].close;
      const { low, high } = c[i];
      const touched = levelsNear(c[i].close).filter((L) => L >= low && L <= high);
      if (!touched.length) continue;
      touched.sort((a, b) => Math.abs(a - prevClose) - Math.abs(b - prevClose));
      const L = touched[0];
      // Giá đi lên chạm mốc từ dưới → mốc đóng vai kháng cự → kỳ vọng đảo chiều giảm (SELL).
      // Giá đi xuống chạm mốc từ trên → mốc đóng vai hỗ trợ → kỳ vọng bật lại tăng (BUY).
      if (prevClose < L) signals[i] = 'sell';
      else if (prevClose > L) signals[i] = 'buy';
    }
  }
  return signals;
}

// ---------- Sổ lệnh ----------
type Pos = { direction: 'BUY' | 'SELL'; entryTime: number; entry: number; sl: number; tp: number; riskAmt: number; rawRisk: number };
type Row = { r: number; pnl: number };

/** Ghi lệnh và vốn theo hai cách cùng lúc: có phí và không phí. Phí trừ vào kết quả, không làm đổi lệnh nào được vào. */
class Book {
  balance: number;
  private raw: number; // vốn nếu không mất phí
  private trades: Trade[] = [];
  private net: Row[] = [];
  private gross: Row[] = [];
  private equity: { time: number; value: number }[];
  private rawEquity: number[];

  /** entrySlips: 1 khi vào lệnh theo giá thị trường (có trượt giá), 0 khi vào bằng lệnh chờ giới hạn */
  constructor(private cfg: BacktestConfig, start: number, private entrySlips: 0 | 1) {
    this.balance = this.raw = cfg.initialBalance;
    this.equity = [{ time: start, value: this.balance }];
    this.rawEquity = [this.raw];
  }

  open(p: Omit<Pos, 'riskAmt' | 'rawRisk'>): Pos {
    const risk = (b: number) => +(b * this.cfg.riskPercent / 100).toFixed(2);
    return { ...p, riskAmt: risk(this.balance), rawRisk: risk(this.raw) };
  }

  close(pos: Pos, time: number, exitPrice: number, reason: Trade['reason']) {
    const slDist = Math.abs(pos.entry - pos.sl);
    const move = pos.direction === 'BUY' ? exitPrice - pos.entry : pos.entry - exitPrice;
    const raw = slDist > 0 ? move / slDist : 0;
    const cost = costInR(this.cfg.costs, pos.entry, slDist, this.entrySlips + (reason === 'TP' ? 0 : 1)), r = raw - cost;
    const pnl = +(r * pos.riskAmt).toFixed(2), rawPnl = +(raw * pos.rawRisk).toFixed(2);
    this.balance = +(this.balance + pnl).toFixed(2);
    this.raw = +(this.raw + rawPnl).toFixed(2);
    this.net.push({ r, pnl });
    this.gross.push({ r: raw, pnl: rawPnl });
    this.trades.push({
      direction: pos.direction, entryTime: pos.entryTime, entryPrice: +pos.entry.toFixed(4),
      exitTime: time, exitPrice: +exitPrice.toFixed(4),
      sl: +pos.sl.toFixed(4), tp: +pos.tp.toFixed(4),
      r: +r.toFixed(3), cost: +cost.toFixed(3), pnl, reason,
    });
    this.equity.push({ time, value: this.balance });
    this.rawEquity.push(this.raw);
  }

  result(): BacktestResult {
    return {
      trades: this.trades, equity: this.equity,
      stats: statsOf(this.net, this.equity.map((e) => e.value)), gross: statsOf(this.gross, this.rawEquity),
    };
  }
}

/** Nến này có đóng lệnh không. Kiểm SL trước rồi mới TP: cùng một nến chạm cả hai thì tính thua. */
function exitOf(pos: Pos, bar: Candle): { price: number; reason: 'SL' | 'TP' } | null {
  const buy = pos.direction === 'BUY';
  if (buy ? bar.low <= pos.sl : bar.high >= pos.sl) return { price: pos.sl, reason: 'SL' };
  if (buy ? bar.high >= pos.tp : bar.low <= pos.tp) return { price: pos.tp, reason: 'TP' };
  return null;
}

// ---------- Mô phỏng ----------
export function runBacktest(c: Candle[], cfg: BacktestConfig, tick?: Tick): BacktestResult {
  if (cfg.strategy === 'live_smc' || cfg.strategy === 'live_sk' || cfg.strategy === 'live_ict') {
    return runLiveSetupBacktest(c, cfg, tick);
  }
  const signals = buildSignals(c, cfg);
  const atr = atrSeries(c, cfg.atrPeriod);
  const book = new Book(cfg, c[0].time, 1);
  let pos: Pos | null = null;

  for (let i = 0; i < c.length; i++) {
    const out = pos && exitOf(pos, c[i]);
    if (out) { book.close(pos!, c[i].time, out.price, out.reason); pos = null; }
    if (!pos && signals[i] && i + 1 < c.length && atr[i] != null && book.balance > 0) {
      const dir = signals[i] === 'buy' ? 'BUY' : 'SELL';
      const entry = c[i + 1].open;
      const slDist = atr[i]! * cfg.slAtrMult;
      pos = book.open({
        direction: dir, entryTime: c[i + 1].time, entry,
        sl: dir === 'BUY' ? entry - slDist : entry + slDist,
        tp: dir === 'BUY' ? entry + slDist * cfg.rr : entry - slDist * cfg.rr,
      });
    }
  }
  if (pos) book.close(pos, c[c.length - 1].time, c[c.length - 1].close, 'END');
  return book.result();
}

/**
 * Backtest cho logic "Setup lệnh" thật (live_smc / live_sk). Khác hẳn các chiến lược còn lại ở chỗ
 * entry/SL/TP do chính thuật toán live quyết định (không phải ATR × hệ số), và lệnh là LỆNH CHỜ:
 * chỉ khớp khi giá quay lại chạm entry, hết hạn thì huỷ — đúng như cách app đang chạy thật.
 */
function runLiveSetupBacktest(c: Candle[], cfg: BacktestConfig, tick?: Tick): BacktestResult {
  const method: 'SMC' | 'SK' | 'ICT' =
    cfg.strategy === 'live_sk' ? 'SK' : cfg.strategy === 'live_ict' ? 'ICT' : 'SMC';
  const decide = (win: Candle[]) =>
    method === 'ICT' ? decideIctSetup(win) : decideLiveSetup(win, method);
  // ICT cần cửa sổ dài hơn hẳn vì phải dựng khung H4 (gộp 16 nến) và Daily (gộp 96 nến) để xác
  // định xu hướng khung lớn theo đúng quy trình — 500 nến M15 chỉ ra ~5 nến Daily, không đủ.
  // ICT và SMC "Setup A+" đều cần cửa sổ dài để dựng khung H4 (gộp 16 nến) và Daily (gộp 96 nến)
  // theo đúng quy trình — 500 nến M15 chỉ ra ~31 nến H4, không đủ để đọc cấu trúc HH-HL đáng tin.
  const WINDOW = cfg.strategy === 'live_sk' ? 500 : 2400;
  const WARMUP = cfg.strategy === 'live_sk' ? 120 : 400; // đủ nến để dựng khung lớn + EMA50
  const PENDING_BARS = 96; // lệnh chờ quá 96 nến (~1 ngày trên M15) mà chưa khớp thì huỷ

  type Pending = { direction: 'BUY' | 'SELL'; entry: number; sl: number; tp: number; expireAt: number };
  const book = new Book(cfg, c[0].time, 0);
  let pending: Pending | null = null;
  let pos: Pos | null = null;

  for (let i = WARMUP; i < c.length; i++) {
    const bar = c[i];
    if (tick && i % 100 === 0) tick(i - WARMUP, c.length - WARMUP);

    // 1) Lệnh đang chạy: kiểm tra SL trước rồi TP (bảo thủ — giống bản live)
    const out = pos && exitOf(pos, bar);
    if (out) { book.close(pos!, bar.time, out.price, out.reason); pos = null; }

    // 2) Lệnh chờ: khớp khi giá chạm entry, hết hạn thì huỷ
    if (!pos && pending) {
      if (bar.low <= pending.entry && pending.entry <= bar.high) {
        const { expireAt, ...p } = pending;
        pos = book.open({ ...p, entryTime: bar.time });
        pending = null;
      } else if (i >= pending.expireAt) {
        pending = null;
      }
    }

    // 3) Rảnh tay (không lệnh chạy, không lệnh chờ) → tìm setup mới trên đúng dữ liệu ĐÃ ĐÓNG
    if (!pos && !pending && book.balance > 0) {
      const setup = decide(c.slice(Math.max(0, i - WINDOW + 1), i + 1));
      if (setup) {
        pending = {
          direction: setup.direction, entry: setup.entry, sl: setup.sl, tp: setup.tp,
          expireAt: i + PENDING_BARS,
        };
      }
    }
  }
  if (pos) book.close(pos, c[c.length - 1].time, c[c.length - 1].close, 'END');
  return book.result();
}

/** curve: vốn sau từng lệnh, phần tử đầu là vốn ban đầu */
function statsOf(rows: Row[], curve: number[]): BacktestStats {
  const start = curve[0], balance = curve[curve.length - 1], n = rows.length;
  const wins = rows.filter((t) => t.pnl > 0);
  const losses = rows.filter((t) => t.pnl <= 0);
  const grossProfit = wins.reduce((s, t) => s + t.pnl, 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnl, 0));
  let peak = start, maxDD = 0;
  for (const v of curve) {
    peak = Math.max(peak, v);
    maxDD = Math.max(maxDD, (peak - v) / peak);
  }
  let streak = 0, maxStreak = 0;
  for (const t of rows) {
    streak = t.pnl <= 0 ? streak + 1 : 0;
    maxStreak = Math.max(maxStreak, streak);
  }
  const mean = n ? rows.reduce((s, t) => s + t.r, 0) / n : 0;
  return {
    totalTrades: n,
    wins: wins.length,
    losses: losses.length,
    winRate: n ? +((wins.length / n) * 100).toFixed(1) : 0,
    netProfit: +(balance - start).toFixed(2),
    finalBalance: balance,
    profitFactor: grossLoss > 0 ? +(grossProfit / grossLoss).toFixed(2) : null,
    expectancyR: +mean.toFixed(3),
    expectancyUsd: n ? +(rows.reduce((s, t) => s + t.pnl, 0) / n).toFixed(2) : 0,
    maxDrawdownPct: +(maxDD * 100).toFixed(1),
    maxLoseStreak: maxStreak,
    avgWinUsd: wins.length ? +(grossProfit / wins.length).toFixed(2) : 0,
    avgLossUsd: losses.length ? +(grossLoss / losses.length).toFixed(2) : 0,
    stdDevR: n > 1 ? +Math.sqrt(rows.reduce((s, t) => s + (t.r - mean) ** 2, 0) / (n - 1)).toFixed(3) : 0,
  };
}
