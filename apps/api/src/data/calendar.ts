import { goodFriday } from '../daily/us-open';

/**
 * Lịch giao dịch của vàng giao ngay: mở 18:00 Chủ nhật, đóng 17:00 thứ Sáu giờ New York, mỗi ngày nghỉ từ 17:00 tới 18:00.
 * Đã đối chiếu với nến thật từ 05/2012 đến 12/2026. Tính bằng số học vì Intl quá chậm khi phải soát hàng trăm nghìn nến.
 */
const H = 3600;
export const DAY = 86400;
const dayNo = (y: number, month: number, d: number) => Date.UTC(y, month - 1, d) / 1000 / DAY;
const weekday = (day: number) => (((day + 4) % 7) + 7) % 7; // 01/01/1970 là thứ Năm
/** Thứ `w` lần thứ n trong tháng, n âm là đếm từ cuối tháng */
function nth(y: number, month: number, w: number, n: number): number {
  if (n < 0) { const last = dayNo(y, month + 1, 0); return last - ((weekday(last) - w + 7) % 7); }
  const first = dayNo(y, month, 1);
  return first + ((w - weekday(first) + 7) % 7) + 7 * (n - 1);
}

function yearly<T>(make: (y: number) => T): (y: number) => T {
  const memo = new Map<number, T>();
  return (y) => { let v = memo.get(y); if (v === undefined) memo.set(y, (v = make(y))); return v; };
}
const yearOf = (t: number) => new Date(t * 1000).getUTCFullYear();

/** Giờ mùa hè của Mỹ: 2 giờ sáng Chủ nhật thứ hai tháng 3 tới 2 giờ sáng Chủ nhật đầu tháng 11 */
const usSummer = yearly((y) => [nth(y, 3, 0, 2) * DAY + 7 * H, nth(y, 11, 0, 1) * DAY + 6 * H]);
export function nyOffset(t: number): number {
  const [a, b] = usSummer(yearOf(t));
  return t >= a && t < b ? -4 * H : -5 * H;
}
/** Giờ mùa hè của châu Âu, dùng để đổi giờ máy chủ của kho nến 2012–2020 */
const euSummer = yearly((y) => [nth(y, 3, 0, -1) * DAY + H, nth(y, 10, 0, -1) * DAY + H]);
export function eetOffset(t: number): number {
  const [a, b] = euSummer(yearOf(t));
  return t >= a && t < b ? 3 * H : 2 * H;
}

/** Ngày giao dịch chứa thời điểm t, tính bằng số ngày từ 1970. Ngày mới bắt đầu lúc 17:00 New York như MT5 và TradingView. */
export const dayOf = (t: number) => Math.floor((t + nyOffset(t) + 7 * H) / DAY);
/** Lúc bắt đầu ngày giao dịch, giây UTC. Mỹ chỉ đổi giờ vào Chủ nhật nên cả ngày giao dịch cùng một độ lệch. */
export const dayStart = (day: number) => day * DAY - 7 * H - nyOffset(day * DAY + 12 * H);
export const dayText = (day: number) => new Date(day * DAY * 1000).toISOString().slice(0, 10);

type Holiday = { name: string; closed: boolean };
const holidays = yearly((y) => {
  const m = new Map<number, Holiday>();
  const observed = (d: number) => (weekday(d) === 6 ? d - 1 : weekday(d) === 0 ? d + 1 : d);
  const early = (d: number, name: string) => m.set(d, { name, closed: false });
  const closed = (d: number, name: string) => m.set(d, { name, closed: true });
  const thanks = nth(y, 11, 4, 4);
  early(nth(y, 1, 1, 3), 'ngày Martin Luther King'); early(nth(y, 2, 1, 3), 'ngày Tổng thống Mỹ'); early(nth(y, 5, 1, -1), 'ngày Chiến sĩ trận vong Mỹ');
  if (y >= 2022) early(observed(dayNo(y, 6, 19)), 'lễ Juneteenth');
  early(observed(dayNo(y, 7, 4)), 'Quốc khánh Mỹ'); early(nth(y, 9, 1, 1), 'lễ Lao động Mỹ'); early(thanks, 'lễ Tạ ơn'); early(thanks + 1, 'lễ Tạ ơn');
  early(dayNo(y, 12, 24), 'Giáng Sinh'); early(dayNo(y, 12, 31), 'Năm mới');
  closed(Date.parse(`${goodFriday(y)}T00:00:00Z`) / 1000 / DAY, 'Thứ Sáu Tuần Thánh');
  closed(observed(dayNo(y, 12, 25)), 'Giáng Sinh');
  // Mùng 1 rơi vào thứ Bảy thì không nghỉ bù
  if (weekday(dayNo(y, 1, 1)) !== 6) closed(observed(dayNo(y, 1, 1)), 'Năm mới');
  return m;
});
export const holiday = (day: number): Holiday | null => holidays(yearOf(day * DAY)).get(day) ?? null;

/** must: tới lúc nào thì chắc chắn phải có nến. Ngày lễ Mỹ đóng cửa sớm mà mỗi nơi một giờ, nên từ 11:00 New York trở đi vắng nến không tính là thiếu. */
export type Session = { day: number; open: number; close: number; must: number };
export function session(day: number): Session | null {
  const w = weekday(day), off = holiday(day);
  if (w === 0 || w === 6 || off?.closed) return null;
  const start = dayStart(day);
  return { day, open: start + H, close: start + DAY, must: off ? start + 18 * H : start + DAY };
}
export function isOpen(t: number): boolean {
  const s = session(dayOf(t));
  return !!s && t >= s.open && t < s.close;
}
/** Phiên gần nhất đã đóng hẳn trước lúc t */
export function lastClosed(t: number): Session {
  for (let d = dayOf(t); ; d--) { const s = session(d); if (s && s.close <= t) return s; }
}
/** Giờ mở của phiên đã đóng thứ n tính lùi từ lúc t */
export function sessionsBack(t: number, n: number): number {
  let s = lastClosed(t);
  for (let d = s.day - 1, k = 1; k < n; d--) { const x = session(d); if (x) { s = x; k++; } }
  return s.open;
}
/** Phiên đang chạy, hoặc phiên sắp mở */
export function currentOrNext(t: number): Session {
  for (let d = dayOf(t); ; d++) { const s = session(d); if (s && s.close > t) return s; }
}
/** Duyệt giờ mở của mọi nến bắt buộc phải có trong [from, to). seen: ngày → nến cuối thật sự có, để ngày lễ còn nến tới đâu thì phải đủ tới đó. */
export function eachExpected(step: number, from: number, to: number, fn: (t: number) => void, seen?: Map<number, number>) {
  for (let d = dayOf(from); d <= dayOf(to); d++) {
    const s = session(d);
    if (!s) continue;
    const end = Math.max(s.must, seen?.get(d) ?? 0);
    for (let t = s.open; t < end; t += step) if (t >= from && t + step <= to) fn(t);
  }
}
