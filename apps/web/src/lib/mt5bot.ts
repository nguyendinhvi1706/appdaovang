export type BotKind = 'SCALP' | 'DCA';
export type BotConfig = Record<string, number>;
export type Basket = { side: 'BUY' | 'SELL'; count: number; max: number; avg: number; tp: number; sl: number; next: number; loss: number };
export type BotEvent = { id: number; t: number; kind: 'OPEN' | 'CLOSE' | 'INFO'; side: '' | 'BUY' | 'SELL'; lots: number; price: number; profit: number; ms: number; text: string };
export type Bot = {
  id: string; kind: BotKind; basket: Basket | null; login: string; server: string; symbol: string; currency: string; digits: number; demo: boolean; algo: boolean;
  state: 'RUN' | 'PAUSE' | 'STOP'; note: string; config: BotConfig; start: number; startEquity: number;
  closed: number; floating: number; wins: number; losses: number; spreadCost: number; commission: number;
  balance: number; equity: number; bid: number; ask: number;
  positions: { ticket: string; side: 'BUY' | 'SELL'; lots: number; open: number; price: number; profit: number }[];
  online: boolean; ageSec: number; pending: string | null; events: BotEvent[]; points: [number, number][];
};

type Field = { k: string; label: string; hint: string; lo: number; hi: number };
const SCALP_FIELDS: Field[] = [
  { k: 'lot', label: 'Khối lượng mỗi lệnh (lot)', hint: '0,01 đến 1', lo: 0.01, hi: 1 },
  { k: 'max', label: 'Số lệnh mở cùng lúc', hint: '1 đến 5', lo: 1, hi: 5 },
  { k: 'lossPct', label: 'Lỗ tối đa mỗi phiên (%)', hint: 'Chạm mức này bot tự đóng hết và dừng', lo: 0.5, hi: 20 },
  { k: 'tp', label: 'Chốt lời (USD giá)', hint: 'Đã trừ spread', lo: 0.05, hi: 5 },
  { k: 'sl', label: 'Cắt lỗ (USD giá)', hint: 'Đã gồm spread', lo: 0.1, hi: 10 },
  { k: 'spread', label: 'Spread tối đa để vào lệnh (USD)', hint: 'Cao hơn thì bot đứng ngoài', lo: 0.05, hi: 2 },
];

const DCA_FIELDS: Field[] = [
  { k: 'risk', label: 'Lỗ tối đa một rổ (% vốn)', hint: 'Bot tự tính lot để chạm SL cũng không vượt mức này', lo: 0.5, hi: 10 },
  { k: 'max', label: 'Số lệnh tối đa trong rổ', hint: '1 đến 8', lo: 1, hi: 8 },
  { k: 'step', label: 'Khoảng cách giữa các lệnh', hint: 'Số lần biên độ trung bình 1 giờ. Vàng chạy mạnh thì tự giãn ra', lo: 0.5, hi: 8 },
  { k: 'mult', label: 'Hệ số nhân lot', hint: '1 là không nhồi lot', lo: 1, hi: 2 },
  { k: 'tp', label: 'Chốt lời cả rổ', hint: 'Số lần khoảng cách, tính từ giá trung bình', lo: 0.2, hi: 3 },
  { k: 'spread', label: 'Spread tối đa để mở rổ (USD)', hint: 'Cao hơn thì bot chờ', lo: 0.05, hi: 3 },
];
export const KIND: Record<BotKind, { name: string; unit: string; fields: Field[]; modes: { label: string; hint: string }[] }> = {
  SCALP: {
    name: 'Lướt nhanh', unit: 'lệnh', fields: SCALP_FIELDS,
    modes: [{ label: 'Theo đà', hint: 'Giá bật lên thì mua, rơi xuống thì bán.' }, { label: 'Ngược đà', hint: 'Giá bật lên thì bán, rơi xuống thì mua.' }],
  },
  DCA: {
    name: 'DCA', unit: 'rổ', fields: DCA_FIELDS,
    modes: [
      { label: 'Theo xu hướng', hint: 'Vàng tăng so với 20 ngày trước thì mở rổ mua, giảm thì mở rổ bán. Chấm 14 năm: hoà vốn.' },
      { label: 'Chỉ mua', hint: 'Chấm 14 năm: hoà vốn, có lúc mất 81% vốn nếu rủi ro 5% mỗi rổ.' },
      { label: 'Chỉ bán', hint: 'Chấm 14 năm: lỗ nặng nhất trong ba kiểu.' },
    ],
  },
};

/** Tỷ lệ thắng tối thiểu để hòa vốn với mức chốt lời, cắt lỗ đang đặt */
export const breakEven = (c: BotConfig) => (c.sl / (c.sl + c.tp)) * 100;

/** Số liệu mẫu để xem giao diện khi chưa nối MT5. Cố định, không giả vờ chạy. */
export function sampleBot(): Bot {
  let seed = 5, p = 3601.2;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const now = Date.now();
  const points: [number, number][] = Array.from({ length: 140 }, (_, i) => [now - (140 - i) * 900, (p = Math.round((p + (rnd() - 0.5) * 0.16) * 100) / 100)]);
  const ev = (i: number, kind: 'OPEN' | 'CLOSE', side: 'BUY' | 'SELL', at: number, profit = 0): BotEvent => ({
    id: i, t: points[at][0], kind, side, lots: 0.05, price: points[at][1], profit, ms: kind === 'OPEN' ? 85 : 0, text: '',
  });
  return {
    id: 'mau', kind: 'SCALP', basket: null, login: '00000000', server: '', symbol: 'XAUUSDm', currency: 'USD', digits: 2, demo: true, algo: true, state: 'RUN', note: 'Chờ tín hiệu',
    config: { lot: 0.05, max: 3, lossPct: 3, mode: 0, tp: 0.15, sl: 0.6, spread: 0.3 }, start: Math.floor(now / 1000) - 754, startEquity: 10000,
    closed: -14.35, floating: 0.45, wins: 41, losses: 19, spreadCost: 48, commission: 0, balance: 9985.65, equity: 9986.1, bid: p, ask: p + 0.16,
    positions: [{ ticket: '1', side: 'BUY', lots: 0.05, open: p - 0.09, price: p, profit: 0.45 }], online: true, ageSec: 1, pending: null, points,
    events: [ev(8, 'OPEN', 'BUY', 132), ev(7, 'CLOSE', 'SELL', 112, -3), ev(6, 'OPEN', 'SELL', 98), ev(5, 'CLOSE', 'BUY', 82, 0.75), ev(4, 'OPEN', 'BUY', 70), ev(3, 'CLOSE', 'BUY', 48, 0.75), ev(2, 'OPEN', 'BUY', 36), { ...ev(1, 'OPEN', 'BUY', 5), kind: 'INFO', side: '', text: 'Bắt đầu phiên mới' }],
  };
}
