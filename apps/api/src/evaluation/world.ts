import { createHash } from 'crypto';
import { Block, decode, encode, Stored } from '../data/block';
import { DAY, dayOf, holiday, nyOffset } from '../data/calendar';
import type { Candle } from '../market/market.service';

/**
 * Thị trường như một mô hình được nhìn: một dãy phiên giao dịch. Ngày tháng và lễ thì lịch cho biết trước.
 * Các ô còn lại chỉ có khi phiên đã đóng, để null thì mô hình nào đòi đọc trước sẽ hỏng ngay.
 */
export type Bar = { open: number; high: number; low: number; close: number };
export type Session = {
  /** Ngày giao dịch, đếm từ 1970 */
  day: number;
  /** Lễ Mỹ, thị trường đóng cửa sớm */
  half: boolean;
  bar: Bar | null;
  /** Biến động đo từ nến 15 phút, phần trăm. Đo bằng cả trăm bước giá nên ít bị một cú giật lẻ làm lệch hơn biên độ cao thấp. */
  rv: number | null;
  /** Nến nhỏ từ 09:30 tới 17:00 New York và độ dài một nến (giây). Chỉ nạp khi chấm luật giao dịch. */
  us: Candle[];
  step: number;
};
export type World = Session[];

/** Kho lịch sử dừng ở đây. Chấm trên đoạn cố định thì lúc nào chấm cũng ra một kết quả, còn mọi phiên sau đó là dữ liệu chưa mô hình nào thấy. */
export const DATA_TO = Date.parse('2026-12-03T22:00:00Z') / 1000;
export const dateOf = (day: number) => new Date(day * DAY * 1000).toISOString().slice(0, 10);
export const dayNo = (date: string) => Date.parse(`${date}T00:00:00Z`) / 1000 / DAY;

/** Biên độ cao trừ thấp của phiên thứ i, tính theo phần trăm giá đóng phiên trước */
export function rangeOf(w: World, i: number): number {
  const b = w[i].bar!;
  return (100 * (b.high - b.low)) / w[i - 1].bar!.close;
}

const inUs = (t: number) => { const min = ((t + nyOffset(t)) % DAY) / 60; return min >= 570 && min <= 1020; };
/** Dựng thị trường từ nến đã đóng. fine: nến 5 phút và lúc bắt đầu có nó, trước lúc đó thì phiên Mỹ được chấm trên nến 15 phút. */
export function worldOf(d1: Candle[], m15: Iterable<Candle>, fine?: { from: number; bars: Iterable<Candle> }): World {
  const w: World = d1.map((c) => { const day = c.time / DAY; return { day, half: !!holiday(day), bar: { open: c.open, high: c.high, low: c.low, close: c.close }, rv: null, us: [], step: 0 }; });
  const at = new Map(w.map((s) => [s.day, s])), put = (s: Session | undefined, c: Candle, step: number) => { if (s) { s.us.push(c); s.step = step; } };
  let day = -1, s: Session | undefined, last = 0;
  for (const c of m15) {
    const d = dayOf(c.time);
    if (d !== day) { if (s) s.rv = 100 * Math.sqrt(s.rv!); day = d; s = at.get(d); last = c.open; if (s) s.rv = 0; }
    if (s) s.rv! += Math.log(c.close / last) ** 2;
    last = c.close;
    if (fine && c.time < fine.from && inUs(c.time)) put(s, c, 900);
  }
  if (s) s.rv = 100 * Math.sqrt(s.rv!);
  if (fine) for (const c of fine.bars) if (inUs(c.time)) put(at.get(dayOf(c.time)), c, 300);
  for (const x of w) if (!x.rv) x.rv = null; // thiếu nến 15 phút
  return w;
}

/** Các khối nến còn nén, lấy thẳng từ kho */
export type Raw = { d1: Block[]; m15: Block[]; m5: Block[] };
/** Mở khối tới đâu dùng tới đó, vì mở hết 14 năm nến nhỏ một lúc thì tốn hơn 100 MB. Trả thêm mã băm của đúng những nến đã dùng. */
export function worldFrom(raw: Raw, to = DATA_TO): { world: World; hash: string } {
  const hash = createHash('sha256');
  function* open(blocks: Block[], tf: Stored) {
    for (let b = blocks.shift(); b; b = blocks.shift()) {
      const all = decode(b, tf), c = all[all.length - 1].time < to ? all : all.filter((x) => x.time < to);
      if (c.length) hash.update(c === all ? b.data : encode(c, b.start));
      yield* c;
    }
  }
  const from = raw.m5.length ? decode(raw.m5[0], '5m')[0].time : Infinity;
  const world = worldOf([...open(raw.d1, '1d')], open(raw.m15, '15m'), { from, bars: open(raw.m5, '5m') });
  return { world, hash: hash.digest('hex').slice(0, 16) };
}

