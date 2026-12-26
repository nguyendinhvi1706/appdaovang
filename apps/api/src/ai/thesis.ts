import { Candle } from '../market/market.service';
import type { MacroSnapshot, SeriesPoint } from '../market/macro.service';
import { detectStructure, detectSwings, StructureEvent } from '../smc/smc.engine';
import { atr } from './indicators';

/**
 * Chấm điểm luận điểm theo Bài 15 giáo trình "Macro → Forex / XAUUSD":
 *   6 yếu tố, mỗi yếu tố +1 (đồng thuận) / −1 (mâu thuẫn) / 0 (trung tính/chưa có).
 *   ≥ +4: luận điểm mạnh · +1…+3: trung bình (giảm khối lượng) · ≤ 0: không có luận điểm → đứng ngoài.
 * + 3 tình huống bắt buộc đứng ngoài, + "điều gì chứng minh luận điểm SAI" (Phụ lục 4).
 * Toàn bộ do code tính từ dữ liệu thật — không có bước nào để AI tự suy đoán.
 */

export type Dir = 'BULL' | 'BEAR'; // BULL = luận điểm "vàng tăng", BEAR = "vàng giảm"
/** score: điểm tính theo chiều luận điểm đang chọn. lean: nghiêng về phía nào của vàng (dương là có lợi), không phụ thuộc luận điểm. */
export type Factor = { key: string; name: string; state: string; score: number; detail: string; weight?: number; editable?: boolean; lean?: number };
/** Lực không nhạy lãi suất (địa chính trị, NHTW mua vàng, năng lượng…) — người dùng tự đánh giá */
export type NonRateForce = { dir: 'SUPPORT' | 'PRESSURE' | 'NONE'; note: string; setAt: string; expiresAt: string };
export type Sweep = {
  side: 'SSL' | 'BSL'; // quét thanh khoản dưới (SSL → thiên tăng) / trên (BSL → thiên giảm)
  level: number; levelTime: number; sweepTime: number; extreme: number;
  closeBack: boolean; confirm: { type: 'CHOCH' | 'BOS'; tf: 'M15' | 'H1'; time: number; price: number } | null;
};
export type Thesis = {
  symbol: string; time: string; price: number;
  dir: Dir | null; dirLabel: string;
  score: number; grade: 'MẠNH' | 'TRUNG BÌNH' | 'KHÔNG CÓ LUẬN ĐIỂM';
  factors: Factor[];
  altScore: number; // điểm của luận điểm ngược lại (để thấy độ cách biệt)
  standAside: { rule: string; active: boolean; detail: string }[];
  mustStandAside: boolean;
  structure: { h4: 'TĂNG' | 'GIẢM' | 'CHƯA RÕ'; d1: 'TĂNG' | 'GIẢM' | 'CHƯA RÕ'; lastH4: StructureEvent | null; lastD1: StructureEvent | null };
  liquidity: { bsl: number[]; ssl: number[] };
  sweep: Sweep | null;
  correlations: { realYield: number | null; dxy: number | null; rateWeight: number; dxyWeight: number; note: string };
  nonRate: (NonRateForce & { expired: boolean }) | null;
  plan: {
    watchZone: string; invalidation: number | null; invalidationText: string; macroInvalidation: string;
    slUsd: number | null; riskPct: number; lot: number | null; lossUsd: number | null; lossPct: number | null; overRisk: boolean; target: number | null;
  } | null;
  dataGaps: string[];
};

const r2 = (x: number) => Math.round(x * 100) / 100;

// ---------- cấu trúc ----------
function trendOf(events: StructureEvent[]): 'TĂNG' | 'GIẢM' | 'CHƯA RÕ' {
  const last = events[events.length - 1];
  return !last ? 'CHƯA RÕ' : last.direction === 'bull' ? 'TĂNG' : 'GIẢM';
}

