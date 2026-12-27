import type { Forecaster, Params } from './model';
import { rangeOf, World } from './world';

/** Cách đoán đơn giản để so: trung bình 14 phiên gần nhất. Cùng cách tính với ADR 14 ở trang Biến động, chỉ khác là phiên cắt theo 17:00 New York. */
export function adr14(w: World, i: number): number {
  let s = 0;
  for (let k = i - 14; k < i; k++) s += w[k].bar!.high - w[k].bar!.low;
  return (100 * s) / 14 / w[i - 1].bar!.close;
}

/** Bình phương tối thiểu, giải bằng phép khử Gauss */
export function ols(x: number[][], y: number[]): Params {
  const n = x[0].length, a = Array.from({ length: n }, () => new Array<number>(n + 1).fill(0));
  x.forEach((row, k) => { for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) a[i][j] += row[i] * row[j]; a[i][n] += row[i] * y[k]; } });
  for (let i = 0; i < n; i++) {
    let top = i;
    for (let k = i + 1; k < n; k++) if (Math.abs(a[k][i]) > Math.abs(a[top][i])) top = k;
    [a[i], a[top]] = [a[top], a[i]];
    if (Math.abs(a[i][i]) < 1e-12) throw new Error('Số liệu không đủ để học');
    for (let k = 0; k < n; k++) if (k !== i) { const f = a[k][i] / a[i][i]; for (let j = i; j <= n; j++) a[k][j] -= f * a[i][j]; }
  }
  return a.map((r, i) => r[n] / r[i]);
}

/** Những con số mô hình nhìn vào trước khi phiên thứ i bắt đầu */
type Look = (w: World, i: number) => number[];
const avg = (a: number[], n: number) => { let s = 0; for (let k = 0; k < n; k++) s += a[k]; return s / n; };
/** Phiên trước, trung bình 5 phiên và trung bình 22 phiên. a xếp phiên mới nhất trước. */
const threeSpans = (a: number[]) => { if (a.length < 22) throw new Error('Chưa đủ 22 phiên để nhìn lại'); return [1, a[0], avg(a, 5), avg(a, 22)]; };

const plainLook: Look = (w, i) => { const a: number[] = []; for (let k = i - 1; k > 0 && a.length < 22; k--) a.push(Math.log(rangeOf(w, k))); return threeSpans(a); };
const steadyLook: Look = (w, i) => {
  const a: number[] = [];
  for (let k = i - 1; k >= 0 && a.length < 22; k--) if (!w[k].half && w[k].rv) a.push(Math.log(w[k].rv!)); // phiên nghỉ sớm hẹp vì ít giờ chứ không phải vì thị trường êm
  return [...threeSpans(a), w[i].half ? 1 : 0];
};

/**
 * Học trên logarit của biên độ, nên con số đoán ra là mức giữa: một nửa số phiên đi rộng hơn, một nửa hẹp hơn. Vài phiên có tin sốc rộng
 * gấp năm lần ngày thường cũng không kéo lệch cả công thức.
 */
const learner = (look: Look): Pick<Forecaster, 'fit' | 'predict'> => ({
  fit: (w, rows) => ols(rows.map((i) => look(w, i)), rows.map((i) => Math.log(rangeOf(w, i)))),
  predict: (w, i, p) => Math.exp(look(w, i).reduce((s, x, k) => s + x * p[k], 0)),
});

export const rangeV1: Forecaster = {
  kind: 'DU_BAO', id: 'bien-do', version: '1', name: 'Biên độ phiên', how: 'Nhìn biên độ phiên trước, trung bình 5 phiên và trung bình 22 phiên.', tried: 1, born: '2026-12-28',
  params: [0.030374054858586675, -0.022420647008253854, 0.4382551455252586, 0.40612350751819537], ...learner(plainLook),
};
export const rangeV2: Forecaster = {
  kind: 'DU_BAO', id: 'bien-do', version: '2', name: 'Biên độ phiên', how: 'Nhìn phiên trước, 5 phiên và 22 phiên gần nhất, nhưng đo độ biến động bằng nến 15 phút, bỏ qua các phiên nghỉ sớm và biết trước hôm nào là lễ Mỹ.', tried: 34, born: '2026-12-28',
  params: [0.40720756891174187, 0.10498810726409298, 0.43476874478281974, 0.3107198602063148, -0.5091879232426639], ...learner(steadyLook),
};
