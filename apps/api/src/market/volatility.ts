import { atr, Candle } from '../ai/indicators';

/**
 * Bảng biến động: tính hoàn toàn bằng code từ nến H1 + D1 thật.
 * Giờ hiển thị theo giờ Việt Nam (UTC+7). Phiên theo giờ VN:
 *   Á 07:00–14:00 · Âu 14:00–19:00 · Mỹ 19:00–04:00 (sáng hôm sau)
 */

const VN = 7; // UTC+7
export const SESSIONS = [
  { id: 'asia', name: 'Phiên Á', fromVn: 7, toVn: 14 },
  { id: 'europe', name: 'Phiên Âu', fromVn: 14, toVn: 19 },
  { id: 'us', name: 'Phiên Mỹ', fromVn: 19, toVn: 28 }, // 28 = 04:00 hôm sau
] as const;

const vnHour = (t: number) => (Math.floor(t / 3600) + VN) % 24;
/** "Ngày giao dịch" tính theo giờ VN, bắt đầu 07:00 VN (=00:00 UTC) để phiên Mỹ không bị cắt đôi */
const tradeDay = (t: number) => Math.floor(t / 86400);
const inSession = (h: number, s: (typeof SESSIONS)[number]) => {
  const hh = h < 7 ? h + 24 : h;
  return hh >= s.fromVn && hh < s.toVn;
};
const r2 = (x: number) => Math.round(x * 100) / 100;
const avg = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);

export type Volatility = {
  symbol: string;
  time: string;
  price: number;
  pipSize: number;
  regime: { label: 'CAO' | 'BÌNH THƯỜNG' | 'THẤP'; ratio: number | null; note: string };
  atrH1: number | null;
  atrH1Avg: number | null;
  atrD1: number | null;
  adr14: number | null;
  today: { high: number | null; low: number | null; range: number | null; pctOfAdr: number | null; projUp: number | null; projDown: number | null };
  sessions: { id: string; name: string; hours: string; avgRange: number | null; todayRange: number | null; status: 'chưa mở' | 'đang chạy' | 'đã xong' | 'đang nghỉ'; pctOfAvg: number | null }[];
  hourly: { vnHour: number; avgRange: number; samples: number }[];
  daily: { date: string; range: number; up: boolean }[];
};

