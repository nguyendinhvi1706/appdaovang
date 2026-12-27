import type { Score } from './score';

/** BI_CHAN: lộ dấu hiệu nhìn trước. DAT: hơn cách đơn giản, khó là may. CHUA_CHAC: có hơn nhưng may rủi vẫn giải thích được. KEM: không hơn. */
export type Verdict = 'BI_CHAN' | 'DAT' | 'CHUA_CHAC' | 'KEM';

/**
 * Kết luận cho một mô hình. opens: tập kiểm thử đã bị mở bao nhiêu lần. Thi đi thi lại trên cùng một đề thì sớm muộn cũng có bài điểm cao nhờ may,
 * nên xác suất may rủi được nhân lên theo số lần mở.
 */
export function judge(s: Score, opens: number): { verdict: Verdict; luck: number } {
  const luck = Math.min(1, Math.round(s.edge.p * Math.max(1, opens) * 10000) / 10000), test = s.parts[s.parts.length - 1], checked = s.parts[1];
  if (s.probes.some((p) => !p.pass)) return { verdict: 'BI_CHAN', luck };
  const better = s.kind === 'DU_BAO' ? s.edge.gain > 0 && (checked.mine as any).mae < (checked.base as any).mae : s.all.mine.sum > 0 && (test.mine as any).sum > 0;
  return { verdict: !better ? 'KEM' : luck < 0.05 ? 'DAT' : 'CHUA_CHAC', luck };
}
