import type { Row } from './score';
import { dateOf } from './world';

const cell = (x: unknown) => { const s = x == null ? '' : String(x); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const lines = (head: string[], rows: unknown[][]) => [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
const WHY: Record<string, string> = { SL: 'cat lo', GIO: 'het phien' };

/** Tên cột không dấu để mở bằng chương trình nào cũng đúng chữ. Các bản nằm cạnh nhau trên cùng một phiên, nên so được ngay trong bảng tính. */
export function forecastCsv(versions: { version: string; rows: Row[] }[]): string {
  const [first] = versions, by = versions.map((v) => new Map(v.rows.map((r) => [r[0], r[4]])));
  return lines(['ngay', 'tap', 'bien_do_that_pct', 'adr14_pct', ...versions.map((v) => `ban_${v.version}_pct`)], first.rows.map((r) => [dateOf(r[0] as number), r[1], r[2], r[3], ...by.map((m) => m.get(r[0]))]));
}
export const ruleCsv = (rows: Row[]): string =>
  lines(['ngay', 'tap', 'chieu', 'gia_vao', 'cat_lo', 'gia_ra', 'ly_do', 'R'], rows.map((r) => [dateOf(r[0] as number), r[1] ?? 'khoang trong', r[2] === 1 ? 'mua' : 'ban', r[3], r[4], r[5], WHY[r[6] as string] ?? r[6], r[7]]));
