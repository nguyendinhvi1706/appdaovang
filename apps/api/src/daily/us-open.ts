import type { Candle } from '../market/market.service';

/**
 * Luật "Phá vùng phiên Mỹ theo xu hướng" — tối đa 1 lệnh/ngày.
 *
 *  1. Chiều: giá đóng phiên trước so với 100 phiên trước đó. Cao hơn → chỉ MUA, thấp hơn → chỉ BÁN.
 *  2. Vùng: cao nhất / thấp nhất từ 09:30 đến 10:30 giờ New York (giờ đầu phiên Mỹ).
 *  3. Vào: giá phá cạnh vùng CÙNG chiều. Nếu cạnh ngược bị phá trước thì bỏ cả ngày.
 *  4. Cắt lỗ: cạnh đối diện của vùng. Đóng lệnh lúc 16:00 New York, không có chốt lời.
 *
 * Kiểm định 05/2012 → 12/2026 (nến 5–15 phút, trừ spread 0,30$ và trượt giá 0,20$ ở mức giá 3.650):
 * 1.741 lệnh, +0,054R/lệnh, t = 2,3. Xáo trộn dữ liệu 300 lần không lần nào nhóm luật này đẹp bằng thật.
 * Lợi thế mỏng: tổng spread + trượt giá vượt khoảng 1$ mỗi lệnh thì hết lãi.
 *
 * File này chỉ có hàm thuần: cùng dữ liệu nến thì luôn ra cùng kết quả, nên server ngủ hay khởi động lại
 * cũng không làm sai nhật ký.
 */
export const RANGE_START = 570;  // 09:30
export const RANGE_END = 630;    // 10:30
export const CLOSE_AT = 960;     // 16:00
export const TREND_SESSIONS = 100;

/** Chi phí chuẩn khi chấm: spread 0,82 điểm cơ bản, trượt 0,55 điểm cơ bản cho mỗi lệnh dừng (vào, cắt lỗ) */
export const SPREAD_BP = 0.82, SLIP_BP = 0.55;

export type Side = 1 | -1;
export type Phase = 'NGHI' | 'CHO' | 'VUNG' | 'CHO_PHA' | 'CHAY' | 'XONG' | 'BO';
export type DayState = {
  date: string; side: Side | 0; phase: Phase;
  rangeStart: number; rangeEnd: number; closeAt: number; // giây UTC
  hi: number | null; lo: number | null; entry: number | null; sl: number | null; risk: number | null;
  fill: { t: number; price: number } | null;
  exit: { t: number; price: number; why: 'SL' | 'GIO' } | null;
  r: number | null;      // R đã trừ chi phí chuẩn, chỉ có khi đã đóng
  skip: string | null;
};

const fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});
const memo = new Map<number, { date: string; min: number }>();
/** Ngày và phút trong ngày theo giờ New York */
export function ny(t: number): { date: string; min: number } {
  const hour = Math.floor(t / 3600);
  let h = memo.get(hour);
  if (!h) {
    const p = Object.fromEntries(fmt.formatToParts(new Date(hour * 3600_000)).map((x) => [x.type, x.value]));
    h = { date: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute };
    if (memo.size > 5000) memo.clear();
    memo.set(hour, h);
  }
  return { date: h.date, min: h.min + Math.floor((t % 3600) / 60) };
}
/** Giây UTC của một mốc giờ New York (tự xử lý giờ mùa hè) */
export function utcOf(date: string, min: number): number {
  const base = Date.parse(`${date}T00:00:00Z`) / 1000 + min * 60;
  return ny(base + 4 * 3600).min === min ? base + 4 * 3600 : base + 5 * 3600;
}
export const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
export const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);

export function goodFriday(y: number): string {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return addDays(`${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`, -2);
}
/** Tên ngày nghỉ của thị trường vàng, null nếu là ngày giao dịch */
export function closedDay(date: string): string | null {
  const w = weekday(date), md = date.slice(5);
  if (w === 0 || w === 6) return 'Cuối tuần';
  if (md === '12-25') return 'Giáng Sinh';
  if (md === '01-01') return 'Năm mới';
  if (date === goodFriday(+date.slice(0, 4))) return 'Thứ Sáu Tuần Thánh';
  return null;
}
export function nextSession(date: string): string {
  let d = addDays(date, 1);
  while (closedDay(d)) d = addDays(d, 1);
  return d;
}

/** Chiều xu hướng cho ngày `date`, chỉ dùng nến ngày đã đóng trước đó */
export function trendOf(d1: Candle[], date: string): { side: Side | 0; last: number; ref: number; refDate: string } | null {
  const c = d1.map((x) => ({ d: new Date(x.time * 1000).toISOString().slice(0, 10), c: x.close })).filter((x) => x.d < date && ![0, 6].includes(weekday(x.d)));
  if (c.length < TREND_SESSIONS + 1) return null;
  const last = c[c.length - 1], ref = c[c.length - 1 - TREND_SESSIONS];
  return { side: last.c > ref.c ? 1 : last.c < ref.c ? -1 : 0, last: last.c, ref: ref.c, refDate: ref.d };
}

export function netR(side: Side, entry: number, exit: number, risk: number, stopped: boolean): number {
  return (side * (exit - entry) - (SPREAD_BP + SLIP_BP * (stopped ? 2 : 1)) * 1e-4 * entry) / risk;
}

