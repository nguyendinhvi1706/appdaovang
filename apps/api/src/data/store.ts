import { Injectable, Logger } from '@nestjs/common';
import type { Candle } from '../market/market.service';
import { PrismaService } from '../prisma/prisma.service';
import { Block, decode, encode, ROW, Stored, STORED, toBlocks } from './block';
import { group, Tf } from './frames';

export const SYMBOL = 'XAUUSD';
/** Khoảng đang có: giờ mở của nến đầu, nến cuối và tổng số nến */
export type Extent = { from: number; to: number; n: number };
type Head = { start: number; n: number; first: number; last: number };

/** Đọc nhiều khối thì chia nhóm nhỏ: mỗi lần đọc, thư viện database tốn RAM gấp nhiều lần dung lượng thật */
const CACHE_BYTES = 8 * 1024 * 1024, READ_AT_ONCE = 8;
const isStored = (tf: Tf): tf is Stored => (STORED as readonly string[]).includes(tf);

/**
 * Đọc và ghi kho nến. Mục lục khối và những khối vừa dùng nằm trong RAM, nên xem đi xem lại một đoạn không đánh thức database.
 * Mọi lần ghi đều xếp hàng: gộp vào khối đang có rồi mới ghi đè, ghi hai lần cùng dữ liệu thì không đổi gì.
 */
@Injectable()
export class CandleStore {
  private readonly log = new Logger(CandleStore.name);
  private heads: Promise<Record<Stored, Head[]>> | null = null;
  private cache = new Map<string, Buffer>();
  private bytes = 0;
  private writing: Promise<unknown> = Promise.resolve();
  constructor(private prisma: PrismaService) {}

  private index(): Promise<Record<Stored, Head[]>> {
    return (this.heads ??= (async () => {
      const out = Object.fromEntries(STORED.map((tf) => [tf, [] as Head[]])) as Record<Stored, Head[]>;
      const rows = await this.prisma.candleBlock.findMany({ where: { symbol: SYMBOL }, select: { tf: true, start: true, n: true, first: true, last: true }, orderBy: { start: 'asc' } });
      for (const { tf, ...h } of rows) out[tf as Stored]?.push(h);
      return out;
    })().catch((e) => { this.heads = null; throw e; }));
  }

  async extent(tf: Stored): Promise<Extent | null> {
    const h = (await this.index())[tf];
    return h.length ? { from: h[0].first, to: h[h.length - 1].last, n: h.reduce((s, x) => s + x.n, 0) } : null;
  }

  /** Nến có giờ mở trong [from, to) */
  async range(tf: Tf, from: number, to: number): Promise<Candle[]> {
    if (!isStored(tf)) return group(await this.range('15m', from, to), tf);
    return this.open(tf, await this.raw(tf, from, to)).filter((c) => c.time >= from && c.time < to);
  }
  /** Các khối có nến trong [from, to), để nguyên dạng nén. Dùng khi cần nhiều năm nến: mở khối ở luồng riêng cho máy chủ khỏi khựng. */
  async raw(tf: Stored, from: number, to: number): Promise<Block[]> {
    return this.read(tf, (await this.index())[tf].filter((h) => h.last >= from && h.first < to));
  }

  /** n nến cuối cùng mở trước lúc `before` */
  async tail(tf: Tf, n: number, before = Infinity): Promise<Candle[]> {
    if (!isStored(tf)) return group(await this.tail('15m', n * 2 + 2, before), tf).slice(-n);
    return this.open(tf, await this.rawTail(tf, n, before)).filter((c) => c.time < before).slice(-n);
  }
  /** Những khối cuối đủ chứa n nến mở trước lúc `before`, để nguyên dạng nén */
  async rawTail(tf: Stored, n: number, before = Infinity): Promise<Block[]> {
    const heads = (await this.index())[tf].filter((h) => h.first < before);
    let k = heads.length;
    for (let have = 0; k > 0 && have < n; have += heads[k].last < before ? heads[k].n : 0) k--;
    return this.read(tf, heads.slice(k));
  }

