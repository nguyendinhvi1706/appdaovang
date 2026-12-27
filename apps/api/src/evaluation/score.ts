import { betterBy, Edge, Errors, errors, luck, Trading, trading } from './metrics';
import type { Forecaster, Model, Params, Rule } from './model';
import { cutForecaster, cutRule, flipRule, Probe, shuffleForecaster, tooGood } from './probes';
import { adr14 } from './range';
import { anyBreak, overAt } from './rules';
import { split, Split, SplitId, SPLITS } from './split';
import { dateOf, rangeOf, rng, World } from './world';

/** Mô hình nào cũng bắt đầu từ cùng một phiên, để so với nhau trên đúng những ngày giống nhau. Luật phiên Mỹ cần 101 phiên để biết xu hướng. */
export const WARM = { DU_BAO: 40, LUAT: 101 };

export type Part<M> = { id: SplitId; name: string; from: string; to: string; mine: M; base: M };
export type Year<M> = { y: number; mine: M; base: M };
/** Một dòng cho mỗi phiên. Dự báo: ngày, tập, biên độ thật, cách đơn giản, mô hình. Luật: ngày, tập, chiều, giá vào, cắt lỗ, giá ra, lý do, R. */
export type Row = (number | string | null)[];
type Common = { id: string; version: string; probes: Probe[]; edge: Edge; rows: Row[] };
export type ForecastScore = Common & { kind: 'DU_BAO'; parts: Part<Errors>[]; years: Year<Errors>[]; params: Params; /** Hệ số ghi cứng trong code có đúng là hệ số học ra không */ frozen: boolean; /** Khoảng mà 8 trên 10 phiên rơi vào, nhân với con số đoán */ band: [number, number]; cover: number; /** Trong 100 phiên của tập kiểm thử, mấy phiên mô hình đoán sát hơn cách đơn giản */ closer: number };
export type RuleScore = Common & { kind: 'LUAT'; parts: Part<Trading>[]; years: Year<Trading>[]; all: { mine: Trading; base: Trading }; curve: number[] };
export type Score = ForecastScore | RuleScore;

const yearOf = (w: World, i: number) => +dateOf(w[i].day).slice(0, 4);
const span = (w: World, rows: number[]) => ({ from: dateOf(w[rows[0]].day), to: dateOf(w[rows[rows.length - 1]].day) });

function scoreForecaster(m: Forecaster, w: World, splits: Split[], tick: () => void): ForecastScore {
  const sets = split(w, WARM.DU_BAO, splits), learnt = sets.hoc, all = [...sets.hoc, ...sets['xac-thuc']], test = sets['kiem-thu'];
  if (learnt.length < 200 || !test.length) throw new Error('Kho nến chưa đủ dài để chấm');
  // Chấm tập xác thực thì chỉ được học ở tập học. Chấm tập kiểm thử thì học cả hai tập trước đó, như lúc đem ra chạy thật.
  const first = m.fit(w, learnt), final = m.fit(w, all), guess = new Map<number, number>();
  for (const i of learnt) guess.set(i, m.predict(w, i, first));
  for (const i of sets['xac-thuc']) guess.set(i, m.predict(w, i, first));
  for (const i of test) guess.set(i, m.predict(w, i, final));
  const of = (rows: number[]) => { const real = rows.map((i) => rangeOf(w, i)); return { mine: errors(rows.map((i) => guess.get(i)!), real), base: errors(rows.map((i) => adr14(w, i)), real) }; };
  const real = test.map((i) => rangeOf(w, i)), edge = betterBy(test.map((i) => adr14(w, i)), test.map((i) => guess.get(i)!), real, rng(7));
  const rest = all.map((i) => Math.log(rangeOf(w, i) / m.predict(w, i, final))).sort((a, b) => a - b), band: [number, number] = [Math.exp(rest[Math.floor(rest.length * 0.1)]), Math.exp(rest[Math.floor(rest.length * 0.9)])];
  const rows = [...all, ...test], years = [...new Set(rows.map((i) => yearOf(w, i)))].map((y) => ({ y, ...of(rows.filter((i) => yearOf(w, i) === y)) })), id = new Map(splits.flatMap((s) => sets[s.id].map((i) => [i, s.id] as const)));
  const probes = [cutForecaster(m, w, all, WARM.DU_BAO), shuffleForecaster(m, w, all, test, tick), tooGood('DU_BAO', edge.gain)];
  return {
    kind: 'DU_BAO', id: m.id, version: m.version, probes, edge, years, params: final, band,
    frozen: final.length === m.params.length && final.every((x, k) => Math.abs(x - m.params[k]) < 1e-6),
    parts: splits.map((s) => ({ id: s.id, name: s.name, ...span(w, sets[s.id]), ...of(sets[s.id]) })),
    cover: Math.round((100 * test.filter((i, k) => real[k] >= guess.get(i)! * band[0] && real[k] <= guess.get(i)! * band[1]).length) / test.length),
    closer: Math.round((100 * test.filter((i, k) => Math.abs(guess.get(i)! - real[k]) < Math.abs(adr14(w, i) - real[k])).length) / test.length),
    rows: rows.map((i) => [w[i].day, id.get(i)!, +rangeOf(w, i).toFixed(4), +adr14(w, i).toFixed(4), +guess.get(i)!.toFixed(4)]),
  };
}

