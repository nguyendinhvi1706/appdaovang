export type BotKind = 'SCALP' | 'DCA';
export type BotConfig = Record<string, number>;
export type BotBasket = { side: 'BUY' | 'SELL'; count: number; max: number; avg: number; tp: number; sl: number; next: number; loss: number };
export type BotEvent = { id: number; t: number; kind: 'OPEN' | 'CLOSE' | 'INFO'; side: '' | 'BUY' | 'SELL'; lots: number; price: number; profit: number; ms: number; text: string };
export type BotPosition = { ticket: string; side: 'BUY' | 'SELL'; lots: number; open: number; price: number; profit: number; time: number };
export type BotState = {
  id: string; kind: BotKind; login: string; server: string; symbol: string; currency: string; digits: number; demo: boolean; algo: boolean;
  state: 'RUN' | 'PAUSE' | 'STOP'; note: string; lastCmd: number; config: BotConfig;
  start: number; startEquity: number; closed: number; floating: number; wins: number; losses: number; spreadCost: number; commission: number;
  balance: number; equity: number; bid: number; ask: number; positions: BotPosition[]; basket: BotBasket | null;
};

/** Giới hạn cài đặt, xếp đúng thứ tự gửi cho EA. EA cũng tự chặn lại các mức này. */
export const LIMITS: Record<BotKind, [string, number, number][]> = {
  SCALP: [['lot', 0.01, 1], ['max', 1, 5], ['lossPct', 0.5, 20], ['mode', 0, 1], ['tp', 0.05, 5], ['sl', 0.1, 10], ['spread', 0.05, 2]],
  DCA: [['risk', 0.5, 10], ['max', 1, 8], ['mult', 1, 2], ['step', 0.5, 8], ['tp', 0.2, 3], ['mode', 0, 2], ['spread', 0.05, 3]],
};

const num = (v: unknown, max = 1e12) => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.max(-max, Math.min(max, n)) : 0;
};
const str = (v: unknown, max = 40) =>
  (typeof v === 'string' || typeof v === 'number' ? String(v) : '').replace(/[\u0000-\u001f]/g, '').slice(0, max);
const arr = (v: unknown, max: number): any[] => (Array.isArray(v) ? v.slice(0, max) : []);
const side = (v: unknown) => (v === 'BUY' ? 'BUY' : 'SELL');

/** Trả về null nếu có trường sai hoặc ngoài giới hạn */
export function parseConfig(kind: BotKind, v: any): BotConfig | null {
  const out: BotConfig = {};
  for (const [k, lo, hi] of LIMITS[kind]) {
    const n = typeof v?.[k] === 'number' ? v[k] : NaN;
    if (!Number.isFinite(n) || n < lo - 1e-9 || n > hi + 1e-9) return null;
    out[k] = k === 'max' || k === 'mode' ? Math.round(n) : Math.round(n * 100) / 100;
  }
  return out;
}

export function cleanBot(b: any): { state: BotState; events: BotEvent[]; points: [number, number][] } | null {
  const login = /^\d{1,20}$/.test(str(b?.login)) ? str(b.login) : '';
  const symbol = str(b?.symbol, 32).replace(/[^\w.#+-]/g, '');
  if (!login || !symbol) return null;
  const kind: BotKind = b.kind === 'DCA' ? 'DCA' : 'SCALP';
  const c = b.config ?? {};
  const k = b.basket;
  return {
    state: {
      id: `${login}-${symbol}${kind === 'DCA' ? '-DCA' : ''}`, kind, login, symbol, server: str(b.server, 60), currency: str(b.currency, 8),
      digits: Math.max(0, Math.min(8, Math.round(num(b.digits)))), demo: b.demo === true, algo: b.algo === true,
      state: b.state === 'RUN' || b.state === 'PAUSE' ? b.state : 'STOP', note: str(b.note, 160), lastCmd: num(b.lastCmd, 1e15),
      config: Object.fromEntries(LIMITS[kind].map(([n]) => [n, num(c[n])])),
      basket: k && typeof k === 'object' ? {
        side: side(k.side), count: Math.round(num(k.count)), max: Math.round(num(k.max)), avg: num(k.avg), tp: num(k.tp), sl: num(k.sl), next: num(k.next), loss: num(k.loss),
      } : null,
      start: num(b.start), startEquity: num(b.startEquity), closed: num(b.closed), floating: num(b.floating),
      wins: Math.round(num(b.wins)), losses: Math.round(num(b.losses)), spreadCost: num(b.spreadCost), commission: num(b.commission),
      balance: num(b.balance), equity: num(b.equity), bid: num(b.bid), ask: num(b.ask),
      positions: arr(b.positions, 10).map((p) => ({
        ticket: str(p?.ticket, 24), side: side(p?.side), lots: num(p?.lots), open: num(p?.open), price: num(p?.price), profit: num(p?.profit), time: num(p?.time),
      })),
    },
    events: arr(b.events, 60).map((e): BotEvent => ({
      id: Math.round(num(e?.id)), t: num(e?.t, 1e15), kind: e?.kind === 'OPEN' || e?.kind === 'CLOSE' ? e.kind : 'INFO',
      side: e?.side === 'BUY' || e?.side === 'SELL' ? e.side : '', lots: num(e?.lots), price: num(e?.price), profit: num(e?.profit),
      ms: Math.round(num(e?.ms, 1e6)), text: str(e?.text, 160),
    })),
    points: arr(b.points, 60).filter((p) => Array.isArray(p) && num(p[1]) > 0).map((p) => [num(p[0], 1e15), num(p[1])]),
  };
}
