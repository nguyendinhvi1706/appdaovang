import { Candle } from '../market/market.service';

/**
 * Backtest 4 luật "1 lệnh / 1 ngày" cho XAUUSD trên nến H1 — luật viết cố định TRƯỚC khi chạy.
 *
 * Quy ước:
 *  - Ngày giao dịch = 22:00 UTC hôm trước → 22:00 UTC (chuẩn FX, 17:00 New York). Phiên Âu mở 07:00 UTC,
 *    phiên Mỹ 13:00 UTC. Lệnh chưa chạm SL/TP bị đóng ở giá mở nến 20:00 UTC.
 *  - Mỗi ngày tối đa 1 lệnh. Chi phí: trừ spread (mặc định 0,4$) mỗi lệnh.
 *  - Trong cùng 1 nến H1 không biết giá đi đâu trước → luôn xử lý THẬN TRỌNG: chạm cả SL và TP tính
 *    thua; lệnh chờ khớp trong nến nào thì nến đó chỉ xét SL, không xét TP.
 *  - Tách mẫu: CHỌN tham số trên 2025 (in-sample), rồi chạy đúng tham số đó trên 2026 (out-of-sample)
 *    MỘT lần. Chỉ kết quả 2026 mới nói lên luật có lợi thế hay không.
 *  - R = bội số rủi ro (khoảng cách entry → SL). Rủi ro 0,5%/lệnh thì +10R ≈ +5% tài khoản.
 */

const DAY = 86400;
const HOUR = 3600;
const SPLIT = '2026-01-01';

type Day = { key: string; start: number; bars: Candle[]; open: number; high: number; low: number; close: number };
type Dir = 1 | -1;
export type DTrade = { day: string; dir: 'BUY' | 'SELL'; entry: number; sl: number; tp: number | null; exit: number; r: number; how: 'SL' | 'TP' | 'HẾT GIỜ' };
export type DStats = { n: number; winRate: number | null; avgR: number | null; totalR: number; tStat: number | null; maxDD: number; posMonths: string; perMonth: { month: string; n: number; r: number }[] };
export type DRuleResult = {
  id: string; name: string; desc: string; gridSize: number;
  chosen: string; // tham số được chọn trên 2025
  inSample: DStats; outSample: DStats;
  gridProfitableIS: number; gridProfitableOOS: number; // bao nhiêu bộ tham số có lãi ở mỗi giai đoạn
  verdict: 'ĐẠT' | 'KHÔNG ĐẠT';
  recent: DTrade[];
};
export type FixedRuleResult = {
  id: string; name: string; source: string; desc: string;
  all: DStats; y2025: DStats; y2026: DStats; verdict: 'ĐẠT' | 'KHÔNG ĐẠT'; recent: DTrade[];
};
export type DailyRulesResult = {
  from: string; to: string; split: string; spreadUsd: number; days: number;
  fixed?: FixedRuleResult[];
  random: { avgR: number; totalROOS: number; note: string };
  rules: DRuleResult[];
  notes: string[];
};

const r2 = (x: number) => Math.round(x * 100) / 100;
const r3 = (x: number) => Math.round(x * 1000) / 1000;
const iso = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);
const hourOf = (t: number) => new Date(t * 1000).getUTCHours();

function buildDays(h1: Candle[]): Day[] {
  const map = new Map<string, Candle[]>();
  for (const c of h1) {
    const k = iso(c.time + 2 * HOUR); // 22:00 UTC → ngày hôm sau
    const wd = new Date((c.time + 2 * HOUR) * 1000).getUTCDay();
    if (wd === 0 || wd === 6) continue;
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(c);
  }
  return [...map.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).filter(([, b]) => b.length >= 12).map(([key, bars]) => ({
    key, start: Date.parse(key + 'T00:00:00Z') / 1000 - 2 * HOUR, bars,
    open: bars[0].open, high: Math.max(...bars.map((b) => b.high)), low: Math.min(...bars.map((b) => b.low)), close: bars[bars.length - 1].close,
  }));
}

