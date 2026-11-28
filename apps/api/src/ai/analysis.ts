import { atr, Candle, ema, rsi } from './indicators';

/**
 * Phân tích "chặt chẽ": MỌI con số (mức giá, khoảng cách $ và pips, SL theo ATR, TP, lot) do code
 * tính ở đây. AI chỉ được diễn giải các con số này — sau đó validateReply() soát lại câu trả lời,
 * con số nào không có trong FACTS sẽ bị bắt.
 *
 * Lý do: model ngôn ngữ tính toán rất ẩu (đã thấy thực tế: ghi "+6.23 pips" cho khoảng cách 6.23$
 * = 62 pips, gọi RSI 37 là "quá bán", SL 30 pips trong khi ATR H1 = 17$...).
 */

export type Trend = 'TĂNG' | 'GIẢM' | 'ĐI NGANG';

export type Level = { price: number; kind: 'support' | 'resistance'; source: string; distUsd: number; distPips: number };

export type Scenario = {
  side: 'BUY' | 'SELL';
  withTrend: boolean;
  entry: number;
  sl: number;
  tp1: number;
  tp2: number;
  riskUsd: number; // khoảng cách entry→SL tính bằng giá
  riskPips: number;
  rr1: number;
  rr2: number;
  blocker: Level | null; // mức cản nằm giữa entry và TP1
  lot: number | null;
  lossAtSlUsd: number | null;
  lossPct: number | null; // % số dư mất nếu chạm SL
  overRisk: boolean; // lot tối thiểu 0.01 vẫn vượt mức risk đặt ra
};

export type Facts = {
  symbol: string;
  time: string;
  price: number;
  bid: number | null;
  ask: number | null;
  spreadPips: number | null;
  pipSize: number;
  pipValuePerLot: number | null; // USD / pip / 1 lot chuẩn
  digits: number;
  h1: TfFacts | null;
  d1: TfFacts | null;
  atrH1: number | null;
  atrD1: number | null;
  pdh: number | null; // đỉnh ngày hôm trước
  pdl: number | null;
  todayHigh: number | null;
  todayLow: number | null;
  todayRangePctOfAdr: number | null;
  adr14: number | null; // biên độ ngày trung bình 14 ngày
  supports: Level[];
  resistances: Level[];
  bias: 'BUY' | 'SELL' | 'ĐỨNG NGOÀI';
  biasReason: string;
  scenarios: Scenario[];
  account: { balance: number | null; currency: string | null; riskPct: number };
  lotCalc: { riskPct: number; slPips: number; balance: number; lot: number; lossUsd: number } | null;
  candlesStale: boolean;
};

export type TfFacts = {
  tf: 'H1' | 'D1';
  close: number;
  ema20: number | null;
  ema50: number | null;
  ema200: number | null;
  rsi14: number | null;
  rsiLabel: string;
  trend: Trend;
};

// ---------- quy ước pip ----------
export function pipSpec(symbol: string, price: number): { pipSize: number; pipValue: number | null; digits: number } {
  const s = symbol.toUpperCase();
  if (s.startsWith('XAU')) return { pipSize: 0.1, pipValue: 10, digits: 2 }; // 1 lot = 100 oz → 0.1$ = 10$
  if (s.startsWith('XAG')) return { pipSize: 0.01, pipValue: 50, digits: 3 }; // 1 lot = 5000 oz
  if (s.endsWith('JPY')) return { pipSize: 0.01, pipValue: s.startsWith('USD') ? +(1000 / price).toFixed(2) : null, digits: 3 };
  if (s.endsWith('USD')) return { pipSize: 0.0001, pipValue: 10, digits: 5 };
  if (s.startsWith('USD')) return { pipSize: 0.0001, pipValue: +(10 / price).toFixed(2), digits: 5 };
  return { pipSize: 0.0001, pipValue: null, digits: 5 }; // cặp chéo: không tự tính lot
}

const round = (x: number, d: number) => +x.toFixed(d);

export function rsiLabel(v: number | null): string {
  if (v == null) return 'không đủ dữ liệu';
  if (v >= 70) return 'quá mua';
  if (v <= 30) return 'quá bán';
  if (v >= 55) return 'nghiêng tăng';
  if (v <= 45) return 'nghiêng giảm';
  return 'trung tính';
}

