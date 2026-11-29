import { Candle } from '../market/market.service';
import type { MacroSnapshot, SeriesPoint } from '../market/macro.service';
import { buildThesis, Thesis } from './thesis';
import { atr } from './indicators';

/**
 * Backtest bảng chấm điểm Bài 15 trên dữ liệu quá khứ — KHÔNG nhìn trộm tương lai:
 *  - Mỗi ngày giao dịch, chấm điểm lúc 06:30 UTC (13:30 giờ VN, trước phiên Âu).
 *  - Chỉ dùng nến ĐÃ ĐÓNG trước thời điểm đó; lợi suất FRED chỉ lấy số liệu của ngày ≤ T−2
 *    (H.15 công bố chiều hôm sau giờ Mỹ); DXY lấy giá đóng cửa ngày ≤ T−1.
 *  - Surprise dữ liệu và lực không nhạy lãi suất KHÔNG có lịch sử miễn phí → tính 0.
 *    Luật "sát giờ tin" và "chuỗi thua" cũng không kiểm được → chỉ luật "mắt xích mâu thuẫn" còn hiệu lực.
 *  - CHoCH/BOS xác nhận sweep dùng H1 (không đủ lịch sử M15 2 năm).
 * Kết quả: lợi nhuận theo chiều luận điểm sau 1/3/5 ngày giao dịch, và chạm mục tiêu hay mức vô hiệu trước.
 */

export type BtParams = { bpTh?: number; dxyTh?: number; corrWeight?: boolean; separateRates?: boolean };
export type BtVariant = { id: string; name: string; params: BtParams };

export const DEFAULT_VARIANTS: BtVariant[] = [
  { id: 'current', name: 'Hiện tại (ngưỡng 5bp/0,3%, trọng số ½ theo tương quan)', params: {} },
  { id: 'noWeight', name: 'Bỏ trọng số ½ (luôn tính đủ điểm)', params: { corrWeight: false } },
  { id: 'wider', name: 'Ngưỡng rộng hơn (10bp / 0,5%)', params: { bpTh: 10, dxyTh: 0.5 } },
  { id: 'old', name: 'Cách cũ: 2Y và lợi suất thực đếm 2 điểm riêng', params: { separateRates: true, corrWeight: false } },
];

export type BtDay = {
  date: string; price: number; dir: 'BULL' | 'BEAR' | null; score: number; grade: Thesis['grade'];
  standAside: boolean; ret1: number | null; ret3: number | null; ret5: number | null; // % theo chiều luận điểm
  raw5: number | null; // % thay đổi giá vàng 5 ngày (không theo chiều)
  outcome: 'MỤC TIÊU' | 'VÔ HIỆU' | 'CHƯA CHẠM' | null;
};

export type Agg = { n: number; hit1: number | null; hit3: number | null; hit5: number | null; avg1: number | null; avg3: number | null; avg5: number | null; target: number; invalid: number; open: number; winRate: number | null };

export type BtVariantResult = {
  id: string; name: string;
  byGrade: Record<string, Agg>;
  traded: Agg; // mọi ngày có luận điểm (điểm > 0, không bị buộc đứng ngoài)
  forcedOut: Agg; // ngày có luận điểm nhưng bị luật "mâu thuẫn" buộc đứng ngoài
  scoreCorr5: number | null; // tương quan giữa "điểm thiên tăng" và % giá 5 ngày sau
  days: number;
};

export type BtResult = {
  from: string; to: string; days: number;
  baselineLong: { hit5: number | null; avg5: number | null }; // luôn mua vàng, cùng các ngày
  variants: BtVariantResult[];
  sample: BtDay[]; // 60 ngày gần nhất của biến thể hiện tại
  notes: string[];
};

const DAY = 86400;
const r3 = (x: number) => Math.round(x * 1000) / 1000;
const isoDate = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);

function lastBefore<T extends { time: number }>(arr: T[], t: number, len: number): T[] {
  // arr đã sắp tăng dần; lấy các phần tử có time < t (nến đã đóng nếu so với time + khung)
  let lo = 0, hi = arr.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m].time < t) lo = m + 1; else hi = m; }
  return arr.slice(Math.max(0, lo - len), lo);
}

