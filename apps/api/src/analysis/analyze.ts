import { trendOf as emaTrend } from '../ai/analysis';
import { buildThesis, Thesis } from '../ai/thesis';
import { trendOf as ruleTrend } from '../daily/us-open';
import { currentOrNext, dayText, isOpen } from '../data/calendar';
import { closedBy, Frames, READ } from '../data/frames';
import { atr, atrLast, emaLast, macd, rsiLast } from '../data/indicators';
import { eventName } from '../market/event-names';
import type { MacroSnapshot } from '../market/macro.service';
import type { Candle } from '../market/market.service';
import { computeVolatility } from '../market/volatility';
import { detectStructure, detectSwings, StructureEvent } from '../smc/smc.engine';
import { findConflicts } from './conflicts';
import type { Analysis, Conflict, Finding, Lean, Level } from './types';

/**
 * Đọc thị trường vàng từ nến và số liệu vĩ mô: xu hướng, động lượng, cấu trúc, vĩ mô, biến động, rồi tổng hợp.
 *
 * Đây là phần MÔ TẢ giá đã đi thế nào, không phải dự báo: xem measured.ts. Không gọi AI, cùng số liệu thì luôn ra cùng kết quả.
 * Các phép đo lấy lại từ code đang chạy (bảng luận điểm, biến động, cấu trúc SMC, luật phiên Mỹ), không viết bản thứ hai.
 */
/** doubts: những chỗ dữ liệu chưa ổn mà bước lấy dữ liệu phát hiện, mỗi chỗ một câu ngắn */
export type AnalysisInput = { at: number; frames: Frames; macro: MacroSnapshot | null; doubts?: string[] };
/** Ít hơn số nến này thì các phép đo dài chưa có nghĩa. Khung ngày cần 200 vì có EMA 200. */
export const NEED: Record<keyof Frames, number> = { '15m': 60, '1h': 120, '4h': 120, '1d': 200 };
/** Có đủ nến để đọc thị trường ở lúc `at` không */
export const enough = (frames: Frames, at: number) => READ.every((tf) => closedBy(frames[tf], tf, at).length >= NEED[tf]);

/** Bảng luận điểm và phần biến động chạy với 500 nến mỗi khung. Chỉ báo thì cần dãy dài hơn để trùng số với trang Thị trường. */
const RECENT = 500;

const px = (v: number) => v.toFixed(2);
const pct = (v: number, d = 1) => `${v < 0 && Number(v.toFixed(d)) !== 0 ? '−' : '+'}${Math.abs(v).toFixed(d)}%`;
const sign = (v: number, eps = 0): Lean => (v > eps ? 1 : v < -eps ? -1 : 0);
const word = (l: number) => (l > 0 ? 'tăng' : 'giảm');
const dm = (iso: string) => iso.slice(5, 10).split('-').reverse().map(Number).join('/');
const vn = (t: number) => { const d = new Date(t * 1000 + 7 * 3600_000).toISOString(); return `${d.slice(11, 16)} ngày ${dm(d)}`; };
type Keep = (k: string, v: number) => number;

export function analyze(input: AnalysisInput): Analysis {
  const { at, macro, doubts = [] } = input, [m15, h1, h4, d1] = READ.map((tf) => {
    const c = closedBy(input.frames[tf], tf, at);
    if (c.length < NEED[tf]) throw new Error(`Chưa đủ nến ${tf} để phân tích: có ${c.length}, cần ${NEED[tf]}`);
    return c;
  });
  const price = m15[m15.length - 1].close, nums: Record<string, number> = { price }, keep: Keep = (k, v) => (nums[k] = v);
  const t = buildThesis({ symbol: 'XAUUSD', price, h1: h1.slice(-RECENT), h4: h4.slice(-RECENT), d1: d1.slice(-RECENT), m15: m15.slice(-RECENT), macro, recentTrades: [], balance: null, now: at * 1000 });

  const { trend, small, rule } = readTrend(price, h1, h4, d1, at, keep), structure = readStructure(h1, t, keep), { volatility, tight } = readVolatility(price, h1, d1, at, keep);
  const findings = [trend, readMomentum(h4, d1, keep), structure, readMacro(macro, t, keep), volatility], conflicts = findConflicts({ findings, small, four: structure.reasons[1].lean, macro, rsiDay: nums.rsiD1, tight });
  const sum = total(findings, conflicts, doubts);
  return {
    at, price, ...sum, findings, conflicts, rule, doubts, nums,
    flip: flipOf(h4, structure.lean, sum.lean, price, keep),
    levels: { up: t.liquidity.bsl.map((x, i) => keep(`up${i}`, x)), down: t.liquidity.ssl.map((x, i) => keep(`down${i}`, x)) },
    notes: notesOf(macro, at, sum.lean, rule, nums.volRatio),
  };
}