/** ATR14 theo ngày, chỉ dùng các ngày TRƯỚC ngày i */
function atrBefore(days: Day[], i: number, n = 14): number | null {
  if (i < n + 1) return null;
  let s = 0;
  for (let j = i - n; j < i; j++) {
    const d = days[j], pc = days[j - 1].close;
    s += Math.max(d.high - d.low, Math.abs(d.high - pc), Math.abs(d.low - pc));
  }
  return s / n;
}

/** Mô phỏng 1 lệnh. fromOpen = vào ở giá mở nến k (biết chắc giá); ngược lại là lệnh chờ khớp trong nến k. */
function simulate(bars: Candle[], k: number, dir: Dir, entry: number, sl: number, tp: number | null, exitAt: number, spread: number, fromOpen: boolean, day: string): DTrade | null {
  const risk = Math.abs(entry - sl);
  if (risk <= 0) return null;
  const SLIP = 0.1; // trượt giá cho lệnh dừng (lệnh chờ phá mức và cắt lỗ) — luôn bất lợi
  if (!fromOpen) entry += dir * SLIP;
  let exit: number | null = null, how: DTrade['how'] = 'HẾT GIỜ';
  for (let j = k; j < bars.length; j++) {
    const b = bars[j];
    if (b.time >= exitAt) { exit = b.open; break; }
    const hitSL = dir === 1 ? b.low <= sl : b.high >= sl;
    const hitTP = tp != null && (dir === 1 ? b.high >= tp : b.low <= tp);
    if (hitSL) { exit = sl - dir * SLIP; how = 'SL'; break; }
    if (hitTP && (fromOpen || j > k)) { exit = tp!; how = 'TP'; break; }
  }
  if (exit == null) exit = bars[bars.length - 1].close;
  const r = (dir * (exit - entry) - spread) / risk;
  return { day, dir: dir === 1 ? 'BUY' : 'SELL', entry: r2(entry), sl: r2(sl), tp: tp == null ? null : r2(tp), exit: r2(exit), r: r3(r), how };
}

function stats(tr: DTrade[]): DStats {
  const rs = tr.map((t) => t.r);
  const n = rs.length, tot = rs.reduce((s, x) => s + x, 0);
  const mean = n ? tot / n : 0;
  const sd = n > 1 ? Math.sqrt(rs.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1)) : 0;
  let peak = 0, cum = 0, dd = 0;
  for (const x of rs) { cum += x; peak = Math.max(peak, cum); dd = Math.min(dd, cum - peak); }
  const months = new Map<string, { n: number; r: number }>();
  for (const t of tr) { const m = t.day.slice(0, 7); const v = months.get(m) ?? { n: 0, r: 0 }; v.n++; v.r += t.r; months.set(m, v); }
  const perMonth = [...months.entries()].map(([month, v]) => ({ month, n: v.n, r: r3(v.r) }));
  return {
    n, winRate: n ? r3(rs.filter((x) => x > 0).length / n) : null, avgR: n ? r3(mean) : null, totalR: r3(tot),
    tStat: n > 1 && sd > 0 ? r2(mean / (sd / Math.sqrt(n))) : null, maxDD: r3(dd),
    posMonths: `${perMonth.filter((m) => m.r > 0).length}/${perMonth.length}`, perMonth,
  };
}

type Rule<P> = { id: string; name: string; desc: string; grid: P[]; label: (p: P) => string; run: (p: P, days: Day[], i: number, ctx: Ctx) => DTrade | null };
type Ctx = { spread: number; d1Close: (beforeDate: string, n: number) => number[] };