function seriesUpTo(s: SeriesPoint[], date: string, len: number): SeriesPoint[] {
  let lo = 0, hi = s.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (s[m].date <= date) lo = m + 1; else hi = m; }
  return s.slice(Math.max(0, lo - len), lo);
}

function addWeekdays(t: number, k: number): number {
  let x = t, n = 0;
  while (n < k) { x += DAY; const wd = new Date(x * 1000).getUTCDay(); if (wd !== 0 && wd !== 6) n++; }
  return x;
}

/** Giá đóng của nến H1 cuối cùng mở trước thời điểm t */
function priceAt(h1: Candle[], t: number): number | null {
  const s = lastBefore(h1, t - 3600 + 1, 1);
  return s.length ? s[0].close : null;
}

/** Chấm một luận điểm tại thời điểm T (giây) bằng nến H1 sau đó — dùng chung cho backtest và nhật ký forward test.
 *  complete = đã đủ 5 ngày giao dịch dữ liệu để chấm hết. */
export function evaluateOutcome(h1: Candle[], T: number, price: number, dir: 'BULL' | 'BEAR' | null, invalidation: number | null, target: number | null, nowSec = Math.floor(Date.now() / 1000)) {
  const s = dir === 'BULL' ? 1 : dir === 'BEAR' ? -1 : 0;
  const t1 = addWeekdays(T, 1), t3 = addWeekdays(T, 3), t5 = addWeekdays(T, 5);
  const lastBar = h1.length ? h1[h1.length - 1].time + 3600 : 0;
  const pr = (t: number) => (t <= Math.min(nowSec, lastBar) ? priceAt(h1, t) : null);
  const raw = (p: number | null) => (p == null ? null : ((p - price) / price) * 100);
  const signed = (x: number | null) => (x == null || !s ? null : r3(x * s));
  const raw5 = raw(pr(t5));
  let outcome: BtDay['outcome'] = null;
  if (dir && invalidation != null && target != null) {
    outcome = 'CHƯA CHẠM';
    for (const c of h1) {
      if (c.time < T || c.time >= t5) continue;
      const hitInv = dir === 'BULL' ? c.low <= invalidation : c.high >= invalidation;
      const hitTgt = dir === 'BULL' ? c.high >= target : c.low <= target;
      if (hitInv) { outcome = 'VÔ HIỆU'; break; } // cùng nến chạm cả hai → tính thua (thận trọng)
      if (hitTgt) { outcome = 'MỤC TIÊU'; break; }
    }
  }
  return {
    ret1: signed(raw(pr(t1))), ret3: signed(raw(pr(t3))), ret5: signed(raw5),
    raw5: raw5 == null ? null : r3(raw5), outcome, complete: raw5 != null,
  };
}

function rate(hist: SeriesPoint[]) {
  if (!hist.length) return null;
  const last = hist[hist.length - 1], prev = hist[hist.length - 6];
  return { id: '', name: '', last, change5dBp: prev ? Math.round((last.value - prev.value) * 100) : null, history: hist };
}

export function aggregate(days: Pick<BtDay, 'ret1' | 'ret3' | 'ret5' | 'outcome'>[]): Agg {
  const pick = (k: 'ret1' | 'ret3' | 'ret5') => days.map((d) => d[k]).filter((x): x is number => x != null);
  const hit = (a: number[]) => (a.length ? r3(a.filter((x) => x > 0).length / a.length) : null);
  const avg = (a: number[]) => (a.length ? r3(a.reduce((s, x) => s + x, 0) / a.length) : null);
  const r1 = pick('ret1'), r3a = pick('ret3'), r5 = pick('ret5');
  const target = days.filter((d) => d.outcome === 'MỤC TIÊU').length;
  const invalid = days.filter((d) => d.outcome === 'VÔ HIỆU').length;
  return {
    n: days.length, hit1: hit(r1), hit3: hit(r3a), hit5: hit(r5), avg1: avg(r1), avg3: avg(r3a), avg5: avg(r5),
    target, invalid, open: days.filter((d) => d.outcome === 'CHƯA CHẠM').length,
    winRate: target + invalid ? r3(target / (target + invalid)) : null,
  };
}