// ---------- Xu hướng: khung ngày quyết định chiều, khung 4 giờ và 1 giờ cho biết nhịp ngắn có thuận không ----------
function readTrend(price: number, h1: Candle[], h4: Candle[], d1: Candle[], at: number, keep: Keep): { trend: Finding; small: Lean; rule: Lean } {
  const r = ruleTrend(d1, dayText(currentOrNext(at).day));
  if (!r) throw new Error('Chưa đủ nến ngày để biết xu hướng');
  const ema = (name: string, c: Candle[], fast: number, slow: number) => {
    const v = c.map((x) => x.close), f = keep(`${name}Ema${fast}`, emaLast(v, fast)!), s = keep(`${name}Ema${slow}`, emaLast(v, slow)!), state = emaTrend(price, f, s);
    const side = price > Math.max(f, s) ? 'trên cả hai' : price < Math.min(f, s) ? 'dưới cả hai' : 'ở giữa';
    return { lean: (state === 'TĂNG' ? 1 : state === 'GIẢM' ? -1 : 0) as Lean, text: `EMA${fast} ${px(f)} nằm ${f > s ? 'trên' : 'dưới'} EMA${slow} ${px(s)}, giá ${side}.` };
  };
  const day = ema('d1', d1, 50, 200), four = ema('h4', h4, 20, 50), hour = ema('h1', h1, 20, 50), rule = r.side;
  const lean = sign(rule + day.lean), small = sign(four.lean + hour.lean), both = rule === day.lean;
  const level: Level = !lean || !both || small === -lean ? 'THAP' : four.lean === lean && hour.lean === lean ? 'CAO' : 'VUA';
  return {
    small, rule,
    trend: {
      id: 'trend', name: 'Xu hướng', lean, level,
      text: !lean ? 'Khung ngày chưa có xu hướng rõ' : small === lean ? `Đang ${word(lean)} ở cả khung lớn lẫn khung nhỏ` : small ? `Khung ngày còn ${word(lean)}, khung nhỏ đang ${word(small)}` : `Khung ngày ${word(lean)}, khung nhỏ chưa rõ chiều`,
      why: level === 'CAO' ? 'Cả bốn số đo cùng chiều' : level === 'VUA' ? 'Khung ngày rõ ràng, khung nhỏ chưa thuận hẳn' : !both ? 'Hai số đo của khung ngày không khớp nhau' : 'Khung nhỏ đang đi ngược khung ngày',
      reasons: [
        { lean: rule, text: `Phiên trước đóng ở ${px(keep('ruleLast', r.last))}, ${rule > 0 ? 'cao hơn' : rule < 0 ? 'thấp hơn' : 'bằng'} giá cách đó 100 phiên (${px(keep('ruleRef', r.ref))}). Luật phiên Mỹ cũng so hai giá này.` },
        { lean: day.lean, text: `Khung ngày: ${day.text}` }, { lean: four.lean, text: `Khung 4 giờ: ${four.text}` }, { lean: hour.lean, text: `Khung 1 giờ: ${hour.text}` },
      ],
    },
  };
}

