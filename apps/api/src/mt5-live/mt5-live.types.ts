/** Số liệu EA gửi lên. Mọi trường đều được làm sạch ở đây, không tin dữ liệu từ ngoài. */
export type LivePosition = {
  ticket: string; symbol: string; side: 'BUY' | 'SELL'; lots: number; digits: number;
  open: number; price: number; sl: number; tp: number; time: number; profit: number; magic: string;
};
export type LiveBot = { symbol: string; name: string };
export type LiveData = {
  login: string; server: string; broker: string; currency: string; demo: boolean;
  connected: boolean; algo: boolean;
  balance: number; equity: number; margin: number; freeMargin: number;
  floating: number; closedToday: number; dayDd: number; day: string;
  positionCount: number; positions: LivePosition[]; bots: LiveBot[];
};
/** [ticket, mã, BUY|SELL, lot, giá vào, giá ra, giờ vào, giờ ra (giây UTC), lãi/lỗ, số lẻ giá] */
export type HistTrade = [string, string, string, number, number, number, number, number, number, number];
/** [ngày YYYY-MM-DD, lãi/lỗ chốt, số lệnh đóng, nạp/rút, số dư cuối ngày, sụt giảm lớn nhất %] */
export type HistDay = [string, number, number, number, number, number];
export type LiveHistory = { trades: HistTrade[]; daily: HistDay[] };

const num = (v: unknown, max = 1e12) => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.max(-max, Math.min(max, n)) : 0;
};
const str = (v: unknown, max = 40) =>
  (typeof v === 'string' || typeof v === 'number' ? String(v) : '').replace(/[\u0000-\u001f]/g, '').slice(0, max);
const arr = (v: unknown, max: number): any[] => (Array.isArray(v) ? v.slice(0, max) : []);
const digits = (v: unknown) => Math.max(0, Math.min(8, Math.round(num(v))));
const side = (v: unknown) => (v === 'BUY' ? 'BUY' : 'SELL');

export const cleanLogin = (v: unknown) => (/^\d{1,20}$/.test(str(v)) ? str(v) : '');
const cleanDay = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(str(v)) ? str(v) : '');

export function cleanLive(b: any): LiveData | null {
  const login = cleanLogin(b?.login);
  if (!login) return null;
  const positions = arr(b.positions, 100).map((p): LivePosition => ({
    ticket: str(p?.ticket, 24), symbol: str(p?.symbol, 32), side: side(p?.side), lots: num(p?.lots), digits: digits(p?.digits),
    open: num(p?.open), price: num(p?.price), sl: num(p?.sl), tp: num(p?.tp), time: num(p?.time), profit: num(p?.profit),
    magic: str(p?.magic, 24),
  }));
  return {
    login, server: str(b.server, 60), broker: str(b.broker, 80), currency: str(b.currency, 8), demo: b.demo === true,
    connected: b.connected === true, algo: b.algo === true,
    balance: num(b.balance), equity: num(b.equity), margin: num(b.margin), freeMargin: num(b.freeMargin),
    floating: num(b.floating), closedToday: num(b.closedToday), dayDd: num(b.dayDd, 1000), day: cleanDay(b.day),
    positionCount: Math.max(positions.length, Math.round(num(b.positionCount, 1e5))), positions,
    bots: arr(b.bots, 30).map((x) => ({ symbol: str(x?.symbol, 32), name: str(x?.name, 80) })).filter((x) => x.name),
  };
}

export function cleanHistory(b: any): LiveHistory {
  return {
    trades: arr(b?.trades, 200).filter(Array.isArray).map((t: any[]): HistTrade => [
      str(t[0], 24), str(t[1], 32), side(t[2]), num(t[3]), num(t[4]), num(t[5]), num(t[6]), num(t[7]), num(t[8]), digits(t[9]),
    ]),
    daily: arr(b?.daily, 100).filter((d) => Array.isArray(d) && cleanDay(d[0])).map((d: any[]): HistDay => [
      cleanDay(d[0]), num(d[1]), Math.round(num(d[2])), num(d[3]), num(d[4]), num(d[5], 1000),
    ]),
  };
}

/**
 * Vốn đang thấp hơn đỉnh bao nhiêu phần trăm, tính trong khoảng 100 ngày EA gửi lên. Tiền nạp rút không tính là lãi hay lỗ, nên nhân dồn
 * lãi lỗ từng ngày thay vì so hai con số dư.
 */
export function slump(d: LiveData, h?: LiveHistory): number {
  let now = 1, top = 1;
  for (const [day, pnl, , flow, end] of h?.daily ?? []) {
    const start = end - pnl - flow;
    if (d.day && day >= d.day) break;
    if (start > 0) now *= Math.max(0, 1 + pnl / start);
    top = Math.max(top, now);
  }
  const start = d.balance - d.closedToday;
  if (start > 0) now *= Math.max(0, d.equity / start);
  return Math.max(0, (1 - now / Math.max(top, now)) * 100);
}

/** Lỗ trong ngày theo % vốn đầu ngày (số dương = đang lỗ). Gồm lệnh đã chốt và phần thả nổi. */
export function dayLossPct(d: LiveData): number {
  const start = d.balance - d.closedToday;
  if (start <= 0) return 0;
  return (-(d.closedToday + d.floating) / start) * 100;
}