function scoreRule(m: Rule, w: World, splits: Split[], tick: () => void): RuleScore {
  const sets = split(w, WARM.LUAT, splits), every = w.map((_, i) => i).slice(WARM.LUAT), id = new Map(splits.flatMap((s) => sets[s.id].map((i) => [i, s.id] as const)));
  if (!sets['kiem-thu'].length) throw new Error('Kho nến chưa đủ dài để chấm');
  const mine = new Map(every.map((i) => [i, m.play(w, i, overAt(w, i))])), base = new Map(every.map((i) => [i, anyBreak(w, i, overAt(w, i))])), rs = (x: typeof mine, rows: number[]) => rows.flatMap((i) => x.get(i)!.r ?? []);
  tick();
  const of = (rows: number[]) => ({ mine: trading(rs(mine, rows)), base: trading(rs(base, rows)) }), all = of(every), years = [...new Set(every.map((i) => yearOf(w, i)))].map((y) => ({ y, ...of(every.filter((i) => yearOf(w, i) === y)) }));
  const month = (i: number) => dateOf(w[i].day).slice(0, 7), months = [...new Set(every.map(month))], got = new Map<string, number>();
  for (const i of every) got.set(month(i), (got.get(month(i)) ?? 0) + (mine.get(i)!.r ?? 0));
  let s = 0;
  return {
    kind: 'LUAT', id: m.id, version: m.version, all, years,
    edge: { gain: all.mine.avg, low: +(all.mine.avg - 1.96 * (all.mine.avg / all.mine.t || 0)).toFixed(4), high: +(all.mine.avg + 1.96 * (all.mine.avg / all.mine.t || 0)).toFixed(4), p: luck(all.mine.t) },
    probes: [cutRule(m, w, WARM.LUAT), flipRule(m, w, WARM.LUAT, tick), tooGood('LUAT', all.mine.t)],
    parts: splits.map((x) => ({ id: x.id, name: x.name, ...span(w, sets[x.id]), ...of(sets[x.id]) })),
    curve: months.map((k) => +(s += got.get(k)!).toFixed(1)),
    rows: every.flatMap((i): Row[] => { const p = mine.get(i)!; return p.r == null ? [] : [[w[i].day, id.get(i) ?? null, p.side, +p.fill!.price.toFixed(2), +p.sl!.toFixed(2), +p.exit!.price.toFixed(2), p.exit!.why, +p.r.toFixed(4)]]; }),
  };
}

export function score(m: Model, w: World, splits: Split[] = SPLITS, tick: () => void = () => {}): Score {
  return m.kind === 'DU_BAO' ? scoreForecaster(m, w, splits, tick) : scoreRule(m, w, splits, tick);
}