// ---------- Luật 1: theo xu hướng D1 ----------
type PTrend = { n: number; k: number; tpR: number | null };
const ruleTrend: Rule<PTrend> = {
  id: 'trend', name: 'Theo xu hướng D1',
  desc: '07:00 UTC (14h VN) mỗi ngày: giá đóng cửa hôm trước trên trung bình N ngày → MUA, dưới → BÁN. SL = k × ATR ngày, TP = tpR × rủi ro (hoặc giữ tới 20:00 UTC).',
  grid: [20, 50, 100].flatMap((n) => [0.5, 1].flatMap((k) => [1, 2, null].map((tpR) => ({ n, k, tpR })))),
  label: (p) => `TB ${p.n} ngày, SL ${p.k}×ATR, ${p.tpR ? `TP ${p.tpR}R` : 'không TP'}`,
  run: (p, days, i, ctx) => {
    const d = days[i], a = atrBefore(days, i);
    const closes = ctx.d1Close(d.key, p.n + 1);
    if (!a || closes.length < p.n + 1) return null;
    const last = closes[closes.length - 1], sma = closes.slice(-p.n).reduce((s, x) => s + x, 0) / p.n;
    const dir: Dir = last > sma ? 1 : -1;
    const k = d.bars.findIndex((b) => hourOf(b.time) === 7);
    if (k < 0) return null;
    const entry = d.bars[k].open, risk = p.k * a, sl = entry - dir * risk;
    return simulate(d.bars, k, dir, entry, sl, p.tpR ? entry + dir * p.tpR * risk : null, d.start + 22 * HOUR, ctx.spread, true, d.key);
  },
};

// ---------- Luật 2: phá vùng giá đầu phiên ----------
type PORB = { open: 7 | 13; m: 1 | 2; stop: 'opp' | 'mid'; tpR: number };
const ruleORB: Rule<PORB> = {
  id: 'orb', name: 'Phá vùng đầu phiên',
  desc: 'Đánh dấu cao/thấp của m giờ đầu phiên Âu (07:00 UTC) hoặc Mỹ (13:00 UTC). Giá phá cạnh nào trước thì vào theo chiều đó (lệnh chờ), SL ở cạnh đối diện hoặc giữa vùng, TP = tpR × rủi ro, đóng lúc 20:00 UTC.',
  grid: ([7, 13] as const).flatMap((open) => ([1, 2] as const).flatMap((m) => (['opp', 'mid'] as const).flatMap((stop) => [1, 1.5, 2].map((tpR) => ({ open, m, stop, tpR }))))),
  label: (p) => `${p.open === 7 ? 'Phiên Âu' : 'Phiên Mỹ'}, vùng ${p.m}h, SL ${p.stop === 'opp' ? 'cạnh đối diện' : 'giữa vùng'}, TP ${p.tpR}R`,
  run: (p, days, i, ctx) => {
    const d = days[i];
    const k0 = d.bars.findIndex((b) => hourOf(b.time) === p.open);
    if (k0 < 0 || k0 + p.m >= d.bars.length) return null;
    const rng = d.bars.slice(k0, k0 + p.m);
    if (rng.some((b, j) => hourOf(b.time) !== (p.open + j) % 24)) return null;
    const hi = Math.max(...rng.map((b) => b.high)), lo = Math.min(...rng.map((b) => b.low)), mid = (hi + lo) / 2;
    const exitAt = d.start + 22 * HOUR;
    for (let j = k0 + p.m; j < d.bars.length && d.bars[j].time < exitAt; j++) {
      const b = d.bars[j], up = b.high > hi, dn = b.low < lo;
      if (up && dn) return null; // cùng nến phá cả 2 cạnh → không rõ, bỏ ngày
      if (!up && !dn) continue;
      const dir: Dir = up ? 1 : -1, entry = up ? Math.max(hi, b.open) : Math.min(lo, b.open); // nhảy giá qua mức → khớp ở giá mở
      const sl = p.stop === 'mid' ? mid : up ? lo : hi;
      const risk = Math.abs(entry - sl);
      return simulate(d.bars, j, dir, entry, sl, entry + dir * p.tpR * risk, exitAt, ctx.spread, false, d.key);
    }
    return null;
  },
};