function pearson(x: number[], y: number[]): number | null {
  const n = Math.min(x.length, y.length);
  if (n < 20) return null;
  const mx = x.reduce((s, v) => s + v, 0) / n, my = y.reduce((s, v) => s + v, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
  return sxx && syy ? r3(sxy / Math.sqrt(sxx * syy)) : null;
}

export function runThesisBacktest(input: {
  h1: Candle[]; h4: Candle[]; d1: Candle[];
  y2: SeriesPoint[]; real10: SeriesPoint[]; dxy: SeriesPoint[];
  variants?: BtVariant[];
  warmupDays?: number;
  onProgress?: (done: number, total: number) => void;
}): BtResult {
  const { h1, h4, d1, y2, real10, dxy } = input;
  const variants = input.variants ?? DEFAULT_VARIANTS;
  if (h1.length < 500 || d1.length < 250) throw new Error('Thiếu dữ liệu nến để backtest');

  // Các ngày quyết định: mỗi ngày làm việc lúc 06:30 UTC, sau giai đoạn khởi động (cần ~200 nến D1 cho EMA/tương quan)
  const start = Math.max(h1[0].time + 20 * DAY, d1[Math.min(d1.length - 1, input.warmupDays ?? 200)].time);
  const end = h1[h1.length - 1].time - 8 * DAY; // chừa 5 ngày giao dịch để đo kết quả
  const decisions: number[] = [];
  for (let t = Math.floor(start / DAY) * DAY + 6.5 * 3600; t <= end; t += DAY) {
    const wd = new Date(t * 1000).getUTCDay();
    if (wd !== 0 && wd !== 6) decisions.push(t);
  }

  const perVariant: Record<string, BtDay[]> = Object.fromEntries(variants.map((v) => [v.id, []]));
  const baseline: { ret5: number }[] = [];

  decisions.forEach((T, idx) => {
    const h1s = lastBefore(h1, T - 3600 + 1, 300); // nến H1 đã đóng trước T
    const h4s = lastBefore(h4, T - 4 * 3600 + 1, 300);
    const d1s = lastBefore(d1, T - DAY + 1, 300);
    if (h1s.length < 100 || d1s.length < 60) return;
    const price = h1s[h1s.length - 1].close;
    const dDate = isoDate(T - 2 * DAY), xDate = isoDate(T - DAY);
    const macro: MacroSnapshot = {
      time: new Date(T * 1000).toISOString(), fredConfigured: true, errors: [],
      rates: { y2: rate(seriesUpTo(y2, dDate, 130)), real10: rate(seriesUpTo(real10, dDate, 130)), y10: null, breakeven10: null },
      dxy: (() => {
        const h = seriesUpTo(dxy, xDate, 130);
        if (h.length < 6) return null;
        const last = h[h.length - 1], prev = h[h.length - 6];
        return { value: last.value, change5dPct: +(((last.value / prev.value) - 1) * 100).toFixed(2), history: h, source: 'ICE-6 cặp' as const, asOf: last.date, fallback: false };
      })(),
      surprises: [], upcoming: [], recent: [],
    };

    // Kết quả thực tế sau T (giá vàng thô, để so với "luôn mua")
    const base = evaluateOutcome(h1, T, price, 'BULL', null, null, Number.MAX_SAFE_INTEGER);
    if (base.raw5 != null) baseline.push({ ret5: base.raw5 });

    for (const v of variants) {
      const t = buildThesis({ symbol: 'XAUUSD', price, h1: h1s, h4: h4s, d1: d1s, m15: [], macro, recentTrades: [], balance: null, now: T * 1000, params: v.params });
      const ev = evaluateOutcome(h1, T, price, t.dir, t.plan?.invalidation ?? null, t.plan?.target ?? null, Number.MAX_SAFE_INTEGER);
      perVariant[v.id].push({
        date: isoDate(T), price: r3(price), dir: t.dir, score: t.score, grade: t.grade, standAside: t.mustStandAside,
        ret1: ev.ret1, ret3: ev.ret3, ret5: ev.ret5, raw5: base.raw5, outcome: ev.outcome,
      });
    }
    input.onProgress?.(idx + 1, decisions.length);
  });

  const results: BtVariantResult[] = variants.map((v) => {
    const days = perVariant[v.id];
    const grades = ['MẠNH', 'TRUNG BÌNH', 'KHÔNG CÓ LUẬN ĐIỂM'] as const;
    const byGrade = Object.fromEntries(grades.map((g) => [g, aggregate(days.filter((d) => d.grade === g && !d.standAside))]));
    const traded = aggregate(days.filter((d) => d.grade !== 'KHÔNG CÓ LUẬN ĐIỂM' && !d.standAside));
    const forcedOut = aggregate(days.filter((d) => d.grade !== 'KHÔNG CÓ LUẬN ĐIỂM' && d.standAside));
    const withRaw = days.filter((d) => d.raw5 != null);
    const tilt = withRaw.map((d) => (d.dir === 'BULL' ? d.score : d.dir === 'BEAR' ? -d.score : 0));
    return { id: v.id, name: v.name, byGrade, traded, forcedOut, scoreCorr5: pearson(tilt, withRaw.map((d) => d.raw5!)), days: days.length };
  });

  const b5 = baseline.map((b) => b.ret5);
  const cur = perVariant[variants[0].id];
  return {
    from: cur[0]?.date ?? '', to: cur[cur.length - 1]?.date ?? '', days: cur.length,
    baselineLong: { hit5: b5.length ? r3(b5.filter((x) => x > 0).length / b5.length) : null, avg5: b5.length ? r3(b5.reduce((s, x) => s + x, 0) / b5.length) : null },
    variants: results,
    sample: cur.slice(-60),
    notes: [
      'Chấm điểm mỗi ngày làm việc lúc 13:30 giờ VN, chỉ dùng dữ liệu có trước thời điểm đó (lợi suất FRED trễ 2 ngày, DXY trễ 1 ngày).',
      'Không kiểm được: surprise dữ liệu, lực không nhạy lãi suất, luật sát giờ tin và chuỗi thua — các yếu tố này tính 0. CHoCH/BOS xác nhận dùng H1 thay M15.',
      'Các khoảng 5 ngày chồng lên nhau nên số mẫu độc lập thực tế chỉ khoảng 1/5 số ngày — đừng đọc chênh lệch nhỏ vài % là có ý nghĩa.',
      'Lợi nhuận tính theo giá, chưa trừ spread/phí; "chạm cùng nến" mục tiêu và mức vô hiệu được tính là thua.',
    ],
  };
}

// =====================================================================================
// Backtest SETUP "Theo luận điểm" — mô phỏng đúng luật đang chạy thật (createThesisSetup + evaluateSetups):
//  - Quét sau MỖI nến H1 đóng (thật: ~15 phút/lần) khi KHÔNG có setup THESIS nào đang mở.
//  - Điều kiện: luận điểm hợp lệ (không buộc đứng ngoài, có chiều) + quét thanh khoản cùng chiều đủ
//    closeBack + CHoCH/BOS (≤ 48h) + R:R ≥ ngưỡng. Mỗi cú quét chỉ tạo 1 lần.
//  - Entry giữa vùng (mức bị quét ↔ điểm phá cấu trúc), SL = mức vô hiệu, TP = thanh khoản đối diện.
//  - Khớp khi nến chạm entry; 24h chưa khớp → huỷ. Đã khớp: chạm SL trước → −1R, chạm TP → +R:R;
//    cùng nến chạm cả hai → tính thua.
// =====================================================================================

export type SetupVariant = { id: string; name: string; minRR: number; useThesis: boolean; tpCapR?: number; partialR?: number };
export const SETUP_VARIANTS: SetupVariant[] = [
  { id: 'live', name: 'Đúng luật app đang chạy (TP = thanh khoản đối diện)', minRR: 1, useThesis: true },
  { id: 'cap2', name: 'TP tối đa 2R', minRR: 1, useThesis: true, tpCapR: 2 },
  { id: 'cap15', name: 'TP tối đa 1,5R', minRR: 1, useThesis: true, tpCapR: 1.5 },
  { id: 'partial2', name: 'Chốt ½ ở 2R, dời SL về hoà vốn, phần còn lại chạy tới TP gốc', minRR: 1, useThesis: true, partialR: 2 },
  { id: 'sweepOnlyCap2', name: 'Bỏ luận điểm (chỉ quét + CHoCH), TP tối đa 2R — để so', minRR: 1, useThesis: false, tpCapR: 2 },
];

export type SimTrade = {
  created: string; dir: 'BUY' | 'SELL'; entry: number; sl: number; tp: number; rr: number;
  status: 'WIN' | 'LOSS' | 'CANCELLED' | 'OPEN'; filled: string | null; closed: string | null; r: number | null;
};
export type SetupVariantResult = {
  id: string; name: string;
  created: number; filled: number; wins: number; losses: number; cancelled: number; open: number;
  winRate: number | null; avgRR: number | null; avgWinR: number | null; avgR: number | null; totalR: number; netR: number;
  perMonth: { month: string; created: number; filled: number; wins: number; losses: number; r: number }[];
  monthsNoFill: number; monthsTotal: number; maxGapDays: number | null; avgFilledPerMonth: number;
  ambiguous: number; medianRiskUsd: number | null;
  blocked: Record<string, number>; // lý do không tạo được, đếm theo lượt quét
  recent: SimTrade[];
};
export type SetupBtResult = { from: string; to: string; scans: number; spreadUsd: number; variants: SetupVariantResult[]; notes: string[] };

function macroAt(T: number, y2: SeriesPoint[], real10: SeriesPoint[], dxy: SeriesPoint[]): MacroSnapshot {
  const dDate = isoDate(T - 2 * DAY), xDate = isoDate(T - DAY);
  return {
    time: new Date(T * 1000).toISOString(), fredConfigured: true, errors: [],
    rates: { y2: rate(seriesUpTo(y2, dDate, 130)), real10: rate(seriesUpTo(real10, dDate, 130)), y10: null, breakeven10: null },
    dxy: (() => {
      const h = seriesUpTo(dxy, xDate, 130);
      if (h.length < 6) return null;
      const last = h[h.length - 1], prev = h[h.length - 6];
      return { value: last.value, change5dPct: +(((last.value / prev.value) - 1) * 100).toFixed(2), history: h, source: 'ICE-6 cặp' as const, asOf: last.date, fallback: false };
    })(),
    surprises: [], upcoming: [], recent: [],
  } as MacroSnapshot;
}

export function runSetupBacktest(input: {
  h1: Candle[]; h4: Candle[]; d1: Candle[]; y2: SeriesPoint[]; real10: SeriesPoint[]; dxy: SeriesPoint[];
  variants?: SetupVariant[]; spreadUsd?: number; warmupDays?: number;
  onProgress?: (done: number, total: number) => void;
}): SetupBtResult {
  const { h1, h4, d1, y2, real10, dxy } = input;
  const variants = input.variants ?? SETUP_VARIANTS;
  const spread = input.spreadUsd ?? 0.4;
  if (h1.length < 500 || d1.length < 250) throw new Error('Thiếu dữ liệu nến để backtest setup');
  const start = Math.max(h1[0].time + 20 * DAY, d1[Math.min(d1.length - 1, input.warmupDays ?? 200)].time);
  const i0 = h1.findIndex((c) => c.time >= start);

  type Active = SimTrade & { createdT: number; fillT: number | null; risk0: number; partialAt: number | null; banked: number; amb: boolean };
  const st = variants.map(() => ({ active: null as Active | null, trades: [] as Active[], usedSweeps: new Set<number>(), blocked: {} as Record<string, number> }));
  const macroCache = new Map<string, MacroSnapshot>();
  let scans = 0;

  for (let i = i0; i < h1.length; i++) {
    const bar = h1[i];
    // 1) cập nhật setup đang mở bằng nến này
    for (const s of st) {
      const a = s.active;
      if (!a || bar.time < a.createdT) continue;
      if (a.status === 'OPEN' && a.fillT == null) {
        if (bar.time >= a.createdT + 24 * 3600) { a.status = 'CANCELLED'; a.closed = isoDate(bar.time); s.active = null; continue; }
        if (bar.low <= a.entry && a.entry <= bar.high) {
          a.fillT = bar.time; a.filled = isoDate(bar.time);
          if (a.dir === 'BUY' ? bar.low <= a.sl : bar.high >= a.sl) a.amb = true; // khớp và chạm SL trong cùng 1 nến
        }
      }
      if (a.fillT != null) {
        const buy = a.dir === 'BUY';
        const half = a.banked > 0; // đã chốt ½ → SL ở hoà vốn, còn ½ khối lượng
        if (buy ? bar.low <= a.sl : bar.high >= a.sl) {
          if (buy ? bar.high >= a.tp : bar.low <= a.tp) a.amb = true; // cùng nến chạm SL và TP
          a.r = half ? r3(a.banked) : -1; a.status = a.r > 0 ? 'WIN' : 'LOSS'; a.closed = isoDate(bar.time); s.active = null;
        } else if (buy ? bar.high >= a.tp : bar.low <= a.tp) {
          a.r = half ? r3(a.banked + 0.5 * a.rr) : a.rr; a.status = 'WIN'; a.closed = isoDate(bar.time); s.active = null;
        } else if (a.partialAt != null && !half && (buy ? bar.high >= a.partialAt : bar.low <= a.partialAt)) {
          a.banked = 0.5 * (Math.abs(a.partialAt - a.entry) / a.risk0); a.sl = a.entry; // chốt ½, dời SL về entry
        }
      }
    }
    // 2) quét tìm setup mới sau khi nến đóng (chỉ khi có biến thể đang trống)
    if (st.every((s) => s.active)) continue;
    const T = bar.time + 3600;
    const h1s = h1.slice(Math.max(0, i - 299), i + 1);
    const h4s = lastBefore(h4, T - 4 * 3600 + 1, 300);
    const d1s = lastBefore(d1, T - DAY + 1, 300);
    if (h1s.length < 100 || d1s.length < 60) continue;
    const day = isoDate(T);
    if (!macroCache.has(day)) macroCache.set(day, macroAt(T, y2, real10, dxy));
    const price = bar.close;
    const t = buildThesis({ symbol: 'XAUUSD', price, h1: h1s, h4: h4s, d1: d1s, m15: [], macro: macroCache.get(day)!, recentTrades: [], balance: null, now: T * 1000 });
    scans++;
    const sw = t.sweep;
    const swFresh = !!sw && sw.closeBack && !!sw.confirm && T - sw.sweepTime < 48 * 3600;

    variants.forEach((v, k) => {
      const s = st[k];
      if (s.active) return;
      const block = (why: string) => { s.blocked[why] = (s.blocked[why] ?? 0) + 1; };
      let want: 'BUY' | 'SELL' | null;
      let sl: number | null, tp: number | null;
      if (v.useThesis) {
        if (t.mustStandAside) return block('Buộc đứng ngoài');
        if (!t.dir || t.grade === 'KHÔNG CÓ LUẬN ĐIỂM') return block('Không có luận điểm');
        want = t.dir === 'BULL' ? 'BUY' : 'SELL';
        if (!swFresh || (want === 'BUY' ? sw!.side !== 'SSL' : sw!.side !== 'BSL')) return block('Chưa có quét + CHoCH cùng chiều');
        sl = t.plan?.invalidation ?? null; tp = t.plan?.target ?? null;
      } else {
        if (!swFresh) return block('Chưa có quét + CHoCH');
        want = sw!.side === 'SSL' ? 'BUY' : 'SELL';
        const a = atr(h1s);
        sl = a ? Math.round((want === 'BUY' ? sw!.extreme - 0.2 * a : sw!.extreme + 0.2 * a) * 100) / 100 : null;
        tp = want === 'BUY' ? t.liquidity.bsl[0] ?? null : t.liquidity.ssl[0] ?? null;
      }
      if (sl == null || tp == null) return block('Thiếu SL/TP');
      if (s.usedSweeps.has(sw!.sweepTime)) return block('Cú quét đã dùng');
      const lo = Math.min(sw!.level, sw!.confirm!.price), hi = Math.max(sw!.level, sw!.confirm!.price);
      const entry = Math.round(((lo + hi) / 2) * 100) / 100;
      const risk = Math.abs(entry - sl), reward = Math.abs(tp - entry);
      const sideOk = want === 'BUY' ? sl < entry && tp > entry : sl > entry && tp < entry;
      if (!sideOk || risk <= 0) return block('Giá đã chạy qua vùng / SL-TP sai phía');
      let rr = Math.round((reward / risk) * 100) / 100;
      if (rr < v.minRR) return block(`R:R < ${v.minRR}`);
      s.usedSweeps.add(sw!.sweepTime);
      const sgn = want === 'BUY' ? 1 : -1;
      if (v.tpCapR && rr > v.tpCapR) { tp = Math.round((entry + sgn * v.tpCapR * risk) * 100) / 100; rr = v.tpCapR; }
      const partialAt = v.partialR && rr > v.partialR ? entry + sgn * v.partialR * risk : null;
      const a: Active = { created: isoDate(T), dir: want, entry, sl, tp, rr, status: 'OPEN', filled: null, closed: null, r: null, createdT: T, fillT: null, risk0: risk, partialAt, banked: 0, amb: false };
      s.active = a; s.trades.push(a);
    });
    if (i % 200 === 0) input.onProgress?.(i - i0, h1.length - i0);
  }

  const from = isoDate(h1[i0].time), to = isoDate(h1[h1.length - 1].time);
  const months: string[] = [];
  for (let m = from.slice(0, 7); m <= to.slice(0, 7);) {
    months.push(m);
    const [y, mo] = m.split('-').map(Number);
    m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
  }
  const out: SetupVariantResult[] = variants.map((v, k) => {
    const tr = st[k].trades;
    const closed = tr.filter((x) => x.status === 'WIN' || x.status === 'LOSS');
    const wins = closed.filter((x) => x.status === 'WIN').length, losses = closed.length - wins;
    const totalR = closed.reduce((s, x) => s + (x.r ?? 0), 0);
    const netR = closed.reduce((s, x) => s + (x.r ?? 0) - spread / x.risk0, 0);
    const filledT = tr.filter((x) => x.fillT != null).map((x) => x.fillT!) as number[];
    const pts = [h1[i0].time, ...filledT, h1[h1.length - 1].time];
    let maxGap = 0; for (let j = 1; j < pts.length; j++) maxGap = Math.max(maxGap, (pts[j] - pts[j - 1]) / DAY);
    const perMonth = months.map((m) => {
      const c = tr.filter((x) => x.created.startsWith(m));
      const f = c.filter((x) => x.filled);
      const w = c.filter((x) => x.status === 'WIN'), l = c.filter((x) => x.status === 'LOSS');
      return { month: m, created: c.length, filled: f.length, wins: w.length, losses: l.length, r: r3(c.reduce((s, x) => s + (x.r ?? 0), 0)) };
    });
    // tháng đầu/cuối có thể thiếu ngày — vẫn tính
    return {
      id: v.id, name: v.name,
      created: tr.length, filled: filledT.length, wins, losses,
      cancelled: tr.filter((x) => x.status === 'CANCELLED').length, open: tr.filter((x) => x.status === 'OPEN').length,
      winRate: closed.length ? r3(wins / closed.length) : null,
      avgRR: closed.length ? r3(closed.reduce((s, x) => s + x.rr, 0) / closed.length) : null,
      avgWinR: wins ? r3(closed.filter((x) => x.status === 'WIN').reduce((s, x) => s + (x.r ?? 0), 0) / wins) : null,
      avgR: closed.length ? r3(totalR / closed.length) : null,
      totalR: r3(totalR), netR: r3(netR),
      perMonth, monthsNoFill: perMonth.filter((m) => m.filled === 0).length, monthsTotal: perMonth.length,
      maxGapDays: Math.round(maxGap * 10) / 10, avgFilledPerMonth: Math.round((filledT.length / Math.max(1, months.length)) * 10) / 10,
      blocked: st[k].blocked,
      recent: tr.slice(-15).map(({ createdT, fillT, risk0, partialAt, banked, amb, ...x }) => x),
      ambiguous: closed.filter((x) => x.amb).length,
      medianRiskUsd: closed.length ? [...closed.map((x) => x.risk0)].sort((a, b) => a - b)[Math.floor(closed.length / 2)] : null,
    };
  });
  return {
    from, to, scans, spreadUsd: spread, variants: out,
    notes: [
      'Quét sau mỗi nến H1 đóng (app thật quét ~15 phút/lần), CHoCH/BOS xác nhận dùng H1 vì không đủ lịch sử M15 — app thật bắt được thêm các xác nhận M15 nên có thể ra nhiều setup hơn một chút.',
      'Luận điểm trong quá khứ thiếu surprise dữ liệu, lực không nhạy lãi suất, luật sát giờ tin và chuỗi thua (tính 0 / không áp dụng).',
      `Khớp lệnh theo nến H1: chạm entry là khớp; cùng nến chạm cả SL và TP tính thua. "R ròng" đã trừ spread ${spread}$/lệnh, chưa tính trượt giá và swap.`,
      'R = bội số rủi ro: thắng được R:R của lệnh, thua mất 1R. Với rủi ro 0,5%/lệnh thì +10R ≈ +5% tài khoản.',
    ],
  };
}