// ---------- Động lượng: giá đã chạy bao xa và đang nhanh lên hay chậm lại ----------
function readMomentum(h4: Candle[], d1: Candle[], keep: Keep): Finding {
  const v = d1.map((x) => x.close), last = v.length - 1, back = (n: number) => (v[last] / v[last - n] - 1) * 100;
  const r20 = keep('ret20', back(20)), r60 = keep('ret60', back(60)), run: Lean = sign(r20) === sign(r60) ? sign(r20) : 0;
  const rsi = keep('rsiD1', rsiLast(v)!), speed: Lean = rsi >= 55 ? 1 : rsi <= 45 ? -1 : 0;
  const hist = (name: string, c: Candle[]) => {
    const h = macd(c.map((x) => x.close)).hist, now = keep(`${name}Hist`, h[h.length - 1]!), more = Math.abs(now) > Math.abs(h[h.length - 2]!);
    const lean = sign(now, atrLast(c)! * 0.02); // nhỏ hơn 2% biên độ một nến thì coi như bằng không
    return { lean, text: `cột MACD ${now < 0 ? '−' : '+'}${Math.abs(now).toFixed(2)}, ${lean ? `lực ${word(lean)} đang ${more ? 'mạnh lên' : 'yếu dần'}` : 'gần như bằng không'}.` };
  };
  const day = hist('d1', d1), four = hist('h4', h4), sum = run + speed + day.lean + four.lean, lean = sign(sum, 1), level: Level = Math.abs(sum) >= 3 ? 'CAO' : lean ? 'VUA' : 'THAP';
  return {
    id: 'momentum', name: 'Động lượng', lean, level,
    text: !lean ? 'Đà chưa nghiêng hẳn về bên nào' : `Đà ${word(lean)}${level === 'CAO' ? ' rõ' : ''}`,
    why: level === 'CAO' ? 'Ít nhất ba trong bốn số đo cùng chiều, không số nào ngược' : level === 'VUA' ? 'Số đo cùng chiều chỉ nhiều hơn một chút' : 'Các số đo triệt tiêu nhau',
    reasons: [
      { lean: run, text: `Vàng ${pct(r20)} sau 20 phiên và ${pct(r60)} sau 60 phiên.` },
      { lean: speed, text: `RSI ngày ${rsi.toFixed(1)}, ${rsi >= 70 ? 'trong vùng quá mua' : rsi <= 30 ? 'trong vùng quá bán' : speed ? `bên ${speed > 0 ? 'mua' : 'bán'} ${Math.abs(rsi - 50) >= 15 ? 'mạnh hơn' : 'nhỉnh hơn'}` : 'hai bên cân bằng'}.` },
      { lean: day.lean, text: `Khung ngày: ${day.text}` }, { lean: four.lean, text: `Khung 4 giờ: ${four.text}` },
    ],
  };
}

// ---------- Cấu trúc: đỉnh đáy gần nhất bị phá về phía nào ----------
function readStructure(h1: Candle[], t: Thesis, keep: Keep): Finding {
  const c1 = h1.slice(-RECENT), of = (e?: StructureEvent | null): Lean => (!e ? 0 : e.direction === 'bull' ? 1 : -1);
  const list = [['d1', 'Khung ngày', t.structure.lastD1], ['h4', 'Khung 4 giờ', t.structure.lastH4], ['h1', 'Khung 1 giờ', detectStructure(c1, detectSwings(c1, 2)).pop()]] as const;
  const [day, four, hour] = list.map((x) => of(x[2])), lean: Lean = four && day !== -four ? four : 0, level: Level = !lean ? 'THAP' : day === lean && hour === lean ? 'CAO' : 'VUA';
  return {
    id: 'structure', name: 'Cấu trúc', lean, level,
    text: lean ? `Khung 4 giờ đang ${word(lean)}${hour === lean ? ', khung 1 giờ thuận theo' : hour ? `, khung 1 giờ vừa đổi sang ${word(hour)}` : ''}` : day && four ? `Khung ngày ${word(day)}, khung 4 giờ đã đổi sang ${word(four)}` : 'Chưa có đỉnh hay đáy nào bị phá rõ ràng',
    why: level === 'CAO' ? 'Ba khung cùng một chiều' : level === 'VUA' ? 'Khung 4 giờ và khung ngày không ngược nhau, khung còn lại chưa thuận' : day && four ? 'Khung ngày và khung 4 giờ ngược nhau' : 'Chưa đủ đỉnh đáy để kết luận',
    reasons: list.map(([key, name, e]) => {
      if (!e) return { lean: 0 as Lean, text: `${name}: chưa có đỉnh hay đáy nào bị phá.` };
      const up = e.direction === 'bull', when = key === 'd1' ? `phiên ${dm(new Date(e.time * 1000).toISOString())}` : `nến ${vn(e.time)}`;
      return { lean: of(e), text: `${name}: ${when} đóng ${up ? 'trên đỉnh' : 'dưới đáy'} ${px(keep(`${key}Break`, e.price))}, ${e.type === 'CHOCH' ? `đổi từ ${word(up ? -1 : 1)} sang ${word(up ? 1 : -1)} (CHoCH)` : `${word(up ? 1 : -1)} tiếp diễn (BOS)`}.` };
    }),
  };
}

