import type { Candle } from '../market/market.service';
import { currentOrNext, dayOf, eachExpected, isOpen, lastClosed, session } from './calendar';
import { STEP, Tf } from './frames';

/**
 * Bộ dò nến lỗi. Chỉ có hàm thuần: cùng dữ liệu vào thì luôn ra cùng kết quả.
 *
 * Ngưỡng được đo trên 755.398 nến thật (05/2012–12/2026), lấy biên độ trung vị của 49 nến xung quanh làm thước:
 *  - Giá nhảy hẳn đi rồi nhảy về, mỗi lần quá 1,5 thước: nến 5 phút chưa từng có, nến 15 phút có một lần.
 *  - Giá mở nến sau lệch giá đóng nến trước quá 4 thước mà không quay lại: 5 lần, đều ở nến 15 phút lúc ra tin.
 *  - Bóng nến nhô khỏi các nến quanh nó quá 3,5 thước: khoảng 20 lần, đều là cú sập hoặc bật giá có thật.
 *    Vì vậy những nến này chỉ bị đánh dấu ĐÁNG NGỜ chứ không bỏ. Quá 25 thước và 2% giá thì chưa từng có, coi là số sai và bỏ.
 *  - Nhiều nến liền nhau cùng giá mở cửa: dài nhất là 4.
 * Giá sai ít hơn các mức này thì nhìn một nguồn không thấy được, phải so với nguồn thứ hai.
 */
const RETURN = 1.5, JUMP = 4, STICK = 3.5, ABSURD = 25, ABSURD_PCT = 0.02, FROZEN = 5, SIDE = 5, AROUND = 24, LONGEST_RUN = 24;

export type Code = 'HONG' | 'TRUNG' | 'SAI_THU_TU' | 'LECH_GIO' | 'DUNG_GIA' | 'DANG_NGO' | 'THIEU';
/** n nến liền nhau bị cùng một lỗi, bắt đầu từ nến t */
export type Flaw = { code: Code; t: number; n: number };
export type Inspection = {
  /** Đã bỏ nến hỏng, trùng và nến lấp trong giờ nghỉ, xếp theo giờ */
  clean: Candle[]; flaws: Flaw[];
  expected: number; missing: number;
  /** Nến nguồn giá tự lấp vào lúc thị trường nghỉ. Chuyện thường, không phải lỗi. */
  filler: number;
  /** Phần trăm nến bắt buộc phải có mà có thật và không bị nghi ngờ. null khi khoảng này thị trường nghỉ. */
  score: number | null;
};

const valid = (c: Candle) => [c.time, c.open, c.high, c.low, c.close].every((x) => Number.isFinite(x) && x > 0)
  && c.high >= Math.max(c.open, c.close) - 1e-6 && c.low <= Math.min(c.open, c.close) + 1e-6;

/** Soát các nến 5 phút tới 1 giờ nằm trong [from, to). raw giữ nguyên thứ tự nguồn gửi về; nến ngoài khoảng này chỉ dùng làm hàng xóm để đối chiếu. */
export function inspect(raw: Candle[], tf: Tf, from: number, to: number): Inspection {
  const step = STEP[tf], flaws: Flaw[] = [], got = new Set<number>(), seen = new Map<number, Candle>(), inside = (t: number) => t >= from && t < to;
  const flaw = (code: Code, t: number, n = 1) => { if (inside(t)) flaws.push({ code, t, n }); };
  let filler = 0, newest = -Infinity;
  for (const c of raw) {
    if (!Number.isFinite(c.time)) { flaws.push({ code: 'HONG', t: 0, n: 1 }); continue; }
    if (c.time % step) { flaw('LECH_GIO', c.time); continue; }
    if (!isOpen(c.time)) { if (inside(c.time)) filler++; continue; }
    if (inside(c.time)) got.add(c.time);
    if (!valid(c)) { flaw('HONG', c.time); continue; }
    if (seen.has(c.time)) flaw('TRUNG', c.time);
    else if (c.time < newest) flaw('SAI_THU_TU', c.time);
    newest = Math.max(newest, c.time);
    seen.set(c.time, c); // trùng giờ thì tin bản gửi sau
  }
  let list = [...seen.values()].sort((a, b) => a.time - b.time);

  // Nguồn treo: gửi mãi một giá. Vào chiều ngày lễ thì đó là nến lấp.
  const frozen = frozenBars(list, (t, n) => { if (t < session(dayOf(t))!.must) flaw('DUNG_GIA', t, n); else if (inside(t)) filler += n; });
  if (frozen.size) list = list.filter((c) => !frozen.has(c.time));

  const wrong = new Set<number>();
  for (const [i, sure] of oddBars(list, step)) { if (sure) wrong.add(i); flaw(sure ? 'HONG' : 'DANG_NGO', list[i].time); }

  const seenTo = new Map<number, number>();
  for (const c of list) seenTo.set(dayOf(c.time), c.time);
  let expected = 0, missing = 0, run: Flaw | null = null;
  eachExpected(step, from, to, (t) => {
    expected++;
    if (got.has(t)) { run = null; return; }
    missing++;
    if (run && run.t + run.n * step === t) run.n++;
    else flaws.push((run = { code: 'THIEU', t, n: 1 }));
  }, seenTo);
  const bad = flaws.reduce((s, f) => s + (['HONG', 'DUNG_GIA', 'DANG_NGO'].includes(f.code) ? f.n : 0), 0);
  return {
    clean: list.filter((c, i) => inside(c.time) && !wrong.has(i)), flaws: flaws.sort((a, b) => a.t - b.t), expected, missing, filler,
    score: expected ? Math.max(0, Math.floor(((expected - missing - bad) / expected) * 1000) / 10) : null,
  };
}

