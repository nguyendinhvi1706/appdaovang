import { createHash } from 'crypto';
import type { Candle } from '../market/market.service';
import { DAY, session } from '../data/calendar';
import type { Forecaster, Model } from './model';
import { rangeV1, rangeV2 } from './range';
import { overAt, usOpen } from './rules';
import { dateOf, rng, World } from './world';
import { RANGE_START, utcOf } from '../daily/us-open';

/** Mọi mô hình đang được chấm. Thêm bản mới thì thêm vào đây, đừng sửa bản cũ: bản cũ là mốc để so. */
export const MODELS: Model[] = [rangeV1, rangeV2, usOpen];
/** Bản đang dùng để dự báo trên app */
export const ACTIVE: Forecaster = rangeV2;
/** Số lần tập kiểm thử đã bị nhìn trước khi có sổ này. Luật phiên Mỹ được chọn sau khi dò 1.100 cách trên cả 14 năm. */
export const PEEKED: Record<string, number> = { 'bien-do': 0, 'phien-my': 1100 };

/**
 * Dấu vân tay của một mô hình: cho nó trả lời trên một thị trường giả cố định rồi băm các câu trả lời. Công thức đổi dù chỉ một chút
 * thì dấu đổi theo, còn viết lại code cho gọn mà kết quả vẫn thế thì dấu giữ nguyên.
 */
const prints = new WeakMap<Model, string>();
export function printOf(m: Model): string {
  const had = prints.get(m);
  if (had) return had;
  const w = toyWorld(), out: unknown[] = [];
  for (let i = 110; i < w.length; i += 7) out.push(m.kind === 'DU_BAO' ? m.predict(w, i, m.params).toFixed(8) : [overAt(w, i), w[i].us[20].time].map((now) => { const { side, entry, sl, exit, r } = m.play(w, i, now); return [side, entry?.toFixed(5), sl?.toFixed(5), exit?.why, r?.toFixed(6)]; }));
  const print = createHash('sha256').update(JSON.stringify(out)).digest('hex').slice(0, 12);
  prints.set(m, print);
  return print;
}

/** 320 phiên giả, giá đi ngẫu nhiên nhưng lần nào cũng y hệt */
export function toyWorld(n = 320, seed = 5): World {
  const r = rng(seed), w: World = [];
  let p = 2000, vol = 0.004;
  for (let day = Date.parse('2024-01-02T00:00:00Z') / 1000 / DAY; w.length < n; day++) {
    if (!session(day)) continue;
    vol = Math.min(0.01, Math.max(0.0015, vol * (0.9 + r() * 0.2)));
    const open = p, us: Candle[] = [], start = utcOf(dateOf(day), RANGE_START);
    for (let k = 0; k < 90; k++) {
      const o = p, c = o * (1 + (r() - 0.497) * vol * 0.4), up = Math.max(o, c) * (1 + r() * vol * 0.1), dn = Math.min(o, c) * (1 - r() * vol * 0.1);
      us.push({ time: start + k * 300, open: o, high: up, low: dn, close: c }); p = c;
    }
    const high = Math.max(...us.map((c) => c.high)) * (1 + r() * vol * 0.5), low = Math.min(...us.map((c) => c.low)) * (1 - r() * vol * 0.5);
    w.push({ day, half: w.length % 41 === 0, bar: { open, high, low, close: p }, rv: 100 * vol * (0.8 + r() * 0.4), us, step: 300 });
  }
  return w;
}
