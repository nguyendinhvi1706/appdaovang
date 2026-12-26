export const TFS = [['5m', 'M5'], ['15m', 'M15'], ['30m', 'M30'], ['1h', 'H1'], ['4h', 'H4'], ['1d', 'D1']] as const;
export type Tf = (typeof TFS)[number][0];
export const tfName = (tf: string) => TFS.find(([k]) => k === tf)?.[1] ?? tf;

export type IndKey = 'ema20' | 'ema50' | 'ema200' | 'bbUp' | 'bbMid' | 'bbLow' | 'rsi' | 'macd' | 'signal' | 'hist' | 'atr';
/** bars: [giây UTC, mở, cao, thấp, đóng]. ind: mỗi chỉ báo một dãy dài bằng bars, chỗ chưa đủ dữ liệu là null. */
export type Chart = { tf: Tf; bars: number[][]; ind: Record<IndKey, (number | null)[]>; more: boolean };
export type Row = { tf: Tf; close: number; rsi: number; hist: number | null; atr: number | null; ema50: number | null; boll: number };
export type Incident = { id: string; level: string; source: string; code: string; text: string; count: number; firstAt: string; lastAt: string; resolvedAt: string | null };
export type Status = {
  now: number; open: boolean; next: number; why: string | null; prev: number | null;
  feed: { source: string; at: number | null; last: number | null; late: number | null; error: string | null; used: number; limit: number; saving: boolean };
  spot: { source: string | null; price: number | null; time: number | null; gap: { pct: number; far: boolean } | null };
  quality: { score: number | null; missing: number; expected: number; odd: number } | null;
  off: boolean;
  loading: { state: 'CHO' | 'NAP' | 'XONG' | 'LOI'; step: number; total: number; label: string; part: number; error?: string };
  night: { day: number; at: number; added: number; changed: number; score: number | null } | null;
  frames: { tf: Tf; from: number; to: number; n: number }[];
  events: Incident[];
};

const keys = (c: Chart) => Object.keys(c.ind) as IndKey[];
const build = (c: Chart, bars: number[][], pick: (k: IndKey) => (number | null)[], more: boolean): Chart =>
  ({ tf: c.tf, bars, more, ind: Object.fromEntries(keys(c).map((k) => [k, pick(k)])) as Chart['ind'] });

/** Ghép đoạn cũ hơn vào trước */
export function prepend(c: Chart, old: Chart): Chart {
  const first = c.bars[0]?.[0] ?? Infinity, n = old.bars.filter((b) => b[0] < first).length;
  return build(c, [...old.bars.slice(0, n), ...c.bars], (k) => [...old.ind[k].slice(0, n), ...c.ind[k]], old.more && n > 0);
}
/** Thay vài nến cuối bằng số mới, thêm nến vừa mở */
export function refresh(c: Chart, fresh: Chart): Chart {
  if (!fresh.bars.length || c.tf !== fresh.tf) return c;
  const at = c.bars.findIndex((b) => b[0] >= fresh.bars[0][0]), n = at < 0 ? c.bars.length : at;
  return build(c, [...c.bars.slice(0, n), ...fresh.bars], (k) => [...c.ind[k].slice(0, n), ...fresh.ind[k]], c.more);
}

/** Cách nhìn đã chọn, nhớ trên máy này */
export type Shown = { ema: boolean; boll: boolean; rsi: boolean; macd: boolean; atr: boolean };
const VIEW = 'market:view', FIRST: { tf: Tf; on: Shown } = { tf: '1h', on: { ema: true, boll: false, rsi: true, macd: false, atr: false } };
export function readView(): { tf: Tf; on: Shown } {
  try {
    const v = JSON.parse(localStorage.getItem(VIEW) ?? 'null');
    return { tf: TFS.some(([k]) => k === v?.tf) ? v.tf : FIRST.tf, on: { ...FIRST.on, ...(v?.on ?? {}) } };
  } catch { return FIRST; }
}
export function saveView(v: { tf: Tf; on: Shown }) { try { localStorage.setItem(VIEW, JSON.stringify(v)); } catch { /* trình duyệt chặn thì thôi */ } }

const TZ = 'Asia/Ho_Chi_Minh';
/** 21:35 ngày 28/12 */
export const stamp = (t: number) => { const d = new Date(t * 1000); return `${d.toLocaleTimeString('vi-VN', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false })} ngày ${d.toLocaleDateString('vi-VN', { timeZone: TZ, day: 'numeric', month: 'numeric' })}`; };
export const fullDate = (t: number) => new Date(t * 1000).toLocaleDateString('vi-VN', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' });
/** Số trên biểu đồ (giá, chênh lệch, chỉ báo) ghi dấu chấm như MT5. Có dấu cộng trừ, dùng dấu trừ thật. */
export const dot = (v: number, d = 2) => `${v < 0 && Number(v.toFixed(d)) !== 0 ? '−' : ''}${Math.abs(v).toFixed(d)}`;
export const signed = (v: number, d = 2) => `${v > 0 && Number(v.toFixed(d)) !== 0 ? '+' : ''}${dot(v, d)}`;