export function computeVolatility(symbol: string, h1: Candle[], d1: Candle[], price: number, pipSize: number, now = Date.now()): Volatility {
  const nowSec = Math.floor(now / 1000);
  const today = tradeDay(nowSec);

  // --- theo giờ: biên độ TB của từng giờ (giờ VN) trong ~15 ngày gần nhất, bỏ hôm nay
  const past = h1.filter((c) => tradeDay(c.time) < today && tradeDay(c.time) >= today - 21);
  const byHour = new Map<number, number[]>();
  for (const c of past) {
    const h = vnHour(c.time);
    if (!byHour.has(h)) byHour.set(h, []);
    byHour.get(h)!.push(c.high - c.low);
  }
  const hourly = [...Array(24).keys()].map((i) => {
    const h = (i + 7) % 24; // bắt đầu từ 07:00 VN
    const arr = byHour.get(h) ?? [];
    return { vnHour: h, avgRange: r2(avg(arr) ?? 0), samples: arr.length };
  });

  // --- theo phiên
  const days = new Map<number, Candle[]>();
  for (const c of h1) {
    const d = tradeDay(c.time);
    if (!days.has(d)) days.set(d, []);
    days.get(d)!.push(c);
  }
  const rangeOf = (cs: Candle[]) => (cs.length ? Math.max(...cs.map((c) => c.high)) - Math.min(...cs.map((c) => c.low)) : null);
  const nowVnH = vnHour(nowSec);
  const sessions = SESSIONS.map((s) => {
    const hist: number[] = [];
    for (const [d, cs] of days) {
      if (d >= today || d < today - 15) continue;
      const sc = cs.filter((c) => inSession(vnHour(c.time), s));
      if (sc.length >= (s.toVn - s.fromVn) * 0.6) { const r = rangeOf(sc); if (r != null) hist.push(r); }
    }
    const todayC = (days.get(today) ?? []).filter((c) => inSession(vnHour(c.time), s));
    const hh = nowVnH < 7 ? nowVnH + 24 : nowVnH;
    const status: 'chưa mở' | 'đang chạy' | 'đã xong' = hh < s.fromVn ? 'chưa mở' : hh >= s.toVn ? 'đã xong' : 'đang chạy';
    const a = avg(hist);
    const t = status === 'chưa mở' ? null : rangeOf(todayC);
    const fmtH = (x: number) => `${String(x % 24).padStart(2, '0')}:00`;
    return {
      id: s.id, name: s.name, hours: `${fmtH(s.fromVn)}–${fmtH(s.toVn)}`,
      avgRange: a != null ? r2(a) : null, todayRange: t != null ? r2(t) : null, status,
      pctOfAvg: a && t != null ? Math.round((t / a) * 100) : null,
    };
  });

  // --- theo ngày (D1)
  const closedD1 = d1.filter((c) => tradeDay(c.time) < today);
  const adrArr = closedD1.slice(-14).map((c) => c.high - c.low);
  const adr14 = adrArr.length >= 10 ? r2(avg(adrArr)!) : null;
  const todayH1 = days.get(today) ?? [];
  const tHigh = todayH1.length ? Math.max(price, ...todayH1.map((c) => c.high)) : null;
  const tLow = todayH1.length ? Math.min(price, ...todayH1.map((c) => c.low)) : null;
  const tRange = tHigh != null && tLow != null ? r2(tHigh - tLow) : null;

  // --- trạng thái biến động: ATR H1 hiện tại so với biên độ giờ TB 15 ngày
  const atrH1 = h1.length > 15 ? r2(atr(h1)!) : null;
  const atrH1Avg = past.length ? r2(avg(past.map((c) => c.high - c.low))!) : null;
  const ratio = atrH1 && atrH1Avg ? Math.round((atrH1 / atrH1Avg) * 100) / 100 : null;
  const label: Volatility['regime']['label'] = ratio == null ? 'BÌNH THƯỜNG' : ratio >= 1.3 ? 'CAO' : ratio <= 0.75 ? 'THẤP' : 'BÌNH THƯỜNG';
  const note =
    label === 'CAO' ? 'Giá đang chạy mạnh hơn bình thường — nới SL, giảm khối lượng, cẩn thận quét 2 đầu.'
      : label === 'THẤP' ? 'Thị trường đang co hẹp — dễ đi ngang, có thể chuẩn bị bứt phá; tránh đặt TP quá xa.'
        : 'Biến động trong vùng quen thuộc của 15 ngày gần nhất.';

  return {
    symbol: symbol.toUpperCase(), time: new Date(now).toISOString(), price: r2(price), pipSize,
    regime: { label, ratio, note },
    atrH1, atrH1Avg, atrD1: d1.length > 15 ? r2(atr(d1)!) : null, adr14,
    today: {
      high: tHigh != null ? r2(tHigh) : null, low: tLow != null ? r2(tLow) : null, range: tRange,
      pctOfAdr: adr14 && tRange != null ? Math.round((tRange / adr14) * 100) : null,
      // Vùng biên độ kỳ vọng hôm nay theo ADR: nếu đáy hôm nay giữ, giá thường không vượt đáy + ADR (và ngược lại)
      projUp: adr14 && tLow != null ? r2(tLow + adr14) : null,
      projDown: adr14 && tHigh != null ? r2(tHigh - adr14) : null,
    },
    sessions,
    hourly,
    daily: closedD1.slice(-20).map((c) => ({ date: new Date(c.time * 1000).toISOString().slice(0, 10), range: r2(c.high - c.low), up: c.close >= c.open })),
  };
}
