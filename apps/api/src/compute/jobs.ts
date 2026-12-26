import { runSetupBacktest, runThesisBacktest } from '../ai/thesis-backtest';
import { BacktestConfig, runBacktest, Tick } from '../backtest/backtest.engine';
import type { SeriesPoint } from '../market/macro.service';
import { Packed, unpack } from './pack';

type ThesisInput = { h1: Packed; h4: Packed; d1: Packed; y2: SeriesPoint[]; real10: SeriesPoint[]; dxy: SeriesPoint[] };
const thesis = (p: ThesisInput, onProgress: Tick) => ({ ...p, h1: unpack(p.h1), h4: unpack(p.h4), d1: unpack(p.d1), onProgress });

/** Những phép tính nặng, chạy ở luồng riêng. Chỉ nhận số liệu, không được đụng tới database hay mạng. */
export const JOBS = {
  backtest: (p: { candles: Packed; cfg: BacktestConfig }, tick: Tick) => runBacktest(unpack(p.candles), p.cfg, tick),
  thesis: (p: ThesisInput, tick: Tick) => runThesisBacktest(thesis(p, tick)),
  setups: (p: ThesisInput, tick: Tick) => runSetupBacktest(thesis(p, tick)),
};
export type Kind = keyof typeof JOBS;
export type Input<K extends Kind> = Parameters<(typeof JOBS)[K]>[0];
export type Output<K extends Kind> = ReturnType<(typeof JOBS)[K]>;
