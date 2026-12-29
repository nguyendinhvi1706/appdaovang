import { brake, Brake } from '../evaluation/brake';
import { currentOrNext, dayOf, isOpen, lastClosed, session, Session } from '../data/calendar';
import type { Candle } from '../market/market.service';

/**
 * Tự chấm báo cáo: so giá lúc viết với giá đúng giờ đó 1, 3 và 5 phiên sau. Toàn hàm thuần.
 * Báo cáo lúc 13:30 thứ Hai thì mốc 1 phiên là 13:30 thứ Ba. Báo cáo lúc thị trường nghỉ thì tính từ giá đóng cửa, các mốc là giá đóng của những phiên sau.
 */
export const AFTER = [1, 3, 5] as const;
export type After = (typeof AFTER)[number];
export type Outcome = 'DUNG' | 'SAI' | 'KHONG_NGHIENG' | 'THIEU_NEN';
export type Moves = Record<After, number | null>;
const M15 = 900;
/** Mốc cuối qua chừng này phiên mà kho vẫn thiếu nến thì thôi không đợi nữa */
const GIVE_UP = 5;

const next = (day: number): Session => { for (let d = day + 1; ; d++) { const s = session(d); if (s) return s; } };
/** Phiên chứa lúc viết báo cáo */
export const homeOf = (at: number): Session => (isOpen(at) ? currentOrNext(at) : lastClosed(at));
/** Mốc chấm sau n phiên. day: phiên phải đóng xong rồi mới chấm được. */
export function markOf(at: number, n: number): { day: number; at: number; close: number } {
  const home = homeOf(at);
  let s = home;
  for (let k = 0; k < n; k++) s = next(s.day);
  return { day: s.day, close: s.close, at: isOpen(at) ? Math.min(s.open + at - home.open, s.close) : s.close };
}

/** Phần trăm giá đổi tới từng mốc, null khi chưa tới hoặc kho thiếu nến. m15: nến của các phiên đã đóng hẳn. */
export function movesOf(at: number, price: number, m15: Candle[]): Moves {
  const out = {} as Moves;
  for (const n of AFTER) {
    const mark = markOf(at, n);
    let c: Candle | undefined;
    for (const x of m15) { if (x.time + M15 > mark.at) break; c = x; }
    out[n] = c && dayOf(c.time) === mark.day ? Math.round((c.close / price - 1) * 1e6) / 1e4 : null;
  }
  return out;
}
export function outcomeOf(lean: number, moves: Moves, at: number, now: number): Outcome | null {
  if (moves[5] == null) { const last = markOf(at, 5 + GIVE_UP); return now > last.close ? 'THIEU_NEN' : null; }
  return !lean ? 'KHONG_NGHIENG' : lean * moves[5] > 0 ? 'DUNG' : 'SAI';
}

// ---------- Thống kê ----------
export type Scored = { asOf: number; lean: number; by: string; ret1: number | null; ret3: number | null; ret5: number | null };
/** n: số phiên có nghiêng và đã chấm. right: đoán đúng hướng. up: giá tăng, tức số lần đúng nếu lúc nào cũng đoán tăng. err: sai số của tỷ lệ đúng, điểm phần trăm. */
export type Hits = { n: number; right: number; up: number; err: number | null };
export type Tally = { reports: number; ai: number; sessions: number; leaning: number; after: Record<After, Hits> };
const retOf = (r: Scored, n: After) => (n === 1 ? r.ret1 : n === 3 ? r.ret3 : r.ret5);

/** Một phiên có thể có tới năm báo cáo nói gần như cùng một chuyện, nên chỉ bài đầu tiên của mỗi phiên được đem chấm */
export function firstOfEach<T extends Scored>(rows: T[]): T[] {
  const seen = new Set<number>();
  return [...rows].sort((a, b) => a.asOf - b.asOf).filter((r) => { const d = homeOf(r.asOf).day; return seen.has(d) ? false : (seen.add(d), true); });
}
export function tally(rows: Scored[]): Tally {
  const one = firstOfEach(rows), lean = one.filter((r) => r.lean);
  const after = Object.fromEntries(AFTER.map((n) => {
    const done = lean.filter((r) => retOf(r, n) != null), k = done.length, right = done.filter((r) => r.lean * retOf(r, n)! > 0).length;
    // Hai báo cáo liền nhau chấm sau 5 phiên thì trùng nhau bốn phiên, nên chỉ đáng giá một phần năm
    return [n, { n: k, right, up: done.filter((r) => retOf(r, n)! > 0).length, err: k ? Math.min(50, Math.round(98 / Math.sqrt(k / n))) : null }];
  })) as Record<After, Hits>;
  return { reports: rows.length, ai: rows.filter((r) => r.by === 'AI').length, sessions: one.length, leaning: lean.length, after };
}
/** Phanh của phần nhận định: đoán hướng sau một phiên. Mốc một phiên không trùng nhau nên chấm được từng phiên riêng. */
export const reportBrake = (rows: Scored[]): Brake => brake(firstOfEach(rows).filter((r) => r.lean && r.ret1 != null).map((r) => (r.lean * r.ret1! > 0 ? 1 : -1)));
