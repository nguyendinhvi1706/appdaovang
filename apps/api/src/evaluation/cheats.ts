import type { Forecaster, Model, Rule } from './model';
import { cutForecaster, cutRule, Probe, shuffleForecaster, tooGood } from './probes';
import { adr14, rangeV2 } from './range';
import { overAt, usOpen } from './rules';
import { errors } from './metrics';
import { rangeOf, World } from './world';

/**
 * Các mô hình cố tình gian lận, mô phỏng những lỗi nhìn trước tương lai hay gặp nhất. Lần chấm nào cũng cho chúng chạy qua bộ dò trước,
 * giống như bấm thử chuông báo cháy: bắt đủ thì mới tin được chữ "sạch" của bộ dò.
 */
const forecaster = (name: string, x: Pick<Forecaster, 'fit' | 'predict'>): Forecaster => ({ kind: 'DU_BAO', id: 'gian-lan', version: '0', name, how: '', tried: 0, born: '', params: [], ...x });
const rule = (name: string, play: Rule['play']): Rule => ({ kind: 'LUAT', id: 'gian-lan', version: '0', name, how: '', tried: 0, born: '', play });

/** Người học thuộc đáp án phải được xem đề thật trước, nên nhận thị trường thật lúc tạo ra */
export const cheats = (real: World): Model[] => {
  const answers = new Map(real.map((s, i) => [s.day, i ? rangeOf(real, i) : 1]));
  return [
    forecaster('Đọc luôn biên độ của phiên cần đoán', { fit: () => [], predict: (w, i) => rangeOf(w, i) }),
    forecaster('Đếm lệch một phiên', { fit: (w, rows) => rangeV2.fit(w, rows.map((i) => Math.min(i + 1, w.length - 1))), predict: (w, i, p) => rangeV2.predict(w, i + 1 < w.length ? i + 1 : i, p) }),
    forecaster('Chia cho mức trung bình của cả bộ dữ liệu', { fit: (w, rows) => rangeV2.fit(w, rows), predict: (w, i, p) => { let s = 0; for (let k = 1; k < w.length; k++) s += rangeOf(w, k); return 0.7 * rangeV2.predict(w, i, p) + (0.3 * s) / (w.length - 1); } }),
    forecaster('Học cả đề thi', { fit: (w) => rangeV2.fit(w, w.map((_, i) => i).slice(40)), predict: rangeV2.predict }),
    forecaster('Học thuộc đáp án', { fit: () => [], predict: (w, i) => answers.get(w[i].day)! }),
    rule('Chọn chiều theo giá đóng cửa', (w, i, now) => { const b = w[i].bar!, flat = { ...w[i], bar: null }; const up = usOpen.play([...w.slice(0, i).map((s, k) => (k === i - 1 ? { ...s, bar: { ...s.bar!, close: b.close > b.open ? 1e9 : 1e-9 } } : s)), flat], i, now); return up; }),
    rule('Tính xu hướng cả giá đóng của phiên đang chạy', (w, i, now) => { const shifted = w.slice(0, i).map((s, k) => ({ ...s, bar: w[k + 1].bar })); return usOpen.play([...shifted, w[i]], i, now); }),
    rule('Cuối phiên giấu các lệnh thua', (w, i, now) => { const p = usOpen.play(w, i, now); return p.r != null && p.r < 0 && now >= overAt(w, i) ? { ...p, side: 0, fill: null, exit: null, r: null } : p; }),
  ];
};

export type SelfTest = { of: number; caught: number; missed: string[] };
/** Cho từng kẻ gian qua bộ dò, phép nhẹ trước, bắt được thì thôi */
export function selfTest(w: World, learn: number[], test: number[], warm: { DU_BAO: number; LUAT: number }): SelfTest & { by: { name: string; id: Probe['id'] | null }[] } {
  const by = cheats(w).map((m) => {
    const steps: (() => Probe)[] = m.kind === 'LUAT' ? [() => cutRule(m, w, warm.LUAT)] : [
      () => cutForecaster(m, w, learn, warm.DU_BAO), () => shuffleForecaster(m, w, learn, test),
      () => { const p = m.fit(w, learn), real = test.map((i) => rangeOf(w, i)); return tooGood('DU_BAO', 100 * (1 - errors(test.map((i) => m.predict(w, i, p)), real).mae / errors(test.map((i) => adr14(w, i)), real).mae)); },
    ];
    for (const f of steps) { const p = f(); if (!p.pass) return { name: m.name, id: p.id }; }
    return { name: m.name, id: null };
  });
  return { of: by.length, caught: by.filter((x) => x.id).length, missed: by.filter((x) => !x.id).map((x) => x.name), by };
}