  private async read(tf: Stored, heads: Head[]): Promise<Block[]> {
    const got = new Map<number, Buffer>(), key = (start: number) => `${tf}:${start}`;
    // Cầm sẵn những khối đang có trong RAM, vì đọc thêm khối khác có thể đẩy chính chúng ra ngoài
    for (const { start } of heads) {
      const b = this.cache.get(key(start));
      if (b) { got.set(start, b); this.cache.delete(key(start)); this.cache.set(key(start), b); } // vừa dùng thì xuống cuối hàng chờ bỏ
    }
    const lack = heads.map((h) => h.start).filter((s) => !got.has(s));
    for (let i = 0; i < lack.length; i += READ_AT_ONCE) {
      const rows = await this.prisma.candleBlock.findMany({ where: { symbol: SYMBOL, tf, start: { in: lack.slice(i, i + READ_AT_ONCE) } }, select: { start: true, data: true } });
      for (const r of rows) { const b = Buffer.from(r.data); got.set(r.start, b); this.keep(key(r.start), b); }
    }
    return heads.map(({ start }) => {
      const data = got.get(start);
      if (data) return { start, data };
      this.heads = null; // mục lục không còn khớp với database, lần sau đọc lại
      throw new Error(`Kho nến thiếu khối ${key(start)}`);
    });
  }
  private open(tf: Stored, blocks: Block[]): Candle[] {
    return blocks.flatMap((b) => { try { return decode(b, tf); } catch (e: any) { this.log.error(`Khối ${tf}:${b.start} không đọc được: ${e.message}`); return []; } });
  }
  private keep(key: string, b: Buffer) {
    this.bytes += b.length - (this.cache.get(key)?.length ?? 0);
    this.cache.delete(key);
    this.cache.set(key, b);
    for (const [k, v] of this.cache) {
      if (this.bytes <= CACHE_BYTES || k === key) break;
      this.cache.delete(k);
      this.bytes -= v.length;
    }
  }

  /** Gộp nến vào kho, trùng giờ thì nến mới thắng. Trả về số nến thêm mới và số nến bị sửa. */
  merge(tf: Stored, candles: Candle[]) { return this.put(tf, toBlocks(candles, tf)); }
  put(tf: Stored, blocks: Block[]): Promise<{ added: number; changed: number }> {
    const job = this.writing.then(async () => {
      const sum = { added: 0, changed: 0 };
      for (const b of blocks) { const r = await this.write(tf, b); sum.added += r.added; sum.changed += r.changed; }
      return sum;
    });
    this.writing = job.catch(() => {});
    return job;
  }
  private async write(tf: Stored, b: Block): Promise<{ added: number; changed: number }> {
    const { start } = b, heads = (await this.index())[tf], old = heads.find((h) => h.start === start);
    let data = Buffer.from(b.data.buffer, b.data.byteOffset, b.data.byteLength), added = data.length / ROW, changed = 0;
    const had = old && (await this.read(tf, [old]))[0];
    if (had) {
      // Khối cũ hỏng thì để decode ném lỗi, không được lặng lẽ ghi đè mất nến đang có
      const all = new Map(decode(had, tf).map((c) => [c.time, c])), n = all.size;
      for (const c of decode(b, tf)) all.set(c.time, c);
      data = encode([...all.values()].sort((x, y) => x.time - y.time), start);
      if (data.equals(had.data)) return { added: 0, changed: 0 };
      added = all.size - n;
      changed = newRows(had.data, data) - added;
    }
    const n = data.length / ROW, body = { n, first: start + data.readInt32LE(0), last: start + data.readInt32LE((n - 1) * ROW) };
    await this.prisma.candleBlock.upsert({ where: { symbol_tf_start: { symbol: SYMBOL, tf, start } }, create: { symbol: SYMBOL, tf, start, ...body, data }, update: { ...body, data } });
    this.keep(`${tf}:${start}`, data);
    if (old) Object.assign(old, body); else { heads.push({ start, ...body }); heads.sort((x, y) => x.start - y.start); }
    return { added, changed };
  }
}

/** Số nến trong `b` không có y hệt trong `a` */
function newRows(a: Uint8Array, b: Uint8Array): number {
  const rows = (x: Uint8Array) => { const y = Buffer.from(x.buffer, x.byteOffset, x.byteLength); return Array.from({ length: y.length / ROW }, (_, i) => y.toString('latin1', i * ROW, (i + 1) * ROW)); };
  const old = new Set(rows(a));
  return rows(b).filter((r) => !old.has(r)).length;
}