export function trendOf(price: number, fast: number | null, slow: number | null): Trend {
  if (fast == null || slow == null) return 'ĐI NGANG';
  if (fast > slow && price > slow) return 'TĂNG';
  if (fast < slow && price < slow) return 'GIẢM';
  return 'ĐI NGANG';
}

function tfFacts(tf: 'H1' | 'D1', c: Candle[], price: number, d: number): TfFacts | null {
  if (c.length < 30) return null;
  const closes = c.map((x) => x.close);
  const r_ = (x: number | null) => (x == null ? null : round(x, d));
  const e20 = r_(ema(closes, 20)), e50 = r_(ema(closes, 50)), e200 = r_(ema(closes, 200));
  const r = rsi(closes);
  // D1 dùng EMA50/EMA200 cho xu hướng lớn (nếu đủ dữ liệu), H1 dùng EMA20/EMA50
  const trend = tf === 'D1' && e200 != null ? trendOf(price, e50, e200) : trendOf(price, e20, e50);
  return { tf, close: round(closes[closes.length - 1], d), ema20: e20, ema50: e50, ema200: e200, rsi14: r, rsiLabel: rsiLabel(r), trend };
}

/** Swing high/low (fractal ±k nến) */
function swings(c: Candle[], k = 3): { highs: number[]; lows: number[] } {
  const highs: number[] = [], lows: number[] = [];
  for (let i = k; i < c.length - k; i++) {
    let isH = true, isL = true;
    for (let j = i - k; j <= i + k; j++) {
      if (c[j].high > c[i].high) isH = false;
      if (c[j].low < c[i].low) isL = false;
    }
    if (isH) highs.push(c[i].high);
    if (isL) lows.push(c[i].low);
  }
  return { highs, lows };
}

/** Gộp các mức gần nhau (trong `tol`) thành 1 mức, giữ nguồn mạnh nhất */
function cluster(levels: { price: number; source: string; weight: number }[], tol: number) {
  const sorted = [...levels].sort((a, b) => a.price - b.price);
  const out: { price: number; source: string; weight: number }[] = [];
  for (const l of sorted) {
    const last = out[out.length - 1];
    if (last && Math.abs(l.price - last.price) <= tol) {
      if (l.weight > last.weight) { last.price = l.price; last.source = l.source; }
      last.weight += l.weight;
    } else out.push({ ...l });
  }
  return out;
}

