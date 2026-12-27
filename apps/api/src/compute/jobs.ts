import { runSetupBacktest, runThesisBacktest } from '../ai/thesis-backtest';
import { BacktestConfig, runBacktest, Tick } from '../backtest/backtest.engine';
import { Block, decode, Stored } from '../data/block';
import { group, Tf } from '../data/frames';
import { readPart } from '../data/history';
import { evaluateAll } from '../evaluation/evaluate';
import type { SeriesPoint } from '../market/macro.service';
import type { Candle } from '../market/market.service';
import { Packed, unpack } from './pack';

/** Nến cho backtest: đã mở sẵn, hoặc khối nén lấy từ kho. Khối được mở ở đây để luồng chính không khựng vì hàng trăm nghìn nến. */
type Bars = { candles: Packed } | { blocks: Block[]; tf: Stored; interval: Tf; maxBars: number };
function barsOf(p: Bars): Candle[] {
  if ('candles' in p) return unpack(p.candles);
  // Mở tới đâu bỏ khối tới đó, vì 14 năm nến M5 là hơn 400.000 nến mà cả máy chủ chỉ có 512 MB
  let c: Candle[] = [];
  for (let b = p.blocks.shift(); b; b = p.blocks.shift()) for (const x of decode(b, p.tf)) c.push(x);
  if (p.tf !== p.interval) c = group(c, p.interval);
  if (c.length > p.maxBars) c.splice(0, c.length - p.maxBars);
  return c;
}

type ThesisInput = { h1: Packed; h4: Packed; d1: Packed; y2: SeriesPoint[]; real10: SeriesPoint[]; dxy: SeriesPoint[] };
const thesis = (p: ThesisInput, onProgress: Tick) => ({ ...p, h1: unpack(p.h1), h4: unpack(p.h4), d1: unpack(p.d1), onProgress });

/** Những phép tính nặng, chạy ở luồng riêng. Chỉ nhận số liệu, không được đụng tới database hay mạng. */
export const JOBS = {
  /** Trả thêm thông tin về dãy nến đã dùng, và đoạn cuối để vẽ biểu đồ */
  backtest: (p: Bars & { cfg: BacktestConfig }, tick: Tick) => {
    const c = barsOf(p), last = c[c.length - 1];
    return { ...runBacktest(c, p.cfg, tick), data: { count: c.length, from: c[0].time, to: last.time, price: last.close, tail: c.slice(-3000) } };
  },
  thesis: (p: ThesisInput, tick: Tick) => runThesisBacktest(thesis(p, tick)),
  setups: (p: ThesisInput, tick: Tick) => runSetupBacktest(thesis(p, tick)),
  history: readPart,
  evaluate: evaluateAll,
};
export type Kind = keyof typeof JOBS;
export type Input<K extends Kind> = Parameters<(typeof JOBS)[K]>[0];
export type Output<K extends Kind> = Awaited<ReturnType<(typeof JOBS)[K]>>;
