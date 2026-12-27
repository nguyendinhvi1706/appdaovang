import type { World } from './world';

/** Khuôn chung của mọi mô hình. Thêm một mô hình là thêm một chỗ trong registry.ts, phần chấm không phải sửa. */
type Named = {
  id: string;
  /** Tăng khi công thức đổi. Cùng số bản thì phải cùng công thức, bài kiểm tra ghim điều này. */
  version: string;
  name: string;
  /** Một câu nói mô hình làm gì, cho người dùng đọc */
  how: string;
  /** Đã thử bao nhiêu cách mới chọn ra bản này. Thử càng nhiều thì điểm đẹp càng dễ là nhờ may. */
  tried: number;
  /** Phiên đầu tiên mô hình chạy thật */
  born: string;
};
export type Params = number[];

/**
 * Mô hình dự báo. Được đưa cả thị trường và chỉ số phiên cần đoán, và phải tự giữ mình: chỉ đọc các phiên trước i, cộng ngày tháng của phiên i.
 * Đưa cả thị trường như vậy thì mới dò được mô hình nào lỡ nhìn trước tương lai.
 */
export interface Forecaster extends Named {
  kind: 'DU_BAO';
  /** Hệ số đã học từ tập học và tập xác thực, ghi cứng để ngày nào dự báo cũng cùng một công thức */
  params: Params;
  fit(w: World, rows: number[]): Params;
  /** Biên độ của phiên thứ i, phần trăm giá đóng phiên trước */
  predict(w: World, i: number, p: Params): number;
}

export type Fill = { t: number; price: number };
/** Lệnh của một phiên, nhìn tại một thời điểm */
export type Play = { side: 1 | -1 | 0; entry: number | null; sl: number | null; fill: Fill | null; exit: (Fill & { why: string }) | null; r: number | null };
/** Luật giao dịch, mỗi phiên nhiều nhất một lệnh. now: đang đứng ở lúc nào trong phiên (giây UTC). */
export interface Rule extends Named {
  kind: 'LUAT';
  play(w: World, i: number, now: number): Play;
}
export type Model = Forecaster | Rule;
export const keyOf = (m: Pick<Model, 'id' | 'version'>) => `${m.id}@${m.version}`;