function frozenBars(c: Candle[], found: (t: number, n: number) => void): Set<number> {
  const out = new Set<number>();
  for (let i = 0, j; i < c.length; i = j) {
    for (j = i + 1; j < c.length && c[j].open === c[i].open; j++);
    if (j - i < FROZEN) continue;
    found(c[i].time, j - i);
    for (let k = i; k < j; k++) out.add(c[k].time);
  }
  return out;
}

/** Biên độ trung vị quanh từng nến, tính lại sau mỗi 6 nến là đủ làm thước đo */
function rulers(c: Candle[]): (i: number) => number {
  const memo: number[] = [];
  return (i) => {
    const k = Math.floor(i / 6);
    if (memo[k] === undefined) {
      const mid = k * 6 + 3, w = c.slice(Math.max(0, mid - AROUND), mid + AROUND + 1).map((x) => x.high - x.low).sort((a, b) => a - b);
      memo[k] = w[w.length >> 1];
    }
    return Math.max(memo[k], c[i].close * 5e-5);
  };
}

/** Những nến có giá lạc hẳn khỏi các nến xung quanh: vị trí → có chắc là sai để bỏ đi không */
function oddBars(c: Candle[], step: number): Map<number, boolean> {
  const odd = new Map<number, boolean>(), ruler = rulers(c), range = (i: number) => c[i].high - c[i].low;
  const mark = (i: number, wrong: boolean) => odd.set(i, wrong || !!odd.get(i));
  const absurd = (i: number, dist: number) => dist > ABSURD * ruler(i) && dist > ABSURD_PCT * c[i].close;

  const jumps: { i: number; d: number; size: number }[] = [];
  for (let i = 1; i < c.length; i++) {
    const gap = (c[i].time - c[i - 1].time) / step, d = c[i].open - c[i - 1].close, size = Math.abs(d) / gap / ruler(i);
    if (gap <= 4 && size > RETURN && dayOf(c[i].time) === dayOf(c[i - 1].time)) jumps.push({ i, d, size });
  }
  for (let k = 0; k < jumps.length; k++) {
    const a = jumps[k], b = jumps[k + 1];
    // Nhảy đi rồi nhảy về: cả đoạn ở giữa là sai
    if (b && b.i - a.i <= LONGEST_RUN && a.d * b.d < 0 && Math.abs(c[b.i].open - c[a.i - 1].close) < Math.abs(a.d) / 2) {
      for (let i = a.i; i < b.i; i++) mark(i, Math.min(a.size, b.size) > JUMP);
      k++;
      continue;
    }
    if (a.size <= JUMP) continue;
    // Nhảy một lần: lỗi thuộc nến nằm xa mặt bằng chung hơn
    const near = c.slice(Math.max(0, a.i - 1 - SIDE), a.i + 1 + SIDE).filter((x) => x !== c[a.i] && x !== c[a.i - 1]).map((x) => x.close).sort((x, y) => x - y);
    const level = near[near.length >> 1] ?? c[a.i].open, now = Math.abs(c[a.i].open - level), before = Math.abs(c[a.i - 1].close - level);
    const i = now >= before ? a.i : a.i - 1;
    mark(i, absurd(i, Math.max(now, before)));
  }

  // Bóng nến nhô khỏi các nến quanh nó. Bỏ qua nến xa nhất trong số đó, để hai nến sai nằm gần nhau không che cho nhau.
  for (let i = 0; i < c.length; i++) {
    let h1 = -Infinity, h2 = -Infinity, l1 = Infinity, l2 = Infinity;
    for (let k = Math.max(0, i - SIDE); k <= Math.min(c.length - 1, i + SIDE); k++) {
      if (k === i) continue;
      const { high, low } = c[k];
      if (high > h1) { h2 = h1; h1 = high; } else if (high > h2) h2 = high;
      if (low < l1) { l2 = l1; l1 = low; } else if (low < l2) l2 = low;
    }
    const out = Math.max(c[i].high - h2, l2 - c[i].low);
    if (!Number.isFinite(out) || out <= STICK * ruler(i)) continue;
    // Lúc ra tin các nến kề bên cũng dài ra, nên thước cũng phải dài theo. Nến ở mép chưa có nến sau để đối chiếu, chỉ kết luận khi sai rõ ràng.
    const sides = [i - 2, i - 1, i + 1, i + 2].filter((k) => c[k]), avg = sides.reduce((s, k) => s + range(k), 0) / sides.length;
    if (absurd(i, out) || (sides.length === 4 && out > STICK * avg)) mark(i, absurd(i, out));
  }
  return odd;
}

/** Nến mới nhất đang trễ bao nhiêu giây so với lịch giao dịch. last là giờ mở của nến đó. */
export function lateBy(last: number, step: number, now: number): number {
  const s = currentOrNext(now);
  const due = now >= s.open ? Math.min(now, s.must) : lastClosed(now).must;
  return Math.max(0, due - (last + step));
}

/** So hai nguồn trên những nến cùng giờ: lệch trung vị (% giá) và số nến lệch quá `limit` % */
export function compare(a: Candle[], b: Candle[], limit = 0.15): { n: number; median: number; far: number } {
  const other = new Map(b.map((x) => [x.time, x.close]));
  const d = a.filter((x) => other.has(x.time)).map((x) => (Math.abs(x.close / other.get(x.time)! - 1) * 100)).sort((x, y) => x - y);
  return { n: d.length, median: d.length ? d[d.length >> 1] : 0, far: d.filter((x) => x > limit).length };
}
