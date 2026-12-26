import { atrLast, emaLast, rsiLast } from '../data/indicators';
import type { Candle } from '../market/market.service';

/** Giá trị mới nhất của từng chỉ báo, đã làm tròn để đưa vào câu chữ. Công thức nằm ở data/indicators.ts. */
export type { Candle };
export { detectCyclicalExtremes, fisherTransform, swingLevels } from '../data/indicators';

const to = (x: number | null, digits: number) => (x == null ? null : +x.toFixed(digits));
export const ema = (values: number[], period: number) => to(emaLast(values, period), 4);
export const rsi = (closes: number[], period = 14) => to(rsiLast(closes, period), 1);
export const atr = (candles: Candle[], period = 14) => to(atrLast(candles, period), 4);
