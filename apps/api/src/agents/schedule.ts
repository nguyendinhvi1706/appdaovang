import { ny, RANGE_END } from '../daily/us-open';
import { DAY, isOpen } from '../data/calendar';

/** 13:30 và 21:00 giờ Việt Nam của mỗi ngày giao dịch, tính bằng giây UTC trong ngày */
const TIMES = [6.5 * 3600, 14 * 3600];
/** Chờ một phút cho nguồn giá chốt nến. Trễ quá 3 giờ thì bỏ lượt đó. */
const SETTLE = 60, GIVE_UP = 3 * 3600;
/** Trước và sau giờ ra lệnh phiên Mỹ chừng này phút thì agent nghỉ, để không tranh máy chủ với lệnh */
const REST = 15;
const TRIES = 2, PAUSE = 5 * 60;

export type Slot = { key: string; at: number };
/** Các mốc chạy của ngày chứa t (UTC), chỉ tính lúc thị trường mở */
const slotsOn = (t: number): Slot[] => TIMES.map((s) => Math.floor(t / DAY) * DAY + s).filter(isOpen).map((at) => ({ at, key: new Date((at + 7 * 3600) * 1000).toISOString().slice(0, 16).replace('T', ' ') }));

/** Mốc đã tới giờ và còn kịp chạy */
export const currentSlot = (now: number): Slot | null => slotsOn(now).filter((s) => now >= s.at + SETTLE && now < s.at + GIVE_UP).pop() ?? null;
/** Mốc kế tiếp, để hiện trên trang Agent */
export function nextSlot(now: number): number {
  for (let t = now; ; t += DAY) { const s = slotsOn(t).find((x) => x.at > now); if (s) return s.at; }
}
/** Mã cho lần chạy tiếp của mốc này, null nếu không phải chạy nữa. Hỏng một lần thì nghỉ 5 phút rồi chạy lại đúng một lần. */
export function attemptOf(slot: Slot, rows: { slot: string | null; status: string; startedAt: Date }[], now: number): string | null {
  const mine = rows.filter((r) => r.slot?.startsWith(slot.key));
  if (mine.some((r) => r.status !== 'LOI') || mine.length >= TRIES || mine.some((r) => now - +r.startedAt / 1000 < PAUSE)) return null;
  return `${slot.key} #${mine.length + 1}`;
}
/** Đang trong giờ nghỉ thì trả lúc hết nghỉ (giây UTC) */
export function restUntil(now: number): number | null {
  const over = ny(now).min - (RANGE_END - REST);
  return isOpen(now) && over >= 0 && over < 2 * REST ? Math.floor(now / 60) * 60 + (2 * REST - over) * 60 : null;
}
export const vnDay = (t: number) => new Date((t + 7 * 3600) * 1000).toISOString().slice(0, 10);
