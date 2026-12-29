import { dayName, num, rText } from '@/lib/daily';
import type { Tone } from '@/components/ui';

export type Errors = { n: number; mae: number; rmse: number; bias: number };
export type Trading = { n: number; win: number; sum: number; avg: number; pf: number | null; dd: number; t: number };
type Edge = { gain: number; low: number; high: number; p: number };
export type Probe = { id: 'cat' | 'xao' | 'kho-tin'; pass: boolean; n: number; value: number; text: string };
export type Part<M> = { id: string; name: string; from: string; to: string; mine: M; base: M };
export type Year<M> = { y: number; mine: M; base: M };
export type VerdictId = 'BI_CHAN' | 'DAT' | 'CHUA_CHAC' | 'KEM';
type Info = { at: string; first: string; times: number; same: boolean; print: string; luck: number; probes: Probe[] };
export type Blocked = Info & { verdict: 'BI_CHAN' };
type Passed = Info & { verdict: Exclude<VerdictId, 'BI_CHAN'>; edge: Edge };
export type ForecastScore = Passed & { kind: 'DU_BAO'; parts: Part<Errors>[]; years: Year<Errors>[]; against: { version: string; valid: Edge; test: Edge }[]; frozen: boolean; cover: number; closer: number };
export type RuleScore = Passed & { kind: 'LUAT'; parts: Part<Trading>[]; years: Year<Trading>[]; all: { mine: Trading; base: Trading } };
export type Score = Blocked | ForecastScore | RuleScore;
export type Version = { version: string; how: string; tried: number; born: string; active: boolean; score: Score | null };
export type ModelGroup = { id: string; name: string; kind: 'DU_BAO' | 'LUAT'; opens: number; versions: Version[] };
export type Day = { date: string; real: number; guess: number; adr: number };
export type Forecast = {
  model: string; version: string; date: string; open: number; close: number; running: boolean; holiday: string | null; prev: number;
  usd: number; low: number; high: number; adr: number; done: number | null; why: string; waiting: boolean; recent: Day[];
};
export type Overview = {
  now: number; next: Forecast | null; held: VerdictId | 'LECH' | null; live: { from: string; n: number; mine: number | null; adr: number | null; by: { version: string; mae: number }[] } | null;
  job: { by: 'TU_DONG' | 'TAY'; startedAt: number; part: number } | null; error: string | null; manual: { used: number; limit: number; no: string | null };
  data: { hash: string; from: string; to: string; sessions: number } | null; self: { of: number; caught: number } | null;
  splits: { id: string; name: string; from: string; to: string }[]; gap: number; models: ModelGroup[];
};

export const VERDICT: Record<VerdictId, { text: string; tone: Tone }> = {
  DAT: { text: 'Đạt', tone: 'good' }, CHUA_CHAC: { text: 'Chưa chắc', tone: 'warn' }, KEM: { text: 'Không đạt', tone: 'bad' }, BI_CHAN: { text: 'Bị chặn', tone: 'bad' },
};
/** 2026-12-28 thành giây UTC giữa ngày, để in thứ và ngày theo giờ Việt Nam không bị lệch */
export const noon = (date: string) => Date.parse(`${date}T05:00:00Z`) / 1000;
export const short = (date: string) => `${+date.slice(8)}/${+date.slice(5, 7)}`;
export const long = (date: string) => `${short(date)}/${date.slice(0, 4)}`;
/** Thứ hai 28/12, chữ thường để đặt giữa câu */
export const dayOf = (t: number) => dayName(t).toLowerCase().replace(',', '');
export const usd = (v: number) => num(Math.round(v));
const pct = (p: number) => (p < 0.001 ? 'dưới 0,1%' : `${num(p * 100, p < 0.1 && Math.round(p * 1000) % 10 ? 1 : 0)}%`);

/** Kết luận nói thành lời */
export function conclusion(m: ModelGroup, v: Version): string {
  const s = v.score;
  if (!s) return 'Chưa được chấm.';
  if (s.verdict === 'BI_CHAN') return `${s.probes.filter((p) => !p.pass).map((p) => p.text).join(' ')} Điểm của bản này không được hiện.`;
  if (s.kind === 'DU_BAO') {
    if (s.verdict === 'KEM') return 'Không hơn được ADR 14 trên dữ liệu chưa từng thấy nên không dùng.';
    const by = `Đoán lệch ít hơn ${num(s.edge.gain, 1)}% so với ADR 14 ở tập kiểm thử`;
    return `${by}. ${s.verdict === 'DAT' ? `Nếu chỉ ăn may thì khả năng được điểm như vậy là ${pct(s.luck)}.` : `Nhưng chỉ ăn may thì vẫn có ${pct(s.luck)} khả năng được điểm như vậy, nên chưa tính là đạt.`} Cứ 100 phiên thì ${s.closer} phiên bản này sát hơn ADR 14.`;
  }
  const got = `${rText(s.all.mine.sum, 0)} sau ${num(s.all.mine.n)} lệnh`;
  if (s.verdict === 'KEM') return `${got}. Lỗ, hoặc hết lãi ở tập kiểm thử.`;
  if (s.verdict === 'DAT') return `${got}. Nếu chỉ ăn may thì khả năng được điểm như vậy là ${pct(s.luck)}.`;
  return `${got}. Nhưng luật này được chọn sau khi thử ${num(v.tried)} cách trên chính những năm đó, nên điểm đẹp có thể chỉ nhờ may. Phải chờ sổ lệnh chạy thật ở trang Hôm nay mới biết.`;
}

/** Các thước đo của bảng điểm. low: số càng nhỏ càng tốt. */
export type Measure<M> = { id: string; label: string; what: string; low: boolean; of: (m: M) => number | null; text: (v: number) => string };
export const ERRORS: Measure<Errors>[] = [
  { id: 'mae', label: 'MAE', what: 'MAE: trung bình mỗi phiên đoán lệch bao nhiêu phần trăm giá. Càng nhỏ càng tốt.', low: true, of: (m) => m.mae, text: (v) => num(v, 3) },
  { id: 'rmse', label: 'RMSE', what: 'RMSE: cũng là mức lệch theo phần trăm giá, nhưng những lần lệch xa bị phạt nặng hơn. Càng nhỏ càng tốt.', low: true, of: (m) => m.rmse, text: (v) => num(v, 3) },
];
export const TRADING: Measure<Trading>[] = [
  { id: 'sum', label: 'Tổng R', what: 'Tổng lãi lỗ, đã trừ phí. 1R là số tiền mất khi một lệnh chạm cắt lỗ.', low: false, of: (m) => m.sum, text: (v) => rText(v, 0) },
  { id: 'pf', label: 'PF', what: 'Profit factor: tổng tiền lãi chia cho tổng tiền lỗ. Trên 1 là có lãi.', low: false, of: (m) => m.pf, text: (v) => num(v, 2) },
  { id: 'dd', label: 'Sụt vốn', what: 'Đoạn thua lỗ sâu nhất tính từ đỉnh. Càng nhỏ càng tốt.', low: true, of: (m) => m.dd, text: (v) => `${num(v, 0)}R` },
  { id: 'n', label: 'Số lệnh', what: 'Số lệnh đã khớp trong mỗi đoạn. Nhiều hơn không có nghĩa là tốt hơn.', low: false, of: (m) => m.n, text: (v) => num(v) },
];
