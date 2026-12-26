import type { Candle } from '../market/market.service';
import { STEP, Tf } from './frames';

/**
 * Nến nằm trong database theo khối, mỗi dòng khoảng 2.800 nến liền nhau. Mỗi nến 5 số nguyên 4 byte: số giây tính từ đầu khối,
 * rồi mở, cao, thấp, đóng nhân 1.000. So với mỗi nến một dòng thì nhẹ hơn 6 lần, và đọc 20.000 nến chỉ mất vài mili giây CPU
 * thay vì cả giây, vì máy chủ chỉ có một phần mười CPU.
 */
const BARS = 4032, SCALE = 1000;
/** Khung có lưu trong kho. Khung 30 phút được gộp từ nến 15 phút lúc đọc. */
export const STORED = ['5m', '15m', '1h', '4h', '1d'] as const;
export type Stored = (typeof STORED)[number];
/** Số byte của một nến */
export const ROW = 20;
export const spanOf = (tf: Tf) => STEP[tf] * BARS;
export const blockOf = (t: number, tf: Tf) => Math.floor(t / spanOf(tf)) * spanOf(tf);

/** c đã xếp theo giờ và nằm trọn trong khối bắt đầu từ `start` */
export function encode(c: Candle[], start: number): Buffer {
  const b = Buffer.alloc(c.length * ROW);
  c.forEach((x, i) => {
    [x.time - start, ...[x.open, x.high, x.low, x.close].map((p) => Math.round(p * SCALE))].forEach((v, k) => b.writeInt32LE(v, i * ROW + k * 4));
  });
  return b;
}

/** Một khối còn nguyên dạng nén, để chuyển sang luồng khác rồi mới mở ra */
export type Block = { start: number; data: Uint8Array };
/** Ném lỗi nếu khối không còn nguyên vẹn, để nơi gọi không dùng nhầm số rác */
export function decode({ start, data }: Block, tf: Tf): Candle[] {
  const b = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  if (b.length % ROW) throw new Error('Khối nến bị cụt');
  const n = b.length / ROW, out: Candle[] = new Array(n), at = (i: number, k: number) => b.readInt32LE(i * ROW + k * 4);
  let last = -1;
  for (let i = 0; i < n; i++) {
    const dt = at(i, 0);
    if (dt <= last || dt >= spanOf(tf)) throw new Error('Khối nến sai thứ tự giờ');
    last = dt;
    out[i] = { time: start + dt, open: at(i, 1) / SCALE, high: at(i, 2) / SCALE, low: at(i, 3) / SCALE, close: at(i, 4) / SCALE };
  }
  return out;
}

/** Nhận nến theo giờ tăng dần, đủ một khối thì nén ngay để không giữ hàng trăm nghìn nến rời trong RAM */
export class Packer {
  readonly blocks: Block[] = [];
  private bars: Candle[] = [];
  constructor(readonly tf: Stored) {}
  push(c: Candle[]) {
    for (const x of c) { if (this.bars.length && blockOf(x.time, this.tf) !== blockOf(this.bars[0].time, this.tf)) this.end(); this.bars.push(x); }
    return this;
  }
  end() {
    if (!this.bars.length) return this;
    const start = blockOf(this.bars[0].time, this.tf);
    this.blocks.push({ start, data: encode(this.bars, start) });
    this.bars = [];
    return this;
  }
}
/** Cắt một dãy nến đã xếp theo giờ thành các khối nén */
export const toBlocks = (c: Candle[], tf: Stored): Block[] => new Packer(tf).push(c).end().blocks;
