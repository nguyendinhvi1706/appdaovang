export type Phase = 'NGHI' | 'CHO' | 'VUNG' | 'CHO_PHA' | 'CHAY' | 'XONG' | 'BO';
export type DayState = {
  date: string; side: 1 | -1 | 0; phase: Phase; rangeStart: number; rangeEnd: number; closeAt: number;
  hi: number | null; lo: number | null; entry: number | null; sl: number | null; risk: number | null;
  fill: { t: number; price: number } | null; exit: { t: number; price: number; why: 'SL' | 'GIO' } | null; r: number | null; skip: string | null;
};
/** [giây UTC, mở, cao, thấp, đóng] */
export type Bar = [number, number, number, number, number];
export type LogTrade = { d: string; side: 1 | -1; en: number; sl: number; ex: number; why: 'SL' | 'GIO'; r: number };
export type Prefs = { capital: number; riskPct: number; lab: boolean };
export type Today = {
  now: number; price: number | null; bid: number | null; ask: number | null; state: DayState; bars: Bar[];
  prev: { state: DayState; bars: Bar[] } | null; next: number | null; feedError: string | null;
  trend: { side: 1 | -1 | 0; last: number; ref: number; refDate: string } | null;
  size: { capital: number; from: 'nhap' | 'mt5' | null; riskPct: number; lot: number; loss: number; minPct: number; ready: boolean };
  prefs: Prefs;
  score: { from: string; trades: LogTrade[]; skips: number; sum: number; dd: number; stop: boolean; why: string | null; minJudge: number; expect: { mean: number; sd: number; trades: number; maxDD: number } };
};

const TZ = 'Asia/Ho_Chi_Minh';
export const px = (v: number) => v.toFixed(2);
export const hm = (t: number) => new Date(t * 1000).toLocaleTimeString('vi-VN', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });
export const dayName = (t: number) => {
  const s = new Date(t * 1000).toLocaleDateString('vi-VN', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
};
export const rText = (r: number, d = 2) => {
  const a = Math.abs(r).toFixed(d);
  return `${Number(a) === 0 ? '' : r > 0 ? '+' : '−'}${a.replace('.', ',')}R`;
};
export const num = (v: number, d = 0) => v.toLocaleString('vi-VN', { minimumFractionDigits: d, maximumFractionDigits: d });
export const rTone = (r: number) => (r > 0.004 ? 'text-emerald-400' : r < -0.004 ? 'text-red-400' : 'text-gray-300');
export function left(sec: number) {
  const m = Math.max(1, Math.ceil(sec / 60));
  if (m < 60) return `${m} phút`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h} giờ ${m % 60} phút` : `${h} giờ`;
  return `${Math.floor(h / 24)} ngày${h % 24 ? ` ${h % 24} giờ` : ''}`;
}
