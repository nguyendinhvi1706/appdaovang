import { createGunzip } from 'zlib';
import type { Candle } from '../market/market.service';
import { Block, Packer, STORED, Stored } from './block';
import { dayOf, dayStart, eetOffset } from './calendar';
import { group, STEP } from './frames';
import { Code, inspect } from './quality';
import type { Part } from './sources';

/** Các khối đã nén, sẵn sàng ghi vào kho */
export type Packs = { tf: Stored; blocks: Block[] }[];
export type PartReport = { from: number; to: number; candles: number; expected: number; missing: number; filler: number; flaws: Partial<Record<Code, number>> };

/**
 * Đọc file số liệu theo từng mảnh byte, không tạo chuỗi nào nên chạy nhanh và không tốn RAM: file lớn nhất bung ra 105 MB.
 * Mỗi dòng là năm, tháng, ngày, giờ, phút, giây, mở, cao, thấp, đóng, khối lượng; dấu ngăn nào cũng coi như nhau. Dòng có chữ thì bỏ.
 */
export class RowReader {
  private f = new Float64Array(12);
  private k = 0;
  private acc = 0;
  private scale = 0;
  private skip = false;
  private day = -1;
  private base = 0;
  constructor(private row: (t: number, o: number, h: number, l: number, c: number) => void) {}

  push(b: Uint8Array) {
    for (let i = 0; i < b.length; i++) {
      const x = b[i];
      if (x >= 48 && x <= 57) { this.acc = this.acc * 10 + x - 48; if (this.scale) this.scale *= 10; }
      else if (x === 46) this.scale = 1;
      else if (x === 10) this.end();
      else if (x === 44 || x === 45 || x === 58 || x === 32) this.next();
      else if (x !== 13) this.skip = true;
    }
  }
  private next() {
    if (this.k < 12) this.f[this.k++] = this.scale ? this.acc / this.scale : this.acc;
    this.acc = this.scale = 0;
  }
  /** Hết dòng. Gọi thêm một lần khi hết file, phòng dòng cuối không có dấu xuống dòng. */
  end() {
    this.next();
    const f = this.f;
    if (!this.skip && this.k >= 10) {
      const day = f[0] * 10000 + f[1] * 100 + f[2];
      if (day !== this.day) { this.day = day; this.base = Date.UTC(f[0], f[1] - 1, f[2]) / 1000; }
      this.row(this.base + f[3] * 3600 + f[4] * 60 + f[5], f[6], f[7], f[8], f[9]);
    }
    this.k = 0;
    this.skip = false;
  }
}

const CHUNK = 30_000, NEAR = 60;

/**
 * Đọc một phần lịch sử, soát, bỏ nến hỏng, gộp thành mọi khung rồi đóng khối. Làm theo từng đợt khoảng nửa năm để file 105 MB chỉ tốn
 * vài chục MB RAM. Mỗi đợt cắt đúng ranh giới ngày giao dịch nên nến ngày không bị vỡ, và giữ thêm 60 nến hai đầu làm hàng xóm khi soát.
 */
export async function readPart(p: Pick<Part, 'kind' | 'from' | 'to' | 'sparse'> & { file: Uint8Array }, tick: (done: number, total: number) => void): Promise<{ packs: Packs; report: PartReport }> {
  const tf = p.kind === 'm15' ? '15m' : '5m', out = STORED.filter((x) => (x === tf || !p.sparse) && STEP[x] >= STEP[tf]).map((x) => new Packer(x));
  const report: PartReport = { from: 0, to: 0, candles: 0, expected: 0, missing: 0, filler: 0, flaws: {} };
  let bars: Candle[] = [], from = 0;
  const flush = (to: number) => {
    const r = inspect(bars, tf, from, to);
    for (const o of out) o.push(o.tf === tf ? r.clean : group(r.clean, o.tf));
    report.candles += r.clean.length; report.expected += r.expected; report.missing += r.missing; report.filler += r.filler;
    for (const x of r.flaws) report.flaws[x.code] = (report.flaws[x.code] ?? 0) + x.n;
    const cut = bars.findIndex((c) => c.time >= to);
    bars = cut < 0 ? [] : bars.slice(Math.max(0, cut - NEAR));
    from = to;
  };
  const add = (c: Candle) => {
    if (!from) report.from = from = c.time;
    if (bars.length >= CHUNK) { const to = dayStart(dayOf(bars[bars.length - NEAR].time)); if (to > from) flush(to); }
    bars.push(c);
  };

  const reader = new RowReader(p.kind === 'm15'
    ? (t, o, h, l, c) => {
      // Giá trong file nhân 100. Lúc châu Âu đổi giờ thì thị trường đang nghỉ nên lùi 3 giờ để tra độ lệch là an toàn.
      const time = t - eetOffset(t - 3 * 3600);
      if (time >= p.from && time < p.to) add({ time, open: o / 100, high: h / 100, low: l / 100, close: c / 100 });
    }
    : (t, o, h, l, c) => {
      if (t < p.from || t >= p.to) return;
      const time = Math.floor(t / 300) * 300, last = bars[bars.length - 1];
      if (last?.time !== time) add({ time, open: o, high: h, low: l, close: c });
      else { if (h > last.high) last.high = h; if (l < last.low) last.low = l; last.close = c; }
    });

  const zipped = p.file[0] === 0x1f && p.file[1] === 0x8b, PIECE = 256 * 1024;
  if (!zipped) for (let i = 0; i < p.file.length; i += PIECE) { reader.push(p.file.subarray(i, i + PIECE)); tick(i, p.file.length); }
  else await new Promise<void>((done, fail) => {
    const gz = createGunzip({ chunkSize: PIECE });
    gz.on('data', (b: Buffer) => { reader.push(b); tick(gz.bytesWritten, p.file.length); }).on('end', done).on('error', fail);
    gz.end(p.file);
  });
  reader.end();
  if (!bars.length) throw new Error('File không có nến nào');
  flush((report.to = bars[bars.length - 1].time + (tf === '5m' ? 300 : 900)));
  return { packs: out.map((o) => ({ tf: o.tf, blocks: o.end().blocks })), report };
}
