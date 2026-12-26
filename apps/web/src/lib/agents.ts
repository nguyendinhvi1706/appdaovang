import type { Tone } from '@/components/ui';

export type Lean = -1 | 0 | 1;
export type Level = 'THAP' | 'VUA' | 'CAO';
export type Reason = { text: string; lean: Lean };
export type Finding = { id: 'trend' | 'momentum' | 'structure' | 'macro' | 'volatility'; name: string; lean: Lean; text: string; reasons: Reason[]; level: Level; why: string };
export type Conflict = { code: string; heavy: boolean; text: string; past?: string };
export type Analysis = {
  at: number; price: number; lean: Lean; text: string; level: Level; why: string; tally: { up: number; down: number; flat: number };
  findings: Finding[]; conflicts: Conflict[]; notes: string[]; flip: { price: number; text: string } | null; levels: { up: number[]; down: number[] }; doubts: string[];
};
export type Verdict = 'DAT' | 'CANH_BAO' | 'CHAN';
export type Check = { id: string; name: string; result: Verdict; text: string };
export type Validation = { verdict: Verdict; checks: Check[]; held: { sessions: number; more: boolean } | null };
export type Issue = { level: 'INFO' | 'CANH_BAO' | 'CHAN'; code: string; text: string };
export type StepStatus = 'OK' | 'THIEU' | 'LOI' | 'BO_QUA';
export type Run = {
  id: string; trigger: 'LICH' | 'TAY' | 'DAU'; status: 'CHAY' | 'XONG' | 'LOI'; asOf: string | null; verdict: Verdict | null; lean: Lean | null; level: Level | null;
  price: number | null; text: string | null; error: string | null; ms: number | null; version: string; startedAt: string;
};
export type Step = { n: number; agent: string; version: string; status: StepStatus; attempts: number; ms: number; calls: number; tokens: number; input: any; output: any; issues: Issue[]; error: string | null };
export type Overview = {
  now: number; off: boolean; next: number | null; rest: number | null; manual: { used: number; limit: number };
  running: { id: string; trigger: Run['trigger']; startedAt: number; agent: string | null; done: number } | null;
  measured: { from: string; to: string; moments: number; hold: Record<Level, number>; right: number; always: number };
  agents: { id: string; name: string; task: string; version: string; limits: { seconds: number; retries: number }; last: Pick<Step, 'status' | 'ms' | 'attempts' | 'issues' | 'error'> | null }[];
  latest: { run: Run; analysis: Analysis; validation: Validation } | null;
  runs: Run[];
};

export const LEVEL: Record<Level, string> = { THAP: 'Thấp', VUA: 'Vừa', CAO: 'Cao' };
export const TRIGGER: Record<Run['trigger'], string> = { LICH: 'theo lịch', TAY: 'bấm tay', DAU: 'lượt đầu' };
export const VERDICT: Record<Verdict, { text: string; tone: Tone }> = { DAT: { text: 'Đạt', tone: 'good' }, CANH_BAO: { text: 'Có cảnh báo', tone: 'warn' }, CHAN: { text: 'Bị chặn', tone: 'bad' } };
export const STEP: Record<StepStatus, { text: string; tone: Tone }> = { OK: { text: 'Xong', tone: 'good' }, THIEU: { text: 'Xong, thiếu một phần', tone: 'warn' }, LOI: { text: 'Lỗi', tone: 'bad' }, BO_QUA: { text: 'Không chạy', tone: 'idle' } };
export const leanTone = (l: Lean | null) => (l === 1 ? 'text-emerald-400' : l === -1 ? 'text-red-400' : 'text-gray-300');
export const leanWord = (l: Lean | null) => (l === 1 ? 'nghiêng tăng' : l === -1 ? 'nghiêng giảm' : 'chưa nghiêng');
export const seconds = (ms: number) => (ms < 95 ? 'dưới 0,1 giây' : `${(ms / 1000).toFixed(1).replace('.', ',')} giây`);
/** Lý do chưa chạy tay được, null nếu bấm được */
export function whyNot(o: Overview, hm: (t: number) => string): string | null {
  if (o.off) return 'Agent đang tắt.';
  if (o.running) return null;
  if (o.rest) return `Agent nghỉ quanh giờ ra lệnh phiên Mỹ, chạy lại được từ ${hm(o.rest)}.`;
  return o.manual.used >= o.manual.limit ? `Hôm nay đã bấm đủ ${o.manual.limit} lượt.` : null;
}
