/**
 * Phanh chung: kết quả chạy thật kém tới mức khó đổ cho xui thì ngừng tin. values: mỗi phần tử là một lần chạy thật, dương là hơn cách
 * đơn giản nhất, âm là kém hơn.
 *
 * Thử trên 14 năm phiên thật: mô hình biên độ còn tốt thì trong 250 phiên không lần nào bị phanh oan, mô hình đoán lệch 1,5 lần thì bị phanh
 * sau khoảng 21 phiên. Với chuyện đoán đúng hướng, đoán đúng 52% thì 5% số lần bị phanh oan, đoán đúng 35% thì gần như luôn bị phanh.
 */
export const MIN_LIVE = 20;
const SURE = 2.33;
export type Brake = { n: number; min: number; stop: boolean };
export function brake(values: number[]): Brake {
  const n = values.length, m = values.reduce((a, b) => a + b, 0) / Math.max(1, n), sd = Math.sqrt(values.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, n - 1));
  return { n, min: MIN_LIVE, stop: n >= MIN_LIVE && m + (SURE * sd) / Math.sqrt(n) < 0 };
}