// ---------- Vĩ mô: lợi suất, đồng đô la và số liệu vừa ra ----------
function readMacro(m: MacroSnapshot | null, t: Thesis, keep: Keep): Finding {
  const base = { id: 'macro' as const, name: 'Vĩ mô' }, f = (k: string) => t.factors.find((x) => x.key === k)!, of = (k: string) => f(k).lean ?? 0;
  const real = m?.rates.real10, y2 = m?.rates.y2, dx = m?.dxy;
  if (!real?.last && !y2?.last && !dx) return { ...base, lean: 0, level: 'THAP', text: 'Chưa có số liệu vĩ mô', why: 'Thiếu cả lợi suất lẫn chỉ số đô la', reasons: [{ lean: 0, text: 'Lượt này không có lợi suất và chỉ số đô la.' }] };
  const reasons: Finding['reasons'] = [], effect = (l: number) => (l > 0 ? 'có lợi cho vàng' : l < 0 ? 'bất lợi cho vàng' : 'chưa đủ để tác động tới vàng');
  const move = (key: string, v: number, unit: string, d = 0) => (Number(Math.abs(keep(key, v)).toFixed(d)) === 0 ? 'đứng yên' : `${word(v)} ${Math.abs(v).toFixed(d)}${unit}`);
  // Thước đo mà vàng gần đây ít chạy theo thì bảng luận điểm chỉ tính một nửa
  const half = (k: string, r: number | null, name: string) => ((f(k).weight ?? 1) < 1 && r != null ? ` Gần đây vàng ít chạy theo ${name} (tương quan ${r < 0 ? '−' : ''}${Math.abs(keep(`${k}Corr`, r)).toFixed(2)}) nên chỉ tính một nửa.` : '');
  const rate = (key: string, name: string, s: typeof real) => (s?.last ? `${name} ${keep(key, s.last.value).toFixed(2)}%${s.change5dBp == null ? '' : `, ${move(`${key}Bp`, s.change5dBp, ' điểm cơ bản')} sau 5 phiên`}` : null);
  const rates = [rate('real10', 'Lợi suất thực 10 năm', real), rate('y2', 'lợi suất 2 năm', y2)].filter(Boolean), against = real?.change5dBp != null && y2?.change5dBp != null && Math.abs(real.change5dBp) >= 5 && Math.abs(y2.change5dBp) >= 5 && real.change5dBp * y2.change5dBp < 0;
  if (rates.length) { const s = rates.join('; '); reasons.push({ lean: sign(of('rateChannel')), text: `${s[0].toUpperCase()}${s.slice(1)} (số tới ${dm((real?.last ?? y2!.last!).date)}): ${against ? 'hai thước đo ngược nhau nên không tính' : effect(of('rateChannel'))}.${half('rateChannel', t.correlations.realYield, 'lợi suất')}` }); }
  if (dx) reasons.push({ lean: sign(of('dxy')), text: `Chỉ số đô la ${keep('dxy', dx.value).toFixed(2)}${dx.change5dPct == null ? '' : `, ${move('dxyPct', dx.change5dPct, '%', 1)} sau 5 phiên`}${dx.fallback ? ` (số dự phòng của Fed, tới ${dm(dx.asOf)})` : ''}: ${effect(of('dxy'))}.${half('dxy', t.correlations.dxy, 'đô la')}` });
  if (of('surprise')) reasons.push({ lean: sign(of('surprise')), text: `Số liệu kinh tế Mỹ trong tuần ${of('surprise') < 0 ? 'nóng hơn' : 'yếu hơn'} dự báo: ${effect(of('surprise'))}.` });
  const s = of('rateChannel') + of('dxy') + of('surprise'), lean = sign(s, 0.9), opposed = reasons.some((r) => r.lean > 0) && reasons.some((r) => r.lean < 0);
  const level: Level = !lean || opposed ? 'THAP' : Math.abs(s) >= 1.5 && rates.length && dx && !dx.fallback ? 'CAO' : 'VUA';
  return {
    ...base, lean, level, reasons,
    text: lean ? `Bối cảnh ${lean > 0 ? 'thuận' : 'không thuận'} cho vàng` : opposed ? 'Các yếu tố vĩ mô kéo về hai phía' : 'Vĩ mô chưa đẩy vàng về phía nào rõ ràng',
    why: level === 'CAO' ? 'Lợi suất và đô la cùng chỉ một hướng' : level === 'VUA' ? 'Chỉ một phần số liệu chỉ rõ hướng' : opposed ? 'Các yếu tố ngược nhau' : 'Thay đổi quá nhỏ hoặc thiếu số liệu',
  };
}