// ---------- Luật 3: đỉnh/đáy ngày hôm trước ----------
type PPDH = { mode: 'breakout' | 'fade'; k: number; tpR: number };
const rulePDH: Rule<PPDH> = {
  id: 'pdh', name: 'Đỉnh/đáy ngày hôm trước',
  desc: 'Từ 07:00 đến 20:00 UTC, lần đầu giá chạm đỉnh hoặc đáy hôm trước: kiểu "phá" thì vào theo chiều phá, kiểu "đảo" thì vào ngược lại. SL = k × ATR ngày, TP = tpR × rủi ro.',
  grid: (['breakout', 'fade'] as const).flatMap((mode) => [0.3, 0.6].flatMap((k) => [1, 1.5, 2].map((tpR) => ({ mode, k, tpR })))),
  label: (p) => `${p.mode === 'breakout' ? 'Phá' : 'Đảo chiều'}, SL ${p.k}×ATR, TP ${p.tpR}R`,
  run: (p, days, i, ctx) => {
    if (i < 1) return null;
    const d = days[i], prev = days[i - 1], a = atrBefore(days, i);
    if (!a) return null;
    const exitAt = d.start + 22 * HOUR, from = d.start + 9 * HOUR; // 07:00 UTC
    // nếu trước 07:00 giá đã vượt mức thì mức đó không còn "nguyên" → bỏ ngày
    const pre = d.bars.filter((b) => b.time < from);
    if (pre.some((b) => b.high >= prev.high || b.low <= prev.low)) return null;
    for (let j = 0; j < d.bars.length; j++) {
      const b = d.bars[j];
      if (b.time < from) continue;
      if (b.time >= exitAt) return null;
      const up = b.high >= prev.high, dn = b.low <= prev.low;
      if (up && dn) return null;
      if (!up && !dn) continue;
      const level = up ? prev.high : prev.low;
      const dir: Dir = (p.mode === 'breakout') === up ? 1 : -1;
      const fill = up ? Math.max(level, b.open) : Math.min(level, b.open); // nhảy giá qua mức → khớp ở giá mở
      const risk = p.k * a, sl = fill - dir * risk;
      return simulate(d.bars, j, dir, fill, sl, fill + dir * p.tpR * risk, exitAt, ctx.spread, false, d.key);
    }
    return null;
  },
};

// ---------- Luật 4: theo giờ (khung giờ chọn từ 2025) ----------
type PHour = { h: number; L: number; dir: Dir };

function runRule<P>(rule: Rule<P>, days: Day[], ctx: Ctx) {
  const isIdx = days.map((d, i) => (d.key < SPLIT ? i : -1)).filter((i) => i >= 0);
  const oosIdx = days.map((d, i) => (d.key >= SPLIT ? i : -1)).filter((i) => i >= 0);
  const evalSet = (p: P, idx: number[]) => idx.map((i) => rule.run(p, days, i, ctx)).filter((t): t is DTrade => !!t);
  let best: { p: P; tot: number } | null = null;
  let profIS = 0, profOOS = 0;
  for (const p of rule.grid) {
    const tIS = evalSet(p, isIdx), tot = tIS.reduce((s, t) => s + t.r, 0);
    if (tot > 0) profIS++;
    if (evalSet(p, oosIdx).reduce((s, t) => s + t.r, 0) > 0) profOOS++;
    if (tIS.length >= 50 && (!best || tot > best.tot)) best = { p, tot };
  }
  const p = best?.p ?? rule.grid[0];
  const IS = evalSet(p, isIdx), OOS = evalSet(p, oosIdx);
  return { p, IS, OOS, profIS, profOOS };
}

function verdictOf(s: DStats): 'ĐẠT' | 'KHÔNG ĐẠT' {
  return s.n >= 30 && (s.avgR ?? 0) > 0 && (s.tStat ?? 0) >= 1.5 ? 'ĐẠT' : 'KHÔNG ĐẠT';
}