/** BSL/SSL chưa bị quét: đỉnh/đáy swing mà sau đó CHƯA có nến đóng cửa vượt qua */
export function liquidityPools(c: Candle[], price: number, lb = 3) {
  const sw = detectSwings(c, lb);
  const bsl: number[] = [], ssl: number[] = [];
  for (const s of sw) {
    const after = c.slice(s.index + 1);
    if (s.kind === 'high' && s.price > price && !after.some((x) => x.close > s.price)) bsl.push(s.price);
    if (s.kind === 'low' && s.price < price && !after.some((x) => x.close < s.price)) ssl.push(s.price);
  }
  const uniq = (a: number[]) => [...new Set(a.map(r2))];
  return { bsl: uniq(bsl.sort((a, b) => a - b)).slice(0, 3), ssl: uniq(ssl.sort((a, b) => b - a)).slice(0, 3) };
}

/**
 * Sweep đủ 3 điều kiện (Bài 13):
 *  1. vùng thanh khoản rõ từ trước — swing đã "xác nhận" (đủ lb nến bên phải) TRƯỚC nến quét;
 *  2. giá ĐÓNG CỬA quay lại trong vùng (cùng nến hoặc tối đa 2 nến sau), không chỉ là bóng nến;
 *  3. có chuyển dịch cấu trúc (CHoCH/BOS) cùng chiều SAU cú quét — xét M15 rồi H1.
 */
export function findSweep(h1: Candle[], m15: Candle[], lookbackBars = 48, lb = 3): Sweep | null {
  const sw = detectSwings(h1, lb);
  const evH1 = detectStructure(h1, sw);
  const evM15 = m15.length > 30 ? detectStructure(m15, detectSwings(m15, 2)) : [];
  const start = Math.max(0, h1.length - lookbackBars);
  let best: Sweep | null = null;
  let bestValid: Sweep | null = null;

  for (const s of sw) {
    // Nến quét = nến ĐẦU TIÊN vượt qua swing (trước đó vùng còn "nguyên"). Swing là cực trị trong ±lb
    // nến nên không nến nào trong lb nến kế tiếp vượt được nó → điều kiện 1 (vùng rõ từ trước) tự thỏa.
    let i = -1;
    for (let j = s.index + 1; j < h1.length; j++) {
      if (s.kind === 'low' ? h1[j].low < s.price : h1[j].high > s.price) { i = j; break; }
    }
    if (i < start || i < 0 || s.index + lb >= i) continue;
    const c = h1[i];
    const isSSL = s.kind === 'low';
    // điều kiện 2: đóng cửa quay lại trong vùng (nến quét hoặc 2 nến sau)
    const win = h1.slice(i, i + 3);
    const closeBack = win.some((x) => (isSSL ? x.close > s.price : x.close < s.price));
    const extreme = isSSL ? Math.min(...win.map((x) => x.low)) : Math.max(...win.map((x) => x.high));
    // điều kiện 3: cấu trúc cùng chiều sau cú quét
    const want = isSSL ? 'bull' : 'bear';
    const after = (ev: StructureEvent[]) => ev.find((e) => e.time > c.time && e.direction === want);
    const m = after(evM15), h = after(evH1);
    const confirm = m ? { type: m.type, tf: 'M15' as const, time: m.time, price: r2(m.price) }
      : h ? { type: h.type, tf: 'H1' as const, time: h.time, price: r2(h.price) } : null;
    const cand: Sweep = { side: isSSL ? 'SSL' : 'BSL', level: r2(s.price), levelTime: s.time, sweepTime: c.time, extreme: r2(extreme), closeBack, confirm };
    // Cú quét đã thất bại: sau đó có nến ĐÓNG CỬA vượt qua chính cực trị của cú quét
    const failed = h1.slice(i + 3).some((x) => (isSSL ? x.close < extreme : x.close > extreme));
    if (closeBack && confirm && !failed) { if (!bestValid || cand.sweepTime >= bestValid.sweepTime) bestValid = cand; }
    if (!best || cand.sweepTime >= best.sweepTime) best = cand;
  }
  // Ưu tiên cú quét ĐÃ đủ điều kiện gần nhất — không để một cú quét nhỏ mới hơn (chưa kịp xác nhận) che mất nó
  return bestValid ?? best;
}

