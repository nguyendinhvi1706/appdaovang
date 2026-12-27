import { createHash } from 'crypto';
import { SelfTest, selfTest } from './cheats';
import { betterBy, Edge } from './metrics';
import { MODELS } from './registry';
import { STEPS } from './probes';
import { ForecastScore, Score, score, WARM } from './score';
import { split, Split } from './split';
import { dateOf, Raw, rng, worldFrom } from './world';

/** So với các bản trước của cùng mô hình, trên đúng những phiên của tập xác thực và tập kiểm thử */
export type Against = { version: string; valid: Edge; test: Edge };
export type Scored = Score & { against: Against[]; print: string };
export type Evaluation = { data: { hash: string; from: string; to: string; sessions: number }; self: SelfTest; scores: Scored[] };
export type EvalInput = Raw & { to: number; splits: Split[] };

function against(mine: ForecastScore, old: ForecastScore, splits: Split[]): Against {
  const of = (set: string, seed: number) => { const a = old.rows.filter((r) => r[1] === set), b = mine.rows.filter((r) => r[1] === set); return betterBy(a.map((r) => r[4] as number), b.map((r) => r[4] as number), b.map((r) => r[2] as number), rng(seed)); };
  return { version: old.version, valid: of(splits[1].id, 21), test: of(splits[2].id, 22) };
}

/** Chấm mọi mô hình trong một lượt, trên cùng một bộ dữ liệu. Chạy ở luồng riêng. */
export function evaluateAll(p: EvalInput, tick: (done: number, total: number) => void): Evaluation {
  const total = 2 + MODELS.reduce((s, m) => s + STEPS[m.kind], 0);
  let n = 0;
  const step = () => tick(++n, total), { world: w, hash } = worldFrom(p, p.to);
  step();
  const sets = split(w, WARM.DU_BAO, p.splits), self = selfTest(w, [...sets.hoc, ...sets['xac-thuc']], sets['kiem-thu'], WARM), done: Scored[] = [];
  step();
  for (const m of MODELS) {
    const s = score(m, w, p.splits, step), older = done.filter((x): x is Scored & ForecastScore => x.id === m.id && x.kind === 'DU_BAO');
    // Dấu của kết quả: chấm lại mà ra cùng dấu thì chắc chắn không lệch một con số nào
    done.push({ ...s, against: s.kind === 'DU_BAO' ? older.map((o) => against(s, o, p.splits)) : [], print: createHash('sha256').update(JSON.stringify(s)).digest('hex').slice(0, 16) });
  }
  return { data: { hash, from: dateOf(w[0].day), to: dateOf(w[w.length - 1].day), sessions: w.length }, self: { of: self.of, caught: self.caught, missed: self.missed }, scores: done };
}
