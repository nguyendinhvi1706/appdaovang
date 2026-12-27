import { CLOSE_AT, replayDay, Side, SLIP_BP, SPREAD_BP, TREND_SESSIONS, trendOf, utcOf } from '../daily/us-open';
import { DAY } from '../data/calendar';
import type { Play, Rule } from './model';
import { dateOf, World } from './world';

/** Lúc mọi chuyện của phiên đã xong, để lấy kết quả cuối cùng */
export const overAt = (w: World, i: number) => utcOf(dateOf(w[i].day), CLOSE_AT) + 3600;
/** Giờ đầu phiên có 12 nến 5 phút hoặc 4 nến 15 phút, thiếu quá một phần tư thì bỏ ngày */
const NEED: Record<number, number> = { 300: 9, 900: 3 };
const replay = (w: World, i: number, side: Side | 0, now: number): Play => { const { entry, sl, fill, exit, r } = replayDay(w[i].us, dateOf(w[i].day), side, now, NEED[w[i].step] ?? 9); return { side, entry, sl, fill, exit, r }; };

/** Đúng luật app đang chạy mỗi ngày: gọi lại chính các hàm trong us-open.ts, không viết bản thứ hai */
export const usOpen: Rule = {
  kind: 'LUAT', id: 'phien-my', version: '1', name: 'Phá vùng phiên Mỹ', how: 'Chờ giá ra khỏi vùng của giờ đầu phiên Mỹ, chỉ đi cùng xu hướng 100 phiên. Cắt lỗ ở cạnh đối diện, đóng cuối phiên.', tried: 1100, born: '2026-12-28',
  play: (w, i, now) => {
    const d1 = w.slice(Math.max(0, i - TREND_SESSIONS - 1), i).map((s) => ({ time: s.day * DAY, ...s.bar! }));
    return replay(w, i, trendOf(d1, dateOf(w[i].day))?.side ?? 0, now);
  },
};
/** Cách đơn giản để so: giá phá cạnh nào trước thì theo cạnh đó, không xét xu hướng */
export function anyBreak(w: World, i: number, now: number): Play {
  const up = replay(w, i, 1, now);
  return up.fill ? up : replay(w, i, -1, now);
}
/** Phí của một lệnh, tính theo R */
export const costOf = (p: Play) => ((SPREAD_BP + SLIP_BP * (p.exit?.why === 'SL' ? 2 : 1)) * 1e-4 * p.fill!.price) / Math.abs(p.entry! - p.sl!);
