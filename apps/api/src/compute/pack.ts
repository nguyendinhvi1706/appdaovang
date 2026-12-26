import type { Candle } from '../market/market.service';

/** Nến xếp liền trong một mảng số (giờ, mở, cao, thấp, đóng) để chuyển sang luồng khác mà không phải chép từng nến */
export type Packed = Float64Array;

export function pack(c: Candle[]): Packed {
  const a = new Float64Array(c.length * 5);
  c.forEach((x, i) => a.set([x.time, x.open, x.high, x.low, x.close], i * 5));
  return a;
}

export function unpack(a: Packed): Candle[] {
  const out: Candle[] = new Array(a.length / 5);
  for (let i = 0, k = 0; k < a.length; i++, k += 5) out[i] = { time: a[k], open: a[k + 1], high: a[k + 2], low: a[k + 3], close: a[k + 4] };
  return out;
}