// ---------- Thị trường giả để dò rò rỉ ----------
/** Bộ sinh số có hạt giống, để lần dò nào cũng lặp lại được y hệt */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export type Rand = () => number;

/** Thị trường chỉ tới lúc bắt đầu phiên thứ i. now: nhìn giữa phiên thì thấy thêm các nến nhỏ đã mở tới lúc đó. */
export const cutAt = (w: World, i: number, now = 0): World => [...w.slice(0, i), { ...w[i], bar: null, rv: null, us: w[i].us.filter((c) => c.time <= now) }];

const fake = (r: Rand): Bar => { const p = 100 + r() * 9000, k = 1.001 + r() * 0.3, close = p * (1 + (r() - 0.5) * (k - 1)); return { open: p, high: p * k, low: p / k, close }; };
/** Số bịa cho mọi phiên, dùng chung cho nhiều lần dò */
export const garbage = (w: World, r: Rand): World => w.map((s) => ({ ...s, bar: fake(r), rv: 0.05 + r() * 20, us: [] }));
/** Cũng chỉ tới phiên thứ i, nhưng mọi thứ về sau bị thay bằng số bịa. Mô hình nào dùng tới tương lai thì sẽ trả lời khác đi. */
export const dirtyFrom = (w: World, junk: World, i: number, r: Rand, now = 0): World =>
  [...w.slice(0, i), { ...junk[i], us: w[i].us.map((c) => (c.time <= now ? c : { time: c.time, ...fake(r) })) }, ...junk.slice(i + 1)];

/**
 * Xáo thứ tự các phiên: phiên nào vẫn y nguyên phiên đó nhưng rơi vào một ngày bất kỳ, nên quá khứ không còn nói gì về ngày mai.
 * Ở thị trường này không ai được đoán hay hơn cách luôn nói một mức giữa.
 */
export function shuffled(w: World, r: Rand): World {
  const at = w.slice(1).map((_, k) => k + 1);
  for (let k = at.length - 1; k > 0; k--) { const j = Math.floor(r() * (k + 1)); [at[k], at[j]] = [at[j], at[k]]; }
  let close = w[0].bar!.close;
  return w.map((s, k) => {
    if (!k) return s;
    const j = at[k - 1], b = w[j].bar!, x = close / w[j - 1].bar!.close;
    close = b.close * x;
    return { ...s, bar: { open: b.open * x, high: b.high * x, low: b.low * x, close }, rv: w[j].rv, us: [] };
  });
}

/**
 * Tung đồng xu cho từng nến: lên hay xuống ngang nhau, còn đi xa bao nhiêu thì giữ nguyên. Đi xuôi hay ngược xu hướng cũng như nhau,
 * nên ở thị trường này luật nào cũng phải lỗ, lỗ khoảng bằng phí. Dựng từng phiên một, vì cả 14 năm một lúc thì tốn thêm 30 MB.
 */
export function* flips(w: World, r: Rand): Generator<Session> {
  const coin = () => (r() < 0.5 ? 1 : -1);
  let p = Math.log(w[0].bar!.close);
  yield w[0];
  for (let k = 1; k < w.length; k++) {
    const s = w[k], from = p;
    let real = Math.log(w[k - 1].bar!.close), hi = p, lo = p;
    const step = (to: number) => { p += coin() * (to - real); real = to; }, seen = (h: number, l: number) => { hi = Math.max(hi, h); lo = Math.min(lo, l); };
    const us = s.us.map((c) => {
      step(Math.log(c.open)); // khoảng nhảy từ nến trước
      const o = real, side = coin(), a = side * (Math.log(c.high) - o), b = side * (Math.log(c.low) - o), open = p, high = p + Math.max(a, b), low = p + Math.min(a, b);
      real = Math.log(c.close); p += side * (real - o); seen(high, low);
      return { time: c.time, open: Math.exp(open), high: Math.exp(high), low: Math.exp(low), close: Math.exp(p) };
    });
    step(Math.log(s.bar!.close)); seen(p, p);
    yield { ...s, bar: { open: Math.exp(from), high: Math.exp(hi), low: Math.exp(lo), close: Math.exp(p) }, us };
  }
}