// ---------- Biến động: giá đang chạy rộng hay hẹp hơn thường ngày ----------
function readVolatility(price: number, h1: Candle[], d1: Candle[], at: number, keep: Keep): { volatility: Finding; tight: boolean } {
  const v = computeVolatility('XAUUSD', h1.slice(-RECENT), d1.slice(-RECENT), price, 0.1, at * 1000), { ratio, label } = v.regime, { range, pctOfAdr } = v.today;
  const a = atr(d1).slice(-250), rel = a.map((x, i) => x! / d1[d1.length - a.length + i].close), rank = keep('atrRank', Math.round((rel.filter((x) => x < rel[rel.length - 1]).length / rel.length) * 100));
  const hour = label === 'CAO' ? 1 : label === 'THẤP' ? -1 : 0, day = rank >= 80 ? 1 : rank <= 20 ? -1 : 0, level: Level = ratio == null || hour * day < 0 ? 'THAP' : hour === day ? 'CAO' : 'VUA', reasons: Finding['reasons'] = [];
  if (ratio != null) reasons.push({ lean: 0, text: `Mỗi giờ giá đi ${keep('atrH1', v.atrH1!).toFixed(1)}$, bằng ${keep('volRatio', ratio).toFixed(2)} lần mức trung bình ba tuần.` });
  reasons.push({ lean: 0, text: `Mỗi ngày giá đi khoảng ${keep('atrD1', a[a.length - 1]!).toFixed(1)}$ (ATR 14), rộng hơn ${rank}% số phiên trong một năm qua.` });
  if (range != null && pctOfAdr != null) reasons.push({ lean: 0, text: `Từ 07:00 tới giờ giá đã đi ${keep('todayRange', range).toFixed(1)}$, bằng ${keep('todayPct', pctOfAdr)}% biên độ một ngày thường (${keep('adr14', v.adr14!).toFixed(1)}$).` });
  return {
    tight: hour < 0,
    volatility: {
      id: 'volatility', name: 'Biến động', lean: 0, level, reasons,
      text: hour ? `Giá đang ${hour > 0 ? 'chạy mạnh' : 'co hẹp'} hơn thường ngày` : day ? `Mấy tuần nay biên độ ${day > 0 ? 'rộng' : 'hẹp'}, hôm nay ở mức quen` : 'Biên độ ở mức bình thường',
      why: ratio == null ? 'Thiếu nến để so' : level === 'CAO' ? 'Khung giờ và khung ngày cho cùng kết luận' : level === 'VUA' ? 'Khung giờ và khung ngày lệch nhau một bậc' : 'Khung giờ và khung ngày ngược nhau',
    },
  };
}

// ---------- Tổng hợp ----------
const LEVELS: Level[] = ['THAP', 'VUA', 'CAO'];
const PRICE = ['trend', 'momentum', 'structure'];
/**
 * Bốn nhận định có chiều cùng bỏ phiếu, một bên hơn từ hai phiếu mới gọi là nghiêng.
 * Mức chắc chắn tính từ 11 số đo của giá: cùng chiều trừ ngược chiều từ 8 là cao, từ 4 là vừa. Đo trên 14 năm thì càng đồng thuận, nhận định càng lâu đổi (measured.ts).
 * Sau đó hạ một bậc cho mỗi điều đáng ngờ: mâu thuẫn lớn, vĩ mô ngược lại, dữ liệu chưa ổn.
 */
