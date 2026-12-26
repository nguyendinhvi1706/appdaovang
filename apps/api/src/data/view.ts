import type { Candle } from '../market/market.service';
import { dayText, session } from './calendar';
import { Tf } from './frames';
import { atr, atrLast, bollinger, ema, macd, rsi, Series } from './indicators';
import type { Flaw } from './quality';

/** Số nến tính thêm phía trước để chỉ báo đã ổn định khi vào tới đoạn cần hiện (EMA 200 cần nhiều nhất) */
export const WARM = 800;
const r2 = (x: number | null) => (x == null ? null : Math.round(x * 100) / 100);
const r3 = (x: number | null) => (x == null ? null : Math.round(x * 1000) / 1000);

/** Nến và chỉ báo cho biểu đồ: tính trên cả dãy rồi chỉ trả `limit` nến cuối */
export function chartOf(c: Candle[], limit: number) {
  const v = c.map((x) => x.close), b = bollinger(v), m = macd(v), cut = (s: Series, f = r2) => s.slice(-limit).map(f);
  return {
    bars: c.slice(-limit).map((x) => [x.time, r2(x.open), r2(x.high), r2(x.low), r2(x.close)] as number[]),
    ind: {
      ema20: cut(ema(v, 20)), ema50: cut(ema(v, 50)), ema200: cut(ema(v, 200)),
      bbUp: cut(b.up), bbMid: cut(b.mid), bbLow: cut(b.low),
      rsi: cut(rsi(v)), macd: cut(m.macd, r3), signal: cut(m.signal, r3), hist: cut(m.hist, r3), atr: cut(atr(c)),
    },
  };
}

/** Một dòng trong bảng chỉ báo theo khung giờ */
export function rowOf(tf: Tf, c: Candle[]) {
  if (c.length < 60) return null;
  const v = c.map((x) => x.close), at = (s: Series) => s[s.length - 1], close = v[v.length - 1], b = bollinger(v), up = at(b.up)!, low = at(b.low)!;
  return {
    tf, close: r2(close)!, rsi: Math.round(at(rsi(v))! * 10) / 10, hist: r2(at(macd(v).hist)), atr: r2(atrLast(c)), ema50: r2(at(ema(v, 50))),
    /** 0 là chạm dải dưới, 100 là chạm dải trên */
    boll: up > low ? Math.round(((close - low) / (up - low)) * 100) : 50,
  };
}
export type Row = NonNullable<ReturnType<typeof rowOf>>;

// ---------- Câu chữ ----------
const hm = (t: number) => new Date(t * 1000).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hour12: false });
const dm = (day: number) => dayText(day).slice(5).split('-').reverse().map(Number).join('/');

/** Mô tả những chỗ hỏng của một ngày giao dịch. null khi không có gì đáng nói. */
export function dayProblem(day: number, flaws: Flaw[], step = 300): { level: 'INFO' | 'CANH_BAO'; text: string } | null {
  const s = session(day);
  if (!s) return null;
  const own = flaws.filter((f) => f.t >= s.open && f.t < s.close), of = (...codes: Flaw['code'][]) => own.filter((f) => codes.includes(f.code)), n = (l: Flaw[]) => l.reduce((a, f) => a + f.n, 0);
  const gaps = of('THIEU'), missing = n(gaps), broken = n(of('HONG', 'LECH_GIO')), stuck = n(of('DUNG_GIA')), odd = of('DANG_NGO'), twice = n(of('TRUNG', 'SAI_THU_TU')), L: string[] = [];
  if (missing >= 3) { const g = gaps.reduce((a, f) => (f.n > a.n ? f : a)); L.push(`thiếu ${missing} nến 5 phút${g.n > 1 ? `, dài nhất từ ${hm(g.t)} đến ${hm(g.t + g.n * step)}` : ''}`); }
  if (stuck) L.push(`nguồn treo ${stuck * step / 60} phút, gửi mãi một giá`);
  if (broken) L.push(`${broken} nến sai số liệu, đã bỏ`);
  if (twice) L.push(`${twice} nến gửi trùng hoặc sai thứ tự`);
  if (odd.length) L.push(`${n(odd)} nến có giá đáng ngờ lúc ${[...new Set(odd.slice(0, 3).map((f) => hm(f.t)))].join(', ')}, vẫn giữ lại`);
  if (!L.length) return null;
  return { level: missing * step > 3600 || stuck || broken > 2 ? 'CANH_BAO' : 'INFO', text: `Ngày ${dm(day)}: ${L.join('; ')}.` };
}
