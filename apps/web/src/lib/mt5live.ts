export type Position = {
  ticket: string; symbol: string; side: 'BUY' | 'SELL'; lots: number; digits: number;
  open: number; price: number; sl: number; tp: number; time: number; profit: number; magic: string;
};
export type LiveAccount = {
  login: string; server: string; broker: string; currency: string; demo: boolean; connected: boolean; algo: boolean;
  balance: number; equity: number; margin: number; freeMargin: number; floating: number; closedToday: number; dayDd: number; day: string;
  positionCount: number; positions: Position[]; bots: { symbol: string; name: string }[];
  online: boolean; ageSec: number; historyAt: number;
};
export type Overview = { hasKey: boolean; lossPct: number; offlineAlert: boolean; accounts: LiveAccount[] };
/** [ticket, mã, chiều, lot, giá vào, giá ra, giờ vào, giờ ra (giây UTC), lãi/lỗ, số lẻ] */
export type Trade = [string, string, 'BUY' | 'SELL', number, number, number, number, number, number, number];
/** [ngày, lãi/lỗ chốt, số lệnh, nạp/rút, số dư cuối ngày, sụt giảm %] */
export type Day = [string, number, number, number, number, number];
export type History = { trades: Trade[]; daily: Day[] };

export const fmt = (v: number, d = 2) => v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
export const signed = (v: number) => `${v > 0 ? '+' : ''}${fmt(v)}`;
/** Số ngắn cho ô lịch: 1234 -> 1.2k */
export const short = (v: number) => {
  const a = Math.abs(v);
  const s = a >= 1e6 ? `${(a / 1e6).toFixed(1)}M` : a >= 1e4 ? `${Math.round(a / 1e3)}k` : a >= 1e3 ? `${(a / 1e3).toFixed(1)}k` : a >= 100 ? a.toFixed(0) : a.toFixed(1);
  return `${v > 0 ? '+' : v < 0 ? '-' : ''}${s}`;
};
export const tone = (v: number) => (v > 0.004 ? 'text-emerald-400' : v < -0.004 ? 'text-red-400' : 'text-gray-300');

export function ago(sec: number) {
  if (sec < 60) return `${Math.max(0, sec)} giây trước`;
  if (sec < 3600) return `${Math.floor(sec / 60)} phút trước`;
  if (sec < 86400) return `${Math.floor(sec / 3600)} giờ trước`;
  return `${Math.floor(sec / 86400)} ngày trước`;
}
export const clock = (utc: number) =>
  utc ? new Date(utc * 1000).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : '';

/** Tổng lãi/lỗ đã chốt trong n ngày tính cả hôm nay (hôm nay lấy số trực tiếp) */
export function closedIn(acc: LiveAccount, daily: Day[], n: number) {
  if (!acc.day) return acc.closedToday;
  const from = new Date(Date.parse(`${acc.day}T00:00:00Z`) - (n - 1) * 86400_000).toISOString().slice(0, 10);
  return daily.filter((d) => d[0] >= from && d[0] < acc.day).reduce((s, d) => s + d[1], acc.closedToday);
}

/** Số liệu mẫu để xem trước giao diện. Không phải tài khoản thật. */
export function sample(): { overview: Overview; history: History } {
  const now = Math.floor(Date.now() / 1000);
  const today = new Date().toISOString().slice(0, 10);
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const daily: Day[] = [];
  let bal = 10000;
  for (let i = 60; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400_000);
    if ([0, 6].includes(d.getUTCDay()) && i) continue;
    const pnl = i ? Math.round((rnd() - 0.49) * 24000) / 100 : 42.6;
    bal += pnl;
    daily.push([d.toISOString().slice(0, 10), pnl, 1 + Math.floor(rnd() * 6), 0, Math.round(bal * 100) / 100, Math.round(rnd() * 300) / 100]);
  }
  daily.reverse();
  const trades: Trade[] = Array.from({ length: 14 }, (_, i) => {
    const buy = rnd() > 0.5, open = 3580 + rnd() * 40, pnl = Math.round((rnd() - 0.45) * 12000) / 100;
    const close = open + ((buy ? 1 : -1) * pnl) / 10;
    return [String(9000 - i), 'XAUUSDm', buy ? 'BUY' : 'SELL', 0.1, open, close, now - 7200 * (i + 1), now - 7200 * i - 900, pnl, 2];
  });
  const positions: Position[] = [
    { ticket: '1', symbol: 'XAUUSDm', side: 'BUY', lots: 0.1, digits: 2, open: 3588.2, price: 3591.75, sl: 3578, tp: 3608, time: now - 5400, profit: 35.5, magic: '1' },
    { ticket: '2', symbol: 'XAUUSDm', side: 'SELL', lots: 0.05, digits: 2, open: 3589.4, price: 3591.95, sl: 0, tp: 3575, time: now - 1500, profit: -12.75, magic: '2' },
  ];
  const balance = daily[0][4];
  return {
    overview: {
      hasKey: true, lossPct: 5, offlineAlert: true,
      accounts: [{
        login: '00000000', server: 'Số liệu mẫu', broker: '', currency: 'USD', demo: true, connected: true, algo: true, balance, equity: balance + 22.75,
        margin: 107.7, freeMargin: balance + 22.75 - 107.7, floating: 22.75, closedToday: 42.6, dayDd: 1.2, day: today, positionCount: 2, positions,
        bots: [{ symbol: 'XAUUSDm', name: 'Bot mẫu' }], online: true, ageSec: 2, historyAt: 1,
      }],
    },
    history: { trades, daily },
  };
}