/** Diễn lại một ngày từ nến 5 phút. `now` để biết phần nào chưa xảy ra. need: giờ đầu phiên phải có ít nhất chừng này nến, nến 15 phút thì cần ít hơn. */
export function replayDay(bars: Candle[], date: string, side: Side | 0, now: number, need = 9): DayState {
  const s: DayState = {
    date, side, phase: 'CHO', rangeStart: utcOf(date, RANGE_START), rangeEnd: utcOf(date, RANGE_END), closeAt: utcOf(date, CLOSE_AT),
    hi: null, lo: null, entry: null, sl: null, risk: null, fill: null, exit: null, r: null, skip: null,
  };
  const off = closedDay(date);
  if (off) return { ...s, phase: 'NGHI', skip: off };
  if (now < s.rangeStart) return s;
  const day = bars.filter((b) => b.time >= s.rangeStart && b.time <= s.closeAt + 3600 && b.time <= now);
  const range = day.filter((b) => b.time < s.rangeEnd);
  if (range.length) { s.hi = Math.max(...range.map((b) => b.high)); s.lo = Math.min(...range.map((b) => b.low)); }
  if (now < s.rangeEnd) return { ...s, phase: 'VUNG' };

  const drop = (skip: string): DayState => ({ ...s, phase: 'BO', skip });
  // Nguồn giá lấp nến phẳng vào ngày nghỉ, hoặc thiếu nến: không đủ căn cứ để vào lệnh
  if (range.length < need) return drop('Thiếu dữ liệu giá trong giờ đầu phiên Mỹ');
  const risk = s.hi! - s.lo!;
  if (risk < s.hi! * 0.0004) return drop('Thị trường gần như đứng yên');
  if (!side) return drop('Chưa xác định được xu hướng');
  s.risk = risk;
  s.entry = side > 0 ? s.hi : s.lo;
  s.sl = side > 0 ? s.lo : s.hi;

  const rest = day.filter((b) => b.time >= s.rangeEnd);
  for (let j = 0; j < rest.length; j++) {
    const b = rest[j];
    if (b.time >= s.closeAt) break;
    const up = b.high > s.hi!, dn = b.low < s.lo!;
    if (!up && !dn) continue;
    const first: Side = up && dn ? (Math.abs(b.open - s.hi!) < Math.abs(b.open - s.lo!) ? 1 : -1) : up ? 1 : -1;
    if (first !== side) return drop(side > 0 ? 'Giá phá đáy vùng trước, ngược xu hướng' : 'Giá phá đỉnh vùng trước, ngược xu hướng');
    const entry = side > 0 ? Math.max(s.hi!, b.open) : Math.min(s.lo!, b.open);
    const sl = entry - side * risk;
    s.entry = entry; s.sl = sl; s.fill = { t: b.time, price: entry }; s.phase = 'CHAY';
    for (let k = j; k < rest.length; k++) {
      const x = rest[k];
      if (k > j && x.time >= s.closeAt) return done(s, x.time, x.open, 'GIO');
      if (side > 0 ? x.low <= sl : x.high >= sl) return done(s, x.time, k > j ? (side > 0 ? Math.min(sl, x.open) : Math.max(sl, x.open)) : sl, 'SL');
    }
    // Hết giờ mà chưa có nến sau 16:00 (thứ Sáu, phiên đóng sớm): dùng giá đóng của nến cuối
    if (now >= s.closeAt + 300) { const z = rest[rest.length - 1]; return done(s, z.time, z.close, 'GIO'); }
    return s;
  }
  if (now >= s.closeAt) return drop('Giá không ra khỏi vùng');
  return { ...s, phase: 'CHO_PHA' };
}
function done(s: DayState, t: number, price: number, why: 'SL' | 'GIO'): DayState {
  return { ...s, phase: 'XONG', exit: { t, price, why }, r: netR(s.side as Side, s.entry!, price, s.risk!, why === 'SL') };
}

/** Lot để thua đúng `riskPct`% vốn khi chạm cắt lỗ (1 lot vàng = 100 oz, tài khoản USD) */
export function lotFor(capital: number, riskPct: number, dist: number): { lot: number; loss: number; minPct: number } {
  if (!(dist > 0) || !(capital > 0)) return { lot: 0, loss: 0, minPct: 0 };
  const raw = (capital * riskPct) / 100 / (dist * 100);
  const lot = Math.floor(raw * 100 + 1e-9) / 100;
  return { lot, loss: Math.round(lot * dist * 100 * 100) / 100, minPct: Math.round((dist / capital) * 10000) / 100 };
}

// ---- Theo dõi kết quả chạy thật so với kỳ vọng ----
/** Kỳ vọng từ kiểm định: trung bình và độ lệch mỗi lệnh (R) */
export const EXPECT = { mean: 0.054, sd: 0.98, trades: 1741, maxDD: 21 };
export const MIN_JUDGE = 20;
export function band(n: number, z = 1.64) { return { mid: n * EXPECT.mean, low: n * EXPECT.mean - z * EXPECT.sd * Math.sqrt(n), high: n * EXPECT.mean + z * EXPECT.sd * Math.sqrt(n) }; }
export function judge(rs: number[]): { sum: number; dd: number; stop: boolean; why: string | null } {
  let sum = 0, peak = 0, dd = 0;
  for (const r of rs) { sum += r; peak = Math.max(peak, sum); dd = Math.max(dd, peak - sum); }
  if (rs.length >= MIN_JUDGE && sum < band(rs.length).low) return { sum, dd, stop: true, why: 'Kết quả thấp hơn 95% kịch bản của kiểm định' };
  if (dd > EXPECT.maxDD * 1.2) return { sum, dd, stop: true, why: 'Sụt sâu hơn mức tệ nhất từng thấy trong 14 năm' };
  return { sum, dd, stop: false, why: null };
}