/** Tương quan Pearson giữa % thay đổi giá vàng theo ngày và thay đổi của chuỗi kia (cùng ngày) */
export function dailyCorr(gold: Candle[], other: SeriesPoint[], days = 60, pct = false): number | null {
  const g = new Map(gold.map((c) => [new Date(c.time * 1000).toISOString().slice(0, 10), c.close]));
  const pts = other.filter((p) => g.has(p.date));
  const xs: number[] = [], ys: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    const a = g.get(pts[i - 1].date)!, b = g.get(pts[i].date)!;
    xs.push((b / a - 1) * 100);
    ys.push(pct ? (pts[i].value / pts[i - 1].value - 1) * 100 : pts[i].value - pts[i - 1].value);
  }
  const n = Math.min(xs.length, days);
  if (n < 20) return null;
  const X = xs.slice(-n), Y = ys.slice(-n);
  const mx = X.reduce((s, x) => s + x, 0) / n, my = Y.reduce((s, y) => s + y, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (X[i] - mx) * (Y[i] - my); sxx += (X[i] - mx) ** 2; syy += (Y[i] - my) ** 2; }
  return sxx && syy ? +(sxy / Math.sqrt(sxx * syy)).toFixed(2) : null;
}

export function buildThesis(input: {
  symbol: string; price: number;
  h1: Candle[]; h4: Candle[]; d1: Candle[]; m15: Candle[];
  macro: MacroSnapshot | null;
  recentTrades: { result: string; closedAt: Date | null }[];
  balance: number | null;
  nonRate?: NonRateForce | null;
  now?: number;
  /** Tham số cho backtest: ngưỡng (bp, %DXY), có giảm ½ theo tương quan không, có tách 2Y/lợi suất thực như cách cũ không */
  params?: { bpTh?: number; dxyTh?: number; corrWeight?: boolean; separateRates?: boolean };
}): Thesis {
  const P = { bpTh: 5, dxyTh: 0.3, corrWeight: true, separateRates: false, ...(input.params ?? {}) };
  const { symbol, price, h1, h4, d1, m15, macro } = input;
  const now = input.now ?? Date.now();
  const gaps: string[] = [];
  const isGold = symbol.toUpperCase().startsWith('XAU');
  if (!isGold) gaps.push('Phần vĩ mô của giáo trình viết cho XAUUSD — với mã khác chỉ chấm phần cấu trúc.');
  if (!macro?.fredConfigured) gaps.push('Chưa có FRED_API_KEY → thiếu lợi suất / số liệu thực tế (các yếu tố đó tính 0).');

  // ---- Tầng 1–2: vĩ mô (dấu theo luận điểm "vàng GIẢM": hawkish = +) ----
  // weight: hệ số tin cậy của mắt xích (1 = đủ điểm, 0.5 = mắt xích đang yếu)
  type Raw = { key: string; name: string; state: string; bear: number; detail: string; weight: number; editable?: boolean };
  const raw: Raw[] = [];
  const ry = macro?.rates.real10, y2 = macro?.rates.y2, dx = macro?.dxy;
  const dr = ry?.change5dBp ?? null, d2 = y2?.change5dBp ?? null, dd = dx?.change5dPct ?? null;

  // Tương quan 60 phiên — chỉ tin đủ 1 điểm khi quan hệ còn ĐÚNG CHIỀU và đủ mạnh (r ≤ −0.2):
  // giáo trình: tương quan vàng–lợi suất thực từ ~84% (2005–2021) rơi còn ~3–7% (2022–2024).
  const cRy = ry && isGold ? dailyCorr(d1, ry.history, 60) : null;
  const cDx = dx && isGold ? dailyCorr(d1, dx.history, 60, true) : null;
  const wOf = (r: number | null) => (!P.corrWeight || r == null ? 1 : r <= -0.2 ? 1 : 0.5);
  const rateW = wOf(cRy), dxyW = wOf(cDx);
  const corrTxt = (r: number | null) => (r == null ? 'chưa đủ dữ liệu' : `r = ${r}`);

  // 1. Surprise dữ liệu (7 ngày gần nhất)
  const recentS = (macro?.surprises ?? []).filter((s) => now - Date.parse(s.time) < 7 * 86400_000);
  const hawk = recentS.filter((s) => s.tilt === 'HAWKISH').length, dove = recentS.filter((s) => s.tilt === 'DOVISH').length;
  raw.push({
    key: 'surprise', name: 'Surprise dữ liệu gần nhất', weight: 1,
    state: !recentS.length ? 'Chưa có' : hawk > dove ? 'Nóng hơn dự báo (hawkish)' : dove > hawk ? 'Yếu hơn dự báo (dovish)' : 'Trung tính',
    bear: !isGold || !recentS.length ? 0 : Math.sign(hawk - dove),
    detail: recentS.length
      ? recentS.slice(0, 3).map((s) => `${s.title}: thực tế ${s.actual}${s.unit} vs dự báo ${s.forecast}${s.unit} (${s.diff > 0 ? '+' : ''}${s.diff}) → ${s.tilt}`).join('; ')
      : 'Tuần này chưa có tin lớn nào ra kèm số thực tế đối chiếu được.',
  });

  // 2. Kênh lãi suất = kỳ vọng lãi suất (2Y) + lợi suất thực 10Y gộp làm MỘT yếu tố
  //    (hai thước đo này thường cùng chiều — chấm riêng sẽ đếm trùng một nguyên nhân)
  const sg = (x: number | null, th: number) => (x == null ? 0 : x >= th ? 1 : x <= -th ? -1 : 0);
  const s2 = sg(d2, P.bpTh), sr = sg(dr, P.bpTh);
  const rateDir = P.separateRates ? s2 + sr : Math.sign(s2 + sr); // separateRates: cách cũ, đếm trùng 2 điểm // cùng chiều, hoặc một bên đi ngang → theo bên còn lại; ngược chiều → 0
  raw.push({
    key: 'rateChannel', name: 'Kênh lãi suất (2Y + lợi suất thực 10Y)', weight: rateW,
    state: d2 == null && dr == null ? 'Thiếu dữ liệu'
      : s2 !== 0 && sr !== 0 && s2 !== sr ? 'Hai thước đo ngược chiều'
        : rateDir > 0 ? 'Tăng → bất lợi cho vàng' : rateDir < 0 ? 'Giảm → có lợi cho vàng' : 'Đi ngang',
    bear: !isGold ? 0 : rateDir,
    detail: [
      y2?.last ? `2Y ${y2.last.value}% (${d2! >= 0 ? '+' : ''}${d2} bp/5 phiên, ${y2.last.date})` : '2Y: thiếu',
      ry?.last ? `thực 10Y ${ry.last.value}% (${dr! >= 0 ? '+' : ''}${dr} bp, ${ry.last.date})` : 'thực 10Y: thiếu',
      rateW < 1 ? `tương quan vàng–lợi suất thực 60 phiên ${corrTxt(cRy)} (không đúng chiều/đủ mạnh) → chỉ tính ½ điểm` : `tương quan ${corrTxt(cRy)} → tính đủ điểm`,
    ].join(' · '),
  });

  // 3. DXY
  raw.push({
    key: 'dxy', name: 'DXY', weight: dxyW,
    state: dd == null ? 'Thiếu dữ liệu' : dd >= P.dxyTh ? 'Tăng' : dd <= -P.dxyTh ? 'Giảm' : 'Đi ngang',
    bear: !isGold || dd == null ? 0 : dd >= P.dxyTh ? 1 : dd <= -P.dxyTh ? -1 : 0,
    detail: (dx ? `${dx.value} (${dx.source}${dx.fallback ? `, nguồn dự phòng — số liệu tới ${dx.asOf}, có độ trễ` : ''}), ${dd! >= 0 ? '+' : ''}${dd}% sau 5 phiên` : '—') +
      (dx ? (dxyW < 1 ? ` · tương quan vàng–DXY ${corrTxt(cDx)} → chỉ tính ½ điểm` : ` · tương quan ${corrTxt(cDx)}`) : ''),
  });

  // 3b. Quán tính giá (time-series momentum) — động lực lớn nhất của vàng theo WGC (mid-year 2026:
  //     momentum ~24% biến động, lãi suất ~3%); TSMOM có bằng chứng trên hàng hoá suốt hơn 100 năm.
  //     Hai thước đo 20 và 60 phiên cùng chiều → 1 điểm; ngược nhau → 0.
  {
    const cl = d1.map((c) => c.close);
    const r = (n: number) => (cl.length > n ? (cl[cl.length - 1] / cl[cl.length - 1 - n] - 1) * 100 : null);
    const r20 = r(20), r60 = r(60);
    const s20 = r20 == null ? 0 : Math.sign(r20), s60 = r60 == null ? 0 : Math.sign(r60);
    const m = s20 && s20 === s60 ? s20 : 0;
    const f = (x: number | null) => (x == null ? 'thiếu' : `${x >= 0 ? '+' : ''}${x.toFixed(1)}%`);
    raw.push({
      key: 'momentum', name: 'Quán tính giá (20 và 60 phiên)', weight: 1,
      state: r20 == null || r60 == null ? 'Thiếu dữ liệu' : m > 0 ? 'Cùng tăng → có lợi cho vàng' : m < 0 ? 'Cùng giảm → bất lợi cho vàng' : 'Ngược chiều nhau (tính 0)',
      bear: -m,
      detail: `Vàng ${f(r20)} sau 20 phiên, ${f(r60)} sau 60 phiên. Nguồn: World Gold Council (momentum là động lực lớn nhất 2026), Moskowitz–Ooi–Pedersen (2012).`,
    });
  }

  // 4. Lực không nhạy lãi suất (người dùng đánh giá — app không tự đoán được địa chính trị/NHTW)
  const nr = input.nonRate ?? null;
  const nrExpired = !!nr && Date.parse(nr.expiresAt) < now;
  const nrDir = nr && !nrExpired ? nr.dir : 'NONE';
  raw.push({
    key: 'nonRate', name: 'Lực không nhạy lãi suất (địa chính trị, NHTW mua vàng…)', weight: 1, editable: true,
    state: !nr ? 'Bạn chưa đánh giá' : nrExpired ? 'Đánh giá đã hết hạn — cần cập nhật' : nrDir === 'SUPPORT' ? 'Đang hỗ trợ vàng' : nrDir === 'PRESSURE' ? 'Đang gây áp lực lên vàng' : 'Không đáng kể',
    bear: !isGold ? 0 : nrDir === 'SUPPORT' ? -1 : nrDir === 'PRESSURE' ? 1 : 0,
    detail: nr ? `${nr.note || '(không ghi chú)'} — đánh giá lúc ${nr.setAt.slice(0, 10)}, hiệu lực tới ${nr.expiresAt.slice(0, 10)}` : 'Bấm "Đánh giá" để ghi nhận rủi ro địa chính trị, năng lượng, ngân hàng trung ương mua/bán vàng.',
  });

  // ---- Tầng 3: cấu trúc + thanh khoản ----
  const evH4 = h4.length > 30 ? detectStructure(h4, detectSwings(h4, 2)) : [];
  const evD1 = d1.length > 30 ? detectStructure(d1, detectSwings(d1, 2)) : [];
  const tH4 = trendOf(evH4), tD1 = trendOf(evD1);
  raw.push({
    key: 'structure', name: 'Cấu trúc khung lớn (H4 / D1)', weight: 1,
    state: `H4 ${tH4} · D1 ${tD1}`,
    bear: tH4 === 'GIẢM' && tD1 !== 'TĂNG' ? 1 : tH4 === 'TĂNG' && tD1 !== 'GIẢM' ? -1 : 0,
    detail: tH4 === tD1 || tH4 === 'CHƯA RÕ' || tD1 === 'CHƯA RÕ'
      ? `Sự kiện cấu trúc gần nhất H4: ${evH4[evH4.length - 1] ? `${evH4[evH4.length - 1].type} ${evH4[evH4.length - 1].direction === 'bull' ? 'tăng' : 'giảm'} tại ${r2(evH4[evH4.length - 1].price)}` : 'chưa có'}`
      : 'H4 và D1 ngược chiều — khung lớn chưa đồng thuận (tính 0).',
  });

  const sweep = m15.length || h1.length ? findSweep(h1, m15) : null;
  const sweepValid = !!sweep && sweep.closeBack && !!sweep.confirm && now / 1000 - sweep.sweepTime < 48 * 3600;

  // điểm cho từng luận điểm
  const score = (dir: Dir) => {
    const s = dir === 'BEAR' ? 1 : -1;
    const base = raw.reduce((sum, f) => sum + f.bear * f.weight * s, 0);
    // Cú quét KHÔNG còn được cộng vào điểm chọn chiều: trước đây mỗi cú quét tự kéo luận điểm theo chiều
    // của nó (tự xác nhận vòng tròn → app đổi chiều BUY/SELL nhiều lần trong ngày). Nghiên cứu 2026 cũng cho
    // thấy mức bị quét thường dự báo giá đi TIẾP chứ không đảo chiều. Cú quét giờ chỉ là thông tin tham khảo.
    const sw = 0;
    return { base, sw, total: base + sw };
  };
  const bull = score('BULL'), bear = score('BEAR');
  const dir: Dir | null = bull.total > bear.total ? 'BULL' : bear.total > bull.total ? 'BEAR' : null;
  const pick = dir === 'BULL' ? bull : dir === 'BEAR' ? bear : bull;
  const total = Math.round((dir ? pick.total : Math.max(bull.total, bear.total)) * 2) / 2;
  const grade: Thesis['grade'] = !dir || total <= 0 ? 'KHÔNG CÓ LUẬN ĐIỂM' : total >= 4 ? 'MẠNH' : 'TRUNG BÌNH';
  const sgn = dir === 'BULL' ? -1 : 1;

  const factors: Factor[] = raw.map((f) => ({ key: f.key, name: f.name, state: f.state, score: dir ? f.bear * f.weight * sgn : 0, detail: f.detail, weight: f.weight, editable: f.editable, lean: 0 - f.bear * f.weight }));
  factors.push({
    key: 'sweep', name: 'Sweep + CHoCH/BOS (tham khảo — không tính điểm)',
    state: !sweep ? 'Chưa có' : sweepValid ? `Có — quét ${sweep.side} rồi ${sweep.confirm!.type} ${sweep.confirm!.tf}` : !sweep.closeBack ? 'Chưa — chỉ có bóng nến, chưa đóng cửa quay lại' : !sweep.confirm ? 'Chưa — chưa có CHoCH/BOS xác nhận' : 'Quá cũ (>48h)',
    score: 0,
    detail: sweep ? `Quét ${sweep.side} ${sweep.level} (đáy/đỉnh cực trị ${sweep.extreme}) lúc ${new Date(sweep.sweepTime * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC` : 'Không thấy cú quét thanh khoản nào trên H1 trong 48 nến gần nhất.',
  });

  // ---- 3 tình huống bắt buộc đứng ngoài ----
  const contradiction = isGold && !dx?.fallback && dr != null && dd != null && Math.abs(dr) >= 5 && Math.abs(dd) >= 0.3 && Math.sign(dr) !== Math.sign(dd);
  const nearNews = (macro?.upcoming ?? []).concat(macro?.recent ?? []).find((e) => {
    const t = Date.parse(e.time);
    return t - now < 30 * 60_000 && now - t < 15 * 60_000;
  });
  const closed = input.recentTrades.filter((t) => t.result === 'WIN' || t.result === 'LOSS');
  const lossStreak = closed.slice(0, 2).length === 2 && closed.slice(0, 2).every((t) => t.result === 'LOSS') &&
    !!closed[0].closedAt && now - closed[0].closedAt.getTime() < 24 * 3600_000;
  const standAside = [
    { rule: 'Các mắt xích mâu thuẫn rõ rệt', active: contradiction, detail: contradiction ? `Lợi suất thực ${dr! > 0 ? 'tăng' : 'giảm'} ${Math.abs(dr!)} bp nhưng DXY ${dd! > 0 ? 'tăng' : 'giảm'} ${Math.abs(dd!)}% — không giải thích được thì không đặt cược.` : 'Lợi suất thực và DXY không ngược chiều mạnh.' },
    { rule: 'Sát giờ công bố tin lớn', active: !!nearNews, detail: nearNews ? `${nearNews.title} lúc ${new Date(nearNews.time).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })} — spread giãn, giá dễ quét hai chiều.` : 'Không có tin USD quan trọng trong khoảng 30 phút trước → 15 phút sau.' },
    { rule: 'Đang cố gỡ lệnh thua', active: lossStreak, detail: lossStreak ? 'Nhật ký: 2 lệnh gần nhất đều thua, lệnh cuối đóng trong 24h qua. Nghỉ, xem lại quy trình trước khi vào lệnh mới.' : 'Nhật ký không cho thấy chuỗi thua gần đây.' },
  ];
  const mustStandAside = standAside.some((s) => s.active);

  // ---- ghi chú tương quan ----
  const weak = [rateW < 1 && cRy != null ? 'lợi suất thực' : null, dxyW < 1 && cDx != null ? 'DXY' : null].filter(Boolean);
  const corrNote = cRy == null && cDx == null ? 'Chưa đủ dữ liệu để đo tương quan.'
    : weak.length ? `Tương quan 60 phiên giữa vàng và ${weak.join(', ')} đang yếu hoặc sai chiều — mắt xích đó chỉ được tính ½ điểm.`
      : 'Tương quan 60 phiên của vàng với lợi suất thực và DXY còn đúng chiều — các mắt xích vĩ mô tính đủ điểm.';

  // ---- kế hoạch (Phụ lục 4 — Phần C) ----
  const liq = h1.length ? liquidityPools(h4.length > 30 ? h4 : h1, price) : { bsl: [], ssl: [] };
  let plan: Thesis['plan'] = null;
  const a = h1.length > 15 ? atr(h1) : null;
  if (dir && a) {
    const buf = 0.2 * a;
    const swH4 = detectSwings(h4.length > 30 ? h4 : h1, 2);
    const usedSweep = sweepValid && ((dir === 'BULL' && sweep!.side === 'SSL') || (dir === 'BEAR' && sweep!.side === 'BSL'));
    let inval: number | null;
    let why: string;
    if (usedSweep) {
      inval = dir === 'BULL' ? sweep!.extreme - buf : sweep!.extreme + buf;
      why = `giá đóng cửa ${dir === 'BULL' ? 'dưới đáy' : 'trên đỉnh'} của chính cú quét (${sweep!.extreme})`;
    } else {
      const s = [...swH4].reverse().find((x) => (dir === 'BULL' ? x.kind === 'low' && x.price < price : x.kind === 'high' && x.price > price));
      inval = s ? (dir === 'BULL' ? s.price - buf : s.price + buf) : null;
      why = s ? `giá đóng cửa ${dir === 'BULL' ? 'dưới đáy' : 'trên đỉnh'} cấu trúc gần nhất (${r2(s.price)})` : 'chưa xác định được điểm cấu trúc';
    }
    const slUsd = inval != null ? r2(Math.abs(price - inval)) : null;
    const riskPct = grade === 'MẠNH' ? 1 : 0.5;
    let lot: number | null = null, lossUsd: number | null = null, lossPct: number | null = null, overRisk = false;
    if (slUsd && input.balance && isGold) {
      const raw = Math.floor(((input.balance * riskPct) / 100 / (slUsd * 100)) * 100) / 100; // 1 lot vàng = 100 oz
      overRisk = raw < 0.01; // khối lượng nhỏ nhất vẫn vượt mức rủi ro cho phép
      lot = overRisk ? 0.01 : raw;
      lossUsd = r2(lot * slUsd * 100);
      lossPct = Math.round((lossUsd / input.balance) * 1000) / 10;
    }
    const ryv = ry?.last?.value, dxv = dx?.value;
    plan = {
      watchZone: usedSweep
        ? `Đã có quét ${sweep!.side} ${sweep!.level} + ${sweep!.confirm!.type} ${sweep!.confirm!.tf} xác nhận. Vùng tìm điểm vào: nhịp hồi về ${Math.min(sweep!.level, sweep!.confirm!.price)}–${Math.max(sweep!.level, sweep!.confirm!.price)}, không đuổi giá.`
        : dir === 'BULL'
        ? (liq.ssl[0] ? `Chờ giá quét SSL ${liq.ssl[0]} rồi đóng cửa quay lên + CHoCH/BOS tăng trên M15` : 'Chờ một nhịp hồi về vùng hỗ trợ và tín hiệu cấu trúc tăng')
        : (liq.bsl[0] ? `Chờ giá quét BSL ${liq.bsl[0]} rồi đóng cửa quay xuống + CHoCH/BOS giảm trên M15` : 'Chờ một nhịp hồi lên vùng kháng cự và tín hiệu cấu trúc giảm'),
      invalidation: inval != null ? r2(inval) : null,
      invalidationText: `Luận điểm "vàng ${dir === 'BULL' ? 'tăng' : 'giảm'}" SAI nếu ${why}.`,
      macroInvalidation: isGold && ryv != null && dxv != null
        ? dir === 'BULL'
          ? `Hoặc nếu lợi suất thực 10Y quay lên trên ${r2(ryv + 0.1)}% cùng lúc DXY vượt ${r2(dxv * 1.005)}.`
          : `Hoặc nếu lợi suất thực 10Y rơi xuống dưới ${r2(ryv - 0.1)}% cùng lúc DXY thủng ${r2(dxv * 0.995)}.`
        : '',
      slUsd, riskPct, lot, lossUsd, lossPct, overRisk,
      target: dir === 'BULL' ? liq.bsl[0] ?? null : liq.ssl[0] ?? null,
    };
  }

  return {
    symbol: symbol.toUpperCase(), time: new Date(now).toISOString(), price: r2(price),
    dir, dirLabel: dir === 'BULL' ? 'Vàng nghiêng TĂNG' : dir === 'BEAR' ? 'Vàng nghiêng GIẢM' : 'Không nghiêng chiều nào',
    score: total, grade, factors,
    altScore: Math.round((dir === 'BULL' ? bear.total : dir === 'BEAR' ? bull.total : total) * 2) / 2,
    standAside, mustStandAside,
    structure: { h4: tH4, d1: tD1, lastH4: evH4[evH4.length - 1] ?? null, lastD1: evD1[evD1.length - 1] ?? null },
    liquidity: liq, sweep,
    correlations: { realYield: cRy, dxy: cDx, rateWeight: rateW, dxyWeight: dxyW, note: corrNote },
    nonRate: nr ? { ...nr, expired: nrExpired } : null,
    plan, dataGaps: gaps,
  };
}

