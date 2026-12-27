import { dayNo, World } from './world';

/** Ba tập chia theo thời gian: học để tìm hệ số, xác thực để chọn cách làm, kiểm thử để chấm lần cuối. Mốc cố định nên bản nào cũng thi cùng một đề. */
export type SplitId = 'hoc' | 'xac-thuc' | 'kiem-thu';
export type Split = { id: SplitId; name: string; from: string; to: string };
export const SPLITS: Split[] = [
  { id: 'hoc', name: 'Học', from: '2012-05-15', to: '2019-12-31' },
  { id: 'xac-thuc', name: 'Xác thực', from: '2020-01-01', to: '2022-12-31' },
  { id: 'kiem-thu', name: 'Kiểm thử', from: '2023-01-01', to: '2026-12-03' },
];
/**
 * Số phiên bỏ trống ở cuối mỗi tập trước khi sang tập sau. Mô hình nhìn lại 22 phiên, nên không chừa khoảng này thì những phiên đầu
 * của đề thi vẫn dính tới các phiên đã học.
 */
export const GAP = 22;

/** Chỉ số các phiên của từng tập. warm: số phiên đầu bỏ qua vì mô hình chưa đủ quá khứ để nhìn. */
export function split(w: World, warm: number, splits: Split[] = SPLITS): Record<SplitId, number[]> {
  const out = {} as Record<SplitId, number[]>;
  splits.forEach((s, k) => {
    const a = dayNo(s.from), b = dayNo(s.to), rows = w.flatMap((x, i) => (i >= warm && x.day >= a && x.day <= b ? [i] : []));
    out[s.id] = k < splits.length - 1 ? rows.slice(0, Math.max(0, rows.length - GAP)) : rows;
  });
  return out;
}
