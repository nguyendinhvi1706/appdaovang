import type { Lean, Level, Verdict } from '@/lib/agents';
import { num } from '@/lib/daily';

export type After = 1 | 3 | 5;
export type Hits = { n: number; right: number; up: number; err: number | null };
export type Tally = { reports: number; ai: number; sessions: number; leaning: number; after: Record<After, Hits> };
export type Line = {
  id: string; runId: string | null; createdAt: string; asOf: number; price: number; lean: Lean; level: Level; text: string; by: 'AI' | 'CODE'; verdict: Verdict; version: string; model: string;
  ret1: number | null; ret3: number | null; ret5: number | null; outcome: 'DUNG' | 'SAI' | 'KHONG_NGHIENG' | 'THIEU_NEN' | null;
  /** Bài đầu tiên của phiên đó, tức là bài được đem chấm */
  counted: boolean; due: { n: After; at: number; close: number }[];
};
export type Page = { rows: Line[]; more: boolean };
export type Overview = Page & { now: number; total: number; all: Tally; brake: { n: number; min: number; stop: boolean }; months: (Tally & { key: string })[]; versions: (Tally & { key: string })[] };

export const AFTER: After[] = [1, 3, 5];
/** Chừng này phiên có nghiêng thì sai số mới đủ nhỏ để đọc tỷ lệ */
export const ENOUGH = 60;
export const retOf = (l: Line, n: After) => (n === 1 ? l.ret1 : n === 3 ? l.ret3 : l.ret5);
export const pct = (h: Hits, k: 'right' | 'up' = 'right') => `${num((100 * h[k]) / h.n)}%`;
/** Lên hay xuống bao nhiêu phần trăm */
export const move = (v: number) => `${Number(v.toFixed(2)) === 0 ? '' : v > 0 ? '+' : '−'}${num(Math.abs(v), 2)}%`;
export const monthName = (k: string) => `Tháng ${+k.slice(5)}/${k.slice(0, 4)}`;
export const versionName = (k: string) => { const [v, m] = k.split('|'); return m === 'code' ? `Code viết, lời dặn ${v}` : `Lời dặn ${v}, ${m.split('/').pop()}`; };