/** Văn bản FACTS cho AI (bổ sung vào factsToText) */
export function thesisToText(t: Thesis): string {
  const L: string[] = [];
  L.push(`BẢNG CHẤM ĐIỂM LUẬN ĐIỂM (Bài 15 giáo trình, do hệ thống tính): ${t.dirLabel} — tổng ${t.score >= 0 ? '+' : ''}${t.score} → ${t.grade}${t.dir ? ` (luận điểm ngược lại: ${t.altScore >= 0 ? '+' : ''}${t.altScore})` : ''}`);
  for (const f of t.factors) L.push(`- ${f.name}: ${f.state} [${f.score >= 0 ? '+' : ''}${f.score}${f.weight != null && f.weight < 1 ? ', mắt xích yếu nên chỉ tính ½' : ''}] — ${f.detail}`);
  L.push(`Cấu trúc: H4 ${t.structure.h4}, D1 ${t.structure.d1}. BSL gần nhất: ${t.liquidity.bsl.join(', ') || 'không có'}; SSL gần nhất: ${t.liquidity.ssl.join(', ') || 'không có'}.`);
  L.push(`Tương quan: ${t.correlations.note}`);
  const act = t.standAside.filter((s) => s.active);
  L.push(act.length ? `BẮT BUỘC ĐỨNG NGOÀI: ${act.map((s) => `${s.rule} (${s.detail})`).join('; ')}` : 'Không vướng 3 tình huống bắt buộc đứng ngoài.');
  if (t.plan) {
    L.push(`Vùng quan sát: ${t.plan.watchZone}`);
    L.push(`Điều gì chứng minh luận điểm SAI: ${t.plan.invalidationText}${t.plan.invalidation != null ? ` Mức vô hiệu: ${t.plan.invalidation} (cách giá ${t.plan.slUsd}$).` : ''} ${t.plan.macroInvalidation}`);
    if (t.plan.lot != null) L.push(t.plan.overRisk
      ? `Khối lượng: ngay cả 0.01 lot (tối thiểu) cũng mất ${t.plan.lossUsd}$ = ${t.plan.lossPct}% số dư nếu sai — VƯỢT mức risk ${t.plan.riskPct}% → nên bỏ qua lệnh này hoặc chờ điểm vào gần mức vô hiệu hơn.`
      : `Khối lượng theo luận điểm ${t.grade}: risk ${t.plan.riskPct}% → ${t.plan.lot} lot, mất ${t.plan.lossUsd}$ nếu chạm mức vô hiệu.`);
    if (t.plan.target != null) L.push(`Mục tiêu thanh khoản đối diện: ${t.plan.target}`);
  }
  if (t.dataGaps.length) L.push(`Thiếu dữ liệu: ${t.dataGaps.join(' ')}`);
  return L.join('\n');
}