export function runDailyRulesBacktest(input: { h1: Candle[]; d1: Candle[]; spreadUsd?: number; seed?: number }): DailyRulesResult {
  const spread = input.spreadUsd ?? 0.4;
  const days = buildDays(input.h1);
  if (days.length < 200) throw new Error('Thiếu dữ liệu H1 để backtest luật theo ngày');
  const d1 = [...input.d1].sort((a, b) => a.time - b.time);
  const ctx: Ctx = {
    spread,
    // giá đóng D1 đến hết ngày hôm trước (nến D1 ngày X đóng lúc 00:00 UTC ngày X+1, trước giờ vào lệnh 07:00)
    d1Close: (before, n) => {
      const cut = Date.parse(before + 'T00:00:00Z') / 1000 - DAY;
      const out: number[] = [];
      for (let j = d1.length - 1; j >= 0 && out.length < n; j--) if (d1[j].time <= cut) out.unshift(d1[j].close);
      return out;
    },
  };

  const rules: DRuleResult[] = [];
  for (const rule of [ruleTrend, ruleORB, rulePDH] as Rule<any>[]) {
    const r = runRule(rule, days, ctx);
    const oos = stats(r.OOS);
    rules.push({
      id: rule.id, name: rule.name, desc: rule.desc, gridSize: rule.grid.length, chosen: rule.label(r.p),
      inSample: stats(r.IS), outSample: oos, gridProfitableIS: r.profIS, gridProfitableOOS: r.profOOS,
      verdict: verdictOf(oos), recent: r.OOS.slice(-10),
    });
  }

  // Luật 4: tìm khung giờ có xu hướng rõ nhất trong 2025 (lợi nhuận trung bình / sai số), rồi giao dịch đúng khung đó.
  {
    const isDays = days.filter((d) => d.key < SPLIT);
    const cands: { h: number; L: number; t: number; dir: Dir }[] = [];
    for (const L of [2, 3, 4, 6]) for (let h = 0; h < 24; h++) {
      const rets: number[] = [];
      for (const d of isDays) {
        const a = d.bars.find((b) => hourOf(b.time) === h), z = d.bars.find((b) => hourOf(b.time) === (h + L) % 24 && b.time > (a?.time ?? 0));
        if (a && z && z.time - a.time === L * HOUR) rets.push((z.open - a.open) / a.open);
      }
      if (rets.length < 150) continue;
      const m = rets.reduce((s, x) => s + x, 0) / rets.length;
      const sd = Math.sqrt(rets.reduce((s, x) => s + (x - m) ** 2, 0) / (rets.length - 1));
      cands.push({ h, L, t: m / (sd / Math.sqrt(rets.length)), dir: m > 0 ? 1 : -1 });
    }
    cands.sort((a, b) => Math.abs(b.t) - Math.abs(a.t));
    const best = cands[0];
    const runHour = (p: PHour, idx: number[]) => idx.map((i) => {
      const d = days[i], a = atrBefore(days, i);
      const k = d.bars.findIndex((b) => hourOf(b.time) === p.h);
      if (!a || k < 0) return null;
      const entry = d.bars[k].open, risk = 0.5 * a;
      return simulate(d.bars, k, p.dir, entry, entry - p.dir * risk, null, d.bars[k].time + p.L * HOUR, spread, true, d.key);
    }).filter((t): t is DTrade => !!t);
    const isIdx = days.map((d, i) => (d.key < SPLIT ? i : -1)).filter((i) => i >= 0);
    const oosIdx = days.map((d, i) => (d.key >= SPLIT ? i : -1)).filter((i) => i >= 0);
    if (best) {
      const p: PHour = best;
      const IS = runHour(p, isIdx), OOS = runHour(p, oosIdx), oos = stats(OOS);
      const vn = (h: number) => `${String((h + 7) % 24).padStart(2, '0')}h VN`;
      rules.push({
        id: 'hour', name: 'Khung giờ cố định',
        desc: `Thử ${cands.length} khung giờ (2–6 tiếng) trên dữ liệu 2025, chọn khung có xu hướng rõ nhất về mặt thống kê, rồi mỗi ngày vào đúng chiều đó lúc mở khung, đóng lúc hết khung (SL khẩn cấp 0,5 × ATR ngày).`,
        gridSize: cands.length,
        chosen: `${best.dir === 1 ? 'MUA' : 'BÁN'} ${vn(best.h)} → ${vn(best.h + best.L)} (t = ${r2(best.t)} trên 2025)`,
        inSample: stats(IS), outSample: oos,
        gridProfitableIS: cands.length,
        gridProfitableOOS: cands.filter((c) => runHour(c, oosIdx).reduce((s2, t) => s2 + t.r, 0) > 0).length,
        verdict: verdictOf(oos), recent: OOS.slice(-10),
      });
    }
  }

  // Mốc so sánh: vào ngẫu nhiên MUA/BÁN lúc 07:00 UTC, SL 1×ATR, TP 1R — trung bình 200 lần gieo
  let seed = input.seed ?? 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  let sumR = 0, cnt = 0, oosTot = 0;
  const RUNS = 200;
  for (let run = 0; run < RUNS; run++) {
    for (let i = 15; i < days.length; i++) {
      const d = days[i], a = atrBefore(days, i);
      const k = d.bars.findIndex((b) => hourOf(b.time) === 7);
      if (!a || k < 0) continue;
      const dir: Dir = rnd() < 0.5 ? 1 : -1, entry = d.bars[k].open;
      const t = simulate(d.bars, k, dir, entry, entry - dir * a, entry + dir * a, d.start + 22 * HOUR, spread, true, d.key);
      if (!t) continue;
      sumR += t.r; cnt++;
      if (d.key >= SPLIT) oosTot += t.r;
    }
  }

  // ---- Giả thuyết lấy từ NGHIÊN CỨU đã công bố (không dò tham số) → kiểm tra trên toàn bộ dữ liệu ----
  const mom = (d: Day, n: number): Dir | 0 => {
    const c = ctx.d1Close(d.key, n + 1);
    if (c.length < n + 1) return 0;
    return c[c.length - 1] > c[0] ? 1 : -1;
  };
  const atHour = (d: Day, h: number) => d.bars.findIndex((b) => hourOf(b.time) === h);
  const fixedDefs: { id: string; name: string; source: string; desc: string; run: (d: Day, i: number) => DTrade | null }[] = [
    {
      id: 'asiaLong', name: 'Mua giờ châu Á',
      source: 'Blose & Gondhalekar (2014, 2018); luận văn CBS "Gold price dynamics around the clock"; WGC: vàng tăng giờ châu Á, giảm giờ Âu–Mỹ',
      desc: 'MUA lúc 06h VN (23:00 UTC), đóng lúc 14h VN (07:00 UTC, mở phiên Âu). SL khẩn cấp 0,5 × ATR ngày.',
      run: (d, i) => {
        const a = atrBefore(days, i), k = atHour(d, 23);
        if (!a || k < 0) return null;
        const e = d.bars[k].open;
        return simulate(d.bars, k, 1, e, e - 0.5 * a, null, d.start + 9 * HOUR, spread, true, d.key);
      },
    },
    {
      id: 'asiaLongMom', name: 'Mua giờ châu Á khi xu hướng 20 ngày tăng',
      source: 'Như trên + quán tính chuỗi thời gian (Moskowitz–Ooi–Pedersen 2012; WGC: momentum là động lực lớn nhất 2026)',
      desc: 'Như luật trên nhưng chỉ vào khi giá đóng cửa hôm qua cao hơn 20 phiên trước.',
      run: (d, i) => {
        if (mom(d, 20) !== 1) return null;
        const a = atrBefore(days, i), k = atHour(d, 23);
        if (!a || k < 0) return null;
        const e = d.bars[k].open;
        return simulate(d.bars, k, 1, e, e - 0.5 * a, null, d.start + 9 * HOUR, spread, true, d.key);
      },
    },
    {
      id: 'usShort', name: 'Bán giờ Mỹ',
      source: 'Blose & Gondhalekar: lợi nhuận phiên ngày COMEX âm; FXStreet/WGC 2026: các nhịp giảm chủ yếu ở giờ Mỹ',
      desc: 'BÁN lúc 20h VN (13:00 UTC), đóng lúc 3h VN (20:00 UTC). SL khẩn cấp 0,5 × ATR ngày.',
      run: (d, i) => {
        const a = atrBefore(days, i), k = atHour(d, 13);
        if (!a || k < 0) return null;
        const e = d.bars[k].open;
        return simulate(d.bars, k, -1, e, e + 0.5 * a, null, d.start + 22 * HOUR, spread, true, d.key);
      },
    },
    {
      id: 'pdhTrend', name: 'Phá đỉnh/đáy hôm qua theo xu hướng 50 ngày',
      source: 'Preprint Mahadzva 2026: mức bị quét dự báo giá đi TIẾP (65/66 lần), không đảo chiều; Osler 2005: xu hướng tăng tốc khi chạm cụm lệnh dừng',
      desc: 'Từ 14h VN, giá phá đỉnh hôm qua khi xu hướng 50 ngày tăng → MUA; phá đáy khi xu hướng giảm → BÁN. SL 0,6 × ATR, TP 1,5R, đóng 3h VN.',
      run: (d, i) => {
        if (i < 1) return null;
        const m = mom(d, 50), prev = days[i - 1], a = atrBefore(days, i);
        if (!m || !a) return null;
        const from = d.start + 9 * HOUR, exitAt = d.start + 22 * HOUR;
        if (d.bars.some((b) => b.time < from && (b.high >= prev.high || b.low <= prev.low))) return null;
        for (let j = 0; j < d.bars.length; j++) {
          const b = d.bars[j];
          if (b.time < from) continue;
          if (b.time >= exitAt) return null;
          const up = b.high >= prev.high, dn = b.low <= prev.low;
          if (up && dn) return null;
          if (!up && !dn) continue;
          if ((up ? 1 : -1) !== m) return null; // phá ngược xu hướng → bỏ ngày
          const lvl = up ? prev.high : prev.low, fill = up ? Math.max(lvl, b.open) : Math.min(lvl, b.open), risk = 0.6 * a;
          return simulate(d.bars, j, m, fill, fill - m * risk, fill + m * 1.5 * risk, exitAt, spread, false, d.key);
        }
        return null;
      },
    },
  ];
  const fixed: FixedRuleResult[] = fixedDefs.map((f) => {
    const tr = days.map((d, i) => f.run(d, i)).filter((t): t is DTrade => !!t);
    const all = stats(tr), y25 = stats(tr.filter((t) => t.day < SPLIT)), y26 = stats(tr.filter((t) => t.day >= SPLIT));
    const ok = all.n >= 60 && (all.avgR ?? 0) > 0 && (all.tStat ?? 0) >= 2 && (y25.avgR ?? 0) > 0 && (y26.avgR ?? 0) > 0;
    return { id: f.id, name: f.name, source: f.source, desc: f.desc, all, y2025: y25, y2026: y26, verdict: ok ? 'ĐẠT' : 'KHÔNG ĐẠT', recent: tr.slice(-10) };
  });

  return {
    fixed,
    from: days[0].key, to: days[days.length - 1].key, split: SPLIT, spreadUsd: spread, days: days.length,
    random: { avgR: r3(sumR / Math.max(1, cnt)), totalROOS: r3(oosTot / RUNS), note: 'Vào lệnh MUA/BÁN ngẫu nhiên lúc 14h VN, SL 1×ATR, TP 1R — trung bình 200 lần gieo.' },
    rules,
    notes: [
      'Tham số của mỗi luật được CHỌN trên 2025 rồi giữ nguyên chạy trên 2026 — chỉ cột 2026 mới đáng tin; cột 2025 luôn đẹp vì đã được chọn.',
      `"ĐẠT" = năm 2026 có ≥ 30 lệnh, R trung bình > 0 sau khi trừ spread ${spread}$, và t ≥ 1,5 (lãi khó là do may). Đạt rồi vẫn phải chạy demo 2–3 tháng.`,
      'Luật "khung giờ" thử rất nhiều khung để chọn 1 → dễ chọn trúng khung "may mắn" của 2025; kết quả 2026 của nó cần nghi ngờ nhiều nhất.',
      'Trong cùng 1 nến H1 luôn giả định điều xấu (chạm cả SL và TP → thua). Lệnh chờ và cắt lỗ đã cộng trượt giá 0,1$. Chưa tính swap qua đêm (lệnh đóng trong ngày nên swap ≈ 0) và giãn spread lúc ra tin.',
    ],
  };
}
