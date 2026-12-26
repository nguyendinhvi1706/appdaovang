import type { Candle } from '../market/market.service';
import { DAY, dayOf, dayStart } from './calendar';

export const TFS = ['5m', '15m', '30m', '1h', '4h', '1d'] as const;
export type Tf = (typeof TFS)[number];
export const STEP: Record<Tf, number> = { '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '1d': DAY };
export const isTf = (x: unknown): x is Tf => TFS.includes(x as Tf);

/**
 * Giờ mở của nến lớn chứa thời điểm t. Nến 4 giờ và nến ngày cắt theo 17:00 New York, trùng với MT5 và TradingView.
 * Nến ngày mang nhãn 00:00 UTC của ngày giao dịch.
 */
export function bucket(t: number, tf: Tf): number {
  if (tf === '1d') return dayOf(t) * DAY;
  if (tf === '4h') { const s = dayStart(dayOf(t)); return s + Math.floor((t - s) / STEP['4h']) * STEP['4h']; }
  return Math.floor(t / STEP[tf]) * STEP[tf];
}
/** Nến mở lúc t (theo cách ghi của bucket) thì đóng lúc nào */
export function endOf(t: number, tf: Tf): number {
  return tf === '1d' ? dayStart(t / DAY) + DAY : t + STEP[tf];
}

/** Gộp nến nhỏ đã xếp theo giờ thành nến lớn */
export function group(c: Candle[], tf: Tf): Candle[] {
  const out: Candle[] = [];
  let last: Candle | undefined;
  for (const x of c) {
    const time = bucket(x.time, tf);
    if (last?.time === time) {
      if (x.high > last.high) last.high = x.high;
      if (x.low < last.low) last.low = x.low;
      last.close = x.close;
    } else out.push((last = { time, open: x.open, high: x.high, low: x.low, close: x.close }));
  }
  return out;
}

/** Bốn khung mà phần phân tích đọc */
export const READ = ['15m', '1h', '4h', '1d'] as const;
export type Frames = Record<(typeof READ)[number], Candle[]>;
/** Chỉ giữ nến đã đóng hẳn trước hoặc đúng lúc `at`. Phần phân tích và các agent luôn cắt nến qua đây, nên số liệu sau `at` không thể lọt vào. */
export function closedBy(c: Candle[], tf: Tf, at: number): Candle[] {
  let n = c.length;
  while (n > 0 && endOf(c[n - 1].time, tf) > at) n--;
  return n === c.length ? c : c.slice(0, n);
}