function total(findings: Finding[], conflicts: Conflict[], doubts: string[]): Pick<Analysis, 'lean' | 'text' | 'level' | 'why' | 'tally'> {
  const votes = findings.filter((f) => f.id !== 'volatility'), lean = sign(votes.reduce((a, f) => a + f.lean, 0), 1), marks = findings.filter((f) => PRICE.includes(f.id)).flatMap((f) => f.reasons.map((r) => r.lean));
  const count = (l: Lean) => marks.filter((x) => x === l).length, tally = { up: count(1), down: count(-1), flat: count(0) }, names = (l: Lean) => votes.filter((f) => f.lean === l).map((f) => f.name.toLowerCase()).join(', ');
  if (!lean) {
    const up = names(1), down = names(-1);
    return { lean, tally, level: 'THAP', text: 'Số liệu lẫn lộn, chưa nghiêng về bên nào', why: up && down ? `Nghiêng tăng: ${up}. Nghiêng giảm: ${down}` : up || down ? `Chỉ có ${up || down} nghiêng ${word(up ? 1 : -1)}` : 'Không nhận định nào có chiều rõ' };
  }
  const same = count(lean), against = count(-lean as Lean), base = same - against >= 8 ? 2 : same - against >= 4 ? 1 : 0;
  const cuts = [conflicts.some((c) => c.heavy) && 'có mâu thuẫn lớn', votes.some((f) => f.id === 'macro' && f.lean === -lean) && 'vĩ mô ngược lại', doubts.length > 0 && 'dữ liệu có chỗ chưa ổn'].filter(Boolean);
  const level = LEVELS[Math.max(0, base - cuts.length)];
  return {
    lean, tally, level, text: `Số liệu ${level === 'THAP' ? 'hơi' : 'đang'} nghiêng về phía ${word(lean)}`,
    why: `${same} trên ${marks.length} số đo của giá cùng chiều, ${against ? `${against} số ngược lại` : 'không số nào ngược'}${cuts.length ? `. Hạ mức vì ${cuts.join(', ')}` : ''}`,
  };
}

/** Đỉnh hoặc đáy 4 giờ gần nhất chưa bị phá, ở phía ngược với cấu trúc hiện tại */
function flipOf(h4: Candle[], structure: Lean, lean: Lean, price: number, keep: Keep): Analysis['flip'] {
  if (!structure) return null;
  const c = h4.slice(-RECENT), up = structure > 0, s = detectSwings(c, 2).filter((x) => x.kind === (up ? 'low' : 'high')).pop();
  if (!s || (up ? s.price >= price : s.price <= price) || c.slice(s.index + 1).some((x) => (up ? x.close < s.price : x.close > s.price))) return null;
  return { price: keep('flip', s.price), text: `Nến 4 giờ đóng ${up ? 'dưới' : 'trên'} ${px(s.price)} thì cấu trúc đổi sang ${word(-structure)}${lean === structure ? ', nhận định chung phải xem lại' : ''}.` };
}

function notesOf(macro: MacroSnapshot | null, at: number, lean: Lean, rule: Lean, volRatio?: number): string[] {
  const out: string[] = [], soon = (macro?.upcoming ?? []).map((e) => ({ ...e, t: Date.parse(e.time) / 1000 })).filter((e) => e.t >= at && e.t < at + 86400).map((e) => `${eventName(e.title, false)} lúc ${vn(e.t)}`).filter((x, i, l) => l.indexOf(x) === i).slice(0, 3);
  if (soon.length) out.push(`Trong 24 giờ tới có tin lớn: ${soon.join('; ')}. Tin ra thì nhận định này có thể hết đúng.`);
  if (volRatio != null && volRatio >= 1.8) out.push(`Biên độ mỗi giờ đang gấp ${volRatio.toFixed(1)} lần bình thường, nên khoảng cắt lỗ quen dùng sẽ dễ bị chạm hơn.`);
  if (lean && rule === -lean) out.push(`Luật phiên Mỹ ${isOpen(at) ? 'hôm nay' : 'phiên tới'} chỉ cho ${rule > 0 ? 'mua' : 'bán'}. Nhận định này không làm đổi luật đó.`);
  return out;
}
