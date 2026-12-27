import type { Rand } from './world';

const sum = (a: number[]) => a.reduce((s, x) => s + x, 0), round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;
export const mean = (a: number[]) => (a.length ? sum(a) / a.length : 0);
export function quantile(a: number[], q: number): number {
  const s = [...a].sort((x, y) => x - y), k = (s.length - 1) * q, i = Math.floor(k);
  return i + 1 < s.length ? s[i] + (k - i) * (s[i + 1] - s[i]) : s[i];
}

// ---------- Chấm dự báo ----------
/** mae: trung bình đoán lệch bao nhiêu. rmse: như vậy nhưng phạt nặng những lần lệch xa. bias: dương là hay đoán cao. */
export type Errors = { n: number; mae: number; rmse: number; bias: number };
export function errors(guess: number[], real: number[]): Errors {
  const e = guess.map((g, i) => g - real[i]);
  return { n: e.length, mae: round(mean(e.map(Math.abs)), 5), rmse: round(Math.sqrt(mean(e.map((x) => x * x))), 5), bias: round(mean(e), 5) };
}

// ---------- Chấm luật giao dịch ----------
/** R: lãi lỗ tính theo số tiền mất khi chạm cắt lỗ. pf: tổng lãi chia tổng lỗ. dd: đoạn sụt sâu nhất. t: trung bình lớn gấp mấy lần sai số của nó. */
export type Trading = { n: number; win: number; sum: number; avg: number; pf: number | null; dd: number; t: number };
export function trading(r: number[]): Trading {
  const n = r.length, m = mean(r), sd = Math.sqrt(sum(r.map((x) => (x - m) ** 2)) / Math.max(1, n - 1)), gain = sum(r.filter((x) => x > 0)), loss = -sum(r.filter((x) => x < 0));
  let s = 0, top = 0, dd = 0;
  for (const x of r) { s += x; top = Math.max(top, s); dd = Math.max(dd, top - s); }
  return { n, win: n ? round(r.filter((x) => x > 0).length / n, 4) : 0, sum: round(s, 2), avg: round(m, 4), pf: loss ? round(gain / loss, 3) : null, dd: round(dd, 2), t: n > 1 && sd ? round((m / sd) * Math.sqrt(n), 2) : 0 };
}

// ---------- May rủi hay thật ----------
/** Hơn được bao nhiêu phần trăm, khoảng tin cậy 95%, và p: khả năng chỉ là may */
export type Edge = { gain: number; low: number; high: number; p: number };
const BLOCK = 10, DRAWS = 2000;
/**
 * Bản b sai ít hơn bản a bao nhiêu phần trăm. Bốc lại từng cụm 10 phiên liền nhau 2.000 lần, vì các phiên gần nhau hay giống nhau
 * nên bốc rời từng phiên thì tự tin quá mức.
 */
export function betterBy(a: number[], b: number[], real: number[], r: Rand): Edge {
  const ea = a.map((x, i) => Math.abs(x - real[i])), d = ea.map((x, i) => x - Math.abs(b[i] - real[i])), n = d.length, gains: number[] = [];
  for (let k = 0; k < DRAWS; k++) {
    let top = 0, base = 0;
    for (let i = 0; i < n; i += BLOCK) { const s = Math.floor(r() * n); for (let j = 0; j < BLOCK && i + j < n; j++) { const x = (s + j) % n; top += d[x]; base += ea[x]; } }
    gains.push((100 * top) / base);
  }
  // Cộng một ở cả trên lẫn dưới: 2.000 lần bốc mà không lần nào kém thì cũng chỉ dám nói dưới một phần 2.000, không được nói bằng 0
  return { gain: round((100 * sum(d)) / sum(ea), 2), low: round(quantile(gains, 0.025), 2), high: round(quantile(gains, 0.975), 2), p: round((gains.filter((x) => x <= 0).length + 1) / (DRAWS + 1), 4) };
}
/** Xác suất để một luật không có lợi thế nào vẫn đẹp như vậy nhờ may, suy từ t */
export function luck(t: number): number {
  const x = Math.abs(t) / Math.SQRT2, k = 1 / (1 + 0.3275911 * x), erfc = k * (0.254829592 + k * (-0.284496736 + k * (1.421413741 + k * (-1.453152027 + k * 1.061405429)))) * Math.exp(-x * x);
  return round(Math.max(t >= 0 ? erfc / 2 : 1 - erfc / 2, 1e-7), 7); // công thức gần đúng này chỉ chính xác tới số lẻ thứ bảy
}
