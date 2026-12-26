/** Nến giả theo bước ngẫu nhiên có hạt giống: chạy lại luôn ra cùng một chuỗi, không cần dữ liệu thật trong repo */
export type Candle = { time: number; open: number; high: number; low: number; close: number };
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const weekOpen = (t: number) => { const d = new Date(t * 1000), wd = d.getUTCDay(), h = d.getUTCHours(); return !(wd === 6 || (wd === 5 && h >= 21) || (wd === 0 && h < 22)); };
/** Bỏ cuối tuần như thị trường thật, hoặc theo lịch `open` truyền vào. Dừng khi đủ n nến hoặc quá giờ end. vol: biên độ mỗi bước theo phần vạn của giá, trend: đoạn đi một chiều mạnh tới đâu. */
export function walk(n: number, step: number, seed: number, { start = Date.UTC(2026, 0, 5) / 1000, end = Infinity, price = 3600, vol = 6, trend = 0.25, open = weekOpen } = {}): Candle[] {
  const r = rng(seed), gauss = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()), out: Candle[] = [], c2 = (x: number) => Math.round(x * 100) / 100;
  let p = price, drift = 0;
  for (let t = start; out.length < n && t <= end; t += step) {
    if (!open(t)) continue;
    if (r() < 0.01) drift = gauss() * trend; // đổi xu hướng thỉnh thoảng, để có đoạn đi một chiều
    const u = (p * vol) / 1e4, from = p, mids = [0, 0, 0, 0].map(() => (p += (gauss() * 0.5 + drift) * u));
    out.push({ time: t, open: c2(from), high: c2(Math.max(from, ...mids)), low: c2(Math.min(from, ...mids)), close: c2(p) });
  }
  return out;
}