export function buildFacts(input: {
  symbol: string;
  h1: Candle[];
  d1: Candle[];
  spot: { price: number; bid?: number | null; ask?: number | null } | null;
  balance: number | null;
  currency: string | null;
  riskPct?: number;
  question?: string;
}): Facts {
  const { symbol, h1, d1 } = input;
  const candleClose = h1.length ? h1[h1.length - 1].close : d1.length ? d1[d1.length - 1].close : null;
  const price = input.spot?.price ?? candleClose;
  if (price == null) throw new Error('Không có giá hiện tại');
  const spec = pipSpec(symbol, price);
  const d = spec.digits;
  const toPips = (x: number) => Math.round(Math.abs(x) / spec.pipSize);
  const candlesStale = candleClose != null && Math.abs(candleClose - price) / price > 0.01;

  const hF = tfFacts('H1', h1, price, d);
  const dF = tfFacts('D1', d1, price, d);
  const atrH1 = h1.length > 15 ? atr(h1) : null;
  const atrD1 = d1.length > 15 ? atr(d1) : null;

  // Biên độ ngày
  const lastD = d1[d1.length - 1];
  const adrSlice = d1.slice(-15, -1);
  const adr14 = adrSlice.length >= 10 ? adrSlice.reduce((s, c) => s + (c.high - c.low), 0) / adrSlice.length : null;
  // Đỉnh/đáy hôm nay lấy từ nến H1 của ngày UTC hiện tại (khớp giá spot hơn nến D1)
  const dayStart = Math.floor(Date.now() / 86_400_000) * 86_400;
  const todayH1 = candlesStale ? [] : h1.filter((c) => c.time >= dayStart);
  const todayHigh = todayH1.length ? Math.max(price, ...todayH1.map((c) => c.high)) : lastD && !candlesStale ? Math.max(lastD.high, price) : null;
  const todayLow = todayH1.length ? Math.min(price, ...todayH1.map((c) => c.low)) : lastD && !candlesStale ? Math.min(lastD.low, price) : null;
  // Nến D1 cuối có thể là ngày hôm nay (đang chạy) hoặc hôm qua → chọn đúng nến "hôm qua"
  const prevD = lastD && lastD.time >= dayStart ? d1[d1.length - 2] : lastD;

  // Mức hỗ trợ / kháng cự: swing H1 (≈ 5 ngày gần nhất), swing D1 (≈ 3 tháng), PDH/PDL
  const unit = atrH1 ?? price * 0.002;
  const raw: { price: number; source: string; weight: number }[] = [];
  if (!candlesStale) {
    const sh = swings(h1.slice(-120), 3);
    sh.highs.forEach((p) => raw.push({ price: p, source: 'đỉnh H1', weight: 1 }));
    sh.lows.forEach((p) => raw.push({ price: p, source: 'đáy H1', weight: 1 }));
    const sd = swings(d1.slice(-70), 2);
    sd.highs.forEach((p) => raw.push({ price: p, source: 'đỉnh D1', weight: 2 }));
    sd.lows.forEach((p) => raw.push({ price: p, source: 'đáy D1', weight: 2 }));
    if (prevD) {
      raw.push({ price: prevD.high, source: 'đỉnh hôm qua (PDH)', weight: 3 });
      raw.push({ price: prevD.low, source: 'đáy hôm qua (PDL)', weight: 3 });
    }
  }
  const merged = cluster(raw, unit * 0.3);
  const minGap = unit * 0.15; // bỏ mức dính sát giá
  const mk = (l: { price: number; source: string }, kind: Level['kind']): Level => ({
    price: round(l.price, d), kind, source: l.source,
    distUsd: round(Math.abs(l.price - price), d), distPips: toPips(l.price - price),
  });
  const resistances = merged.filter((l) => l.price > price + minGap).sort((a, b) => a.price - b.price).slice(0, 3).map((l) => mk(l, 'resistance'));
  const supports = merged.filter((l) => l.price < price - minGap).sort((a, b) => b.price - a.price).slice(0, 3).map((l) => mk(l, 'support'));

  // Thiên hướng: chỉ theo khi H1 và D1 cùng chiều
  let bias: Facts['bias'] = 'ĐỨNG NGOÀI';
  let biasReason = 'Thiếu dữ liệu xu hướng.';
  if (hF && dF) {
    if (hF.trend === 'TĂNG' && dF.trend === 'TĂNG') { bias = 'BUY'; biasReason = 'H1 và D1 cùng xu hướng TĂNG.'; }
    else if (hF.trend === 'GIẢM' && dF.trend === 'GIẢM') { bias = 'SELL'; biasReason = 'H1 và D1 cùng xu hướng GIẢM.'; }
    else biasReason = `H1 ${hF.trend}, D1 ${dF.trend} — hai khung không đồng thuận, ưu tiên đứng ngoài hoặc chỉ lướt ngắn với khối lượng nhỏ.`;
  }

  // Kịch bản: SL = xa hơn giữa (mức hỗ trợ/kháng cự gần nhất ± 0.3 ATR) và 1.5 ATR, tối đa 3 ATR
  const riskPct = input.riskPct ?? 1;
  const balance = input.balance;
  const lotFor = (riskUsd: number) => {
    if (!balance || !spec.pipValue) return { lot: null, loss: null, pct: null, over: false };
    const pips = riskUsd / spec.pipSize;
    let lot = Math.floor(((balance * riskPct) / 100 / (pips * spec.pipValue)) * 100) / 100;
    const over = lot < 0.01;
    if (over) lot = 0.01; // khối lượng nhỏ nhất sàn cho phép
    const loss = round(lot * pips * spec.pipValue, 2);
    return { lot, loss, pct: round((loss / balance) * 100, 1), over };
  };
  const scenarios: Scenario[] = [];
  if (atrH1) {
    const bid = input.spot?.bid ?? price, ask = input.spot?.ask ?? price;
    for (const side of ['BUY', 'SELL'] as const) {
      const bull = side === 'BUY';
      const entry = bull ? ask : bid;
      const lvl = bull ? supports[0] : resistances[0];
      const structural = lvl ? (bull ? lvl.price - 0.3 * atrH1 : lvl.price + 0.3 * atrH1) : null;
      let risk = 1.5 * atrH1;
      if (structural != null) risk = Math.max(risk, Math.abs(entry - structural));
      risk = Math.min(risk, 3 * atrH1);
      const sl = bull ? entry - risk : entry + risk;
      const tp1 = bull ? entry + 1.5 * risk : entry - 1.5 * risk;
      const tp2 = bull ? entry + 2.5 * risk : entry - 2.5 * risk;
      const ahead = bull ? resistances : supports;
      const blocker = ahead.find((l) => (bull ? l.price < tp1 : l.price > tp1)) ?? null;
      const { lot, loss, pct, over } = lotFor(risk);
      scenarios.push({
        side, withTrend: bias === side,
        entry: round(entry, d), sl: round(sl, d), tp1: round(tp1, d), tp2: round(tp2, d),
        riskUsd: round(risk, d), riskPips: toPips(risk), rr1: 1.5, rr2: 2.5, blocker, lot, lossAtSlUsd: loss, lossPct: pct, overRisk: over,
      });
    }
  }

  // Câu hỏi kiểu "Risk 2% thì lot bao nhiêu với SL 30 pips (số dư 1000$)?" → code tính sẵn
  let lotCalc: Facts['lotCalc'] = null;
  const q = input.question ?? '';
  const mRisk = q.match(/(\d+(?:[.,]\d+)?)\s*%/);
  const mSl = q.match(/(\d+(?:[.,]\d+)?)\s*pips?/i);
  const mBal = q.match(/(?:số dư|balance|vốn|tài khoản)\D{0,6}(\d[\d.,]*)|(\d[\d.,]*)\s*(?:\$|usd)/i);
  if (mSl && spec.pipValue) {
    const num = (s: string) => parseFloat(s.replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.'));
    const rp = mRisk ? num(mRisk[1]) : riskPct;
    const slp = num(mSl[1]);
    const bal = mBal ? num(mBal[1] ?? mBal[2]) : balance;
    if (bal && slp > 0 && rp > 0) {
      const lot = Math.floor(((bal * rp) / 100 / (slp * spec.pipValue)) * 100) / 100;
      lotCalc = { riskPct: rp, slPips: slp, balance: bal, lot, lossUsd: round(lot * slp * spec.pipValue, 2) };
    }
  }

  const bid = input.spot?.bid != null ? round(input.spot.bid, d) : null;
  const ask = input.spot?.ask != null ? round(input.spot.ask, d) : null;
  return {
    symbol: symbol.toUpperCase(), time: new Date().toISOString(),
    price: round(price, d), bid, ask,
    spreadPips: bid != null && ask != null ? round(Math.abs(ask - bid) / spec.pipSize, 1) : null,
    pipSize: spec.pipSize, pipValuePerLot: spec.pipValue, digits: d,
    h1: hF, d1: dF,
    atrH1: atrH1 != null ? round(atrH1, d) : null, atrD1: atrD1 != null ? round(atrD1, d) : null,
    pdh: prevD ? round(prevD.high, d) : null, pdl: prevD ? round(prevD.low, d) : null,
    todayHigh: todayHigh != null ? round(todayHigh, d) : null, todayLow: todayLow != null ? round(todayLow, d) : null,
    adr14: adr14 != null ? round(adr14, d) : null,
    todayRangePctOfAdr: adr14 && todayHigh != null && todayLow != null ? Math.round(((todayHigh - todayLow) / adr14) * 100) : null,
    supports, resistances, bias, biasReason, scenarios,
    account: { balance, currency: input.currency, riskPct },
    lotCalc, candlesStale,
  };
}

// ---------- trình bày FACTS cho AI ----------
export function factsToText(f: Facts): string {
  const n = (x: number | null | undefined) => (x == null ? 'n/a' : String(x));
  const L: string[] = [];
  L.push(`FACTS ${f.symbol} — tính lúc ${f.time} (UTC)`);
  L.push(`Giá hiện tại: ${f.price}${f.bid != null ? ` (Bid ${f.bid} / Ask ${f.ask}, spread ${f.spreadPips} pips)` : ''}`);
  L.push(`Quy ước: 1 pip = ${f.pipSize}$ giá${f.pipValuePerLot ? `; 1 pip với 1 lot = ${f.pipValuePerLot}$` : ''}. Khoảng cách 1$ giá = ${Math.round(1 / f.pipSize)} pips.`);
  for (const t of [f.h1, f.d1]) {
    if (!t) continue;
    L.push(`[${t.tf}] Xu hướng: ${t.trend} | EMA20 ${n(t.ema20)} | EMA50 ${n(t.ema50)}${t.ema200 != null ? ` | EMA200 ${t.ema200}` : ''} | RSI14 ${n(t.rsi14)} (${t.rsiLabel})`);
  }
  L.push(`ATR14 H1: ${n(f.atrH1)}$ (${f.atrH1 ? Math.round(f.atrH1 / f.pipSize) : 'n/a'} pips) | ATR14 D1: ${n(f.atrD1)}$`);
  L.push(`Biên độ ngày TB 14 phiên (ADR): ${n(f.adr14)}$ | Hôm nay: cao ${n(f.todayHigh)} – thấp ${n(f.todayLow)} (${n(f.todayRangePctOfAdr)}% ADR) | Hôm qua: cao ${n(f.pdh)} – thấp ${n(f.pdl)}`);
  L.push('Kháng cự gần (trên giá): ' + (f.resistances.map((l) => `${l.price} [${l.source}, cách +${l.distUsd}$ = ${l.distPips} pips]`).join('; ') || 'không có'));
  L.push('Hỗ trợ gần (dưới giá): ' + (f.supports.map((l) => `${l.price} [${l.source}, cách -${l.distUsd}$ = ${l.distPips} pips]`).join('; ') || 'không có'));
  L.push(`Tín hiệu xu hướng EMA (chỉ tham khảo, KHÔNG phải luận điểm chính): ${f.bias} — ${f.biasReason}`);
  for (const s of f.scenarios) {
    L.push(
      `Kịch bản ${s.side}${s.withTrend ? ' (thuận xu hướng)' : ' (ngược/không rõ xu hướng)'}: entry ${s.entry} | SL ${s.sl} (rủi ro ${s.riskUsd}$ = ${s.riskPips} pips) | TP1 ${s.tp1} (R:R 1:${s.rr1}) | TP2 ${s.tp2} (R:R 1:${s.rr2})` +
        (s.blocker ? ` | lưu ý: ${s.blocker.source} ${s.blocker.price} chắn trước TP1` : '') +
        (s.lot != null
          ? s.overRisk
            ? ` | lot ${s.lot} (khối lượng TỐI THIỂU) → mất ${s.lossAtSlUsd}$ = ${s.lossPct}% số dư nếu chạm SL, VƯỢT mức risk ${f.account.riskPct}% — tài khoản quá nhỏ cho SL này`
            : ` | lot ${s.lot} (risk ${f.account.riskPct}% số dư ${f.account.balance} ${f.account.currency ?? ''} → mất ${s.lossAtSlUsd}$ nếu chạm SL)`
          : ''),
    );
  }
  if (f.account.balance == null) L.push('Người dùng CHƯA khai báo số dư tài khoản MT5 → không tính lot cho kịch bản.');
  if (f.lotCalc) {
    const c = f.lotCalc;
    L.push(`Tính lot theo câu hỏi: số dư ${c.balance}$, risk ${c.riskPct}%, SL ${c.slPips} pips → lot ${c.lot} (mất ${c.lossUsd}$ nếu chạm SL)`);
  }
  if (f.candlesStale) L.push('CẢNH BÁO: dữ liệu nến lệch >1% so với giá spot — các mức kỹ thuật không đáng tin, nói rõ điều này.');
  return L.join('\n');
}

// ---------- kiểm tra câu trả lời của AI ----------
const NUM_RE = /(?<![\w.])\d{1,3}(?:[ ,.]\d{3})+(?:[.,]\d+)?(?![\w])|(?<![\w.])\d+(?:[.,]\d+)?(?![\w])/g;

function parseNum(s: string): number {
  // "3,646.18" | "3.646,18" | "3646.18" | "3646,18" | "10 000"
  const t = s.replace(/\s/g, '');
  if (/^\d{1,3}([.,]\d{3})+([.,]\d+)?$/.test(t)) {
    const sepThousand = t[t.search(/[.,]/)];
    const dec = sepThousand === ',' ? '.' : ',';
    return parseFloat(t.split(sepThousand).join('').replace(dec, '.'));
  }
  return parseFloat(t.replace(',', '.'));
}

export function allowedNumbers(f: Facts, extraText = ''): { prices: number[]; pips: number[]; lots: number[] } {
  const prices: number[] = [];
  const pips: number[] = [];
  const lots: number[] = [];
  const push = (x: number | null | undefined, arr = prices) => { if (x != null && isFinite(x)) arr.push(x); };
  push(f.price); push(f.bid); push(f.ask); push(f.pdh); push(f.pdl); push(f.todayHigh); push(f.todayLow);
  for (const t of [f.h1, f.d1]) if (t) { push(t.close); push(t.ema20); push(t.ema50); push(t.ema200); }
  for (const l of [...f.supports, ...f.resistances]) { push(l.price); push(l.distPips, pips); }
  for (const s of f.scenarios) {
    [s.entry, s.sl, s.tp1, s.tp2].forEach((x) => push(x));
    push(s.riskPips, pips); push(s.lot, lots);
    push(Math.round(Math.abs(s.tp1 - s.entry) / f.pipSize), pips);
    push(Math.round(Math.abs(s.tp2 - s.entry) / f.pipSize), pips);
  }
  if (f.atrH1) push(Math.round(f.atrH1 / f.pipSize), pips);
  if (f.atrD1) push(Math.round(f.atrD1 / f.pipSize), pips);
  if (f.adr14) push(Math.round(f.adr14 / f.pipSize), pips);
  push(f.spreadPips, pips);
  if (f.lotCalc) { push(f.lotCalc.slPips, pips); push(f.lotCalc.lot, lots); }
  // Số người dùng tự nêu trong câu hỏi cũng hợp lệ
  for (const m of extraText.match(NUM_RE) ?? []) { const v = parseNum(m); prices.push(v); pips.push(v); lots.push(v); }
  return { prices, pips, lots };
}

/** Trả về danh sách vấn đề (rỗng = đạt). Chỉ soát các số "dạng giá" (gần giá hiện tại), số pips, số lot,
 *  nhãn RSI và ký hiệu LaTeX không hiển thị được. */
export function validateReply(reply: string, f: Facts, userText = '', extra: { prices: number[]; lots: number[] } = { prices: [], lots: [] }): string[] {
  const issues: string[] = [];
  const ok = allowedNumbers(f, userText);
  ok.prices.push(...extra.prices);
  ok.lots.push(...extra.lots);
  const tolPrice = Math.max(f.pipSize * 6, f.price * 0.00025); // cho phép làm tròn (≈0.9$ với vàng)
  const near = (x: number, arr: number[], tol: number) => arr.some((a) => Math.abs(a - x) <= tol);
  const seen = new Set<string>();

  let m: RegExpExecArray | null;
  const re = new RegExp(NUM_RE.source, 'g');
  while ((m = re.exec(reply))) {
    const raw = m[0];
    const v = parseNum(raw);
    if (!isFinite(v)) continue;
    const after = reply.slice(m.index + raw.length, m.index + raw.length + 8).toLowerCase();
    const key = `${raw}|${after.slice(0, 4)}`;
    if (seen.has(key)) continue;
    seen.add(key);

    if (/^\s*pips?\b/.test(after)) {
      if (!near(v, ok.pips, Math.max(2, v * 0.03))) issues.push(`"${raw} pips" không khớp khoảng cách nào trong dữ liệu`);
      continue;
    }
    const before = reply.slice(Math.max(0, m.index - 10), m.index).toLowerCase();
    if (/^\s*lots?\b/.test(after) || /lots?\s*[:=]?\s*$/.test(before)) {
      if (!near(v, ok.lots, 0.011)) issues.push(`"${raw} lot" không khớp phép tính lot của hệ thống`);
      continue;
    }
    if (/^\s*%/.test(after) || /1\s*:\s*$/.test(before)) continue; // phần trăm, tỉ lệ R:R
    // số dạng giá: trong ±25% quanh giá hiện tại (cặp FX giá nhỏ: phải có ≥3 chữ số thập phân)
    const decimals = (raw.split(/[.,]/)[1] ?? '').length;
    if (f.price < 50 && decimals < 3) continue;
    if (v > f.price * 0.75 && v < f.price * 1.25 && v >= 1) {
      if (!near(v, ok.prices, tolPrice)) issues.push(`mức giá ${raw} không có trong dữ liệu`);
    }
  }

  const rsis = [f.h1?.rsi14, f.d1?.rsi14].filter((x): x is number => x != null);
  if (/quá bán/i.test(reply) && rsis.length && rsis.every((r) => r > 30)) issues.push('gọi là "quá bán" trong khi RSI các khung đều > 30');
  if (/quá mua/i.test(reply) && rsis.length && rsis.every((r) => r < 70)) issues.push('gọi là "quá mua" trong khi RSI các khung đều < 70');
  if (/\\(frac|text|times|\[|\])/.test(reply)) issues.push('dùng ký hiệu LaTeX (\\frac, \\[ …) không hiển thị được');
  return [...new Set(issues)];
}
