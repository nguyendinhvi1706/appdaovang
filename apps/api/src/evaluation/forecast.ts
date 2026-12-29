import { currentOrNext, dayText, holiday, lastClosed } from '../data/calendar';
import { errors, mean } from './metrics';
import { Brake, brake } from './brake';
import { ACTIVE, MODELS } from './registry';
import type { Forecaster } from './model';
import { adr14 } from './range';
import { dayNo, rangeOf, World } from './world';

/** Biên độ của một phiên, tính bằng USD. real: thực tế đi bao nhiêu. adr: con số ADR 14 đã đoán. */
export type Day = { date: string; real: number; guess: number; adr: number };
export type Forecast = {
  model: string; version: string;
  date: string; open: number; close: number; running: boolean; holiday: string | null;
  /** Giá đóng phiên trước, mốc để đổi phần trăm ra USD */
  prev: number;
  usd: number; low: number; high: number; adr: number;
  /** Phiên đang chạy đã đi bao nhiêu USD */
  done: number | null;
  why: string;
  /** Phiên vừa đóng chưa đủ nến nên con số này còn có thể đổi */
  waiting: boolean;
  recent: Day[];
};
/** Điểm chạy thật: chỉ tính các phiên diễn ra sau khi mô hình đã đóng băng */
export type Live = { from: string; n: number; mine: number | null; adr: number | null; by: { version: string; mae: number }[]; brake: Brake };

const SHOWN = 30, r2 = (x: number) => Math.round(x * 100) / 100;
const forecasters = () => MODELS.filter((m): m is Forecaster => m.kind === 'DU_BAO' && m.id === ACTIVE.id);

/** Mô hình nhìn gì mà ra con số đó, nói thành lời */
function because(w: World, i: number): string {
  const calm = w.slice(0, i).filter((s) => !s.half && s.rv).slice(-22).map((s) => s.rv!), off = holiday(w[i].day), near = mean(calm.slice(-5)) / mean(calm);
  const pace = near < 0.87 ? 'Năm phiên gần đây giá êm hơn hẳn mức của cả tháng.' : near > 1.15 ? 'Năm phiên gần đây giá động mạnh hơn mức của cả tháng.' : 'Mấy phiên gần đây giá động ngang mức của cả tháng.';
  return `${off ? `Thị trường nghỉ sớm vì ${off.name}, những phiên như vậy thường đi hẹp. ` : ''}${pace}`;
}

/** w: các phiên đã đóng. Trả dự báo cho phiên đang chạy hoặc sắp mở. */
export function forecastOf(closed: World, now: number, live: { high: number; low: number; day: number } | null): Forecast | null {
  if (closed.length < 45) return null;
  const s = currentOrNext(now), i = closed.length, w: World = [...closed, { day: s.day, half: !!holiday(s.day), bar: null, rv: null, us: [], step: 0 }];
  const prev = closed[i - 1].bar!.close, usd = (pct: number) => r2((pct * prev) / 100), guess = usd(ACTIVE.predict(w, i, ACTIVE.params)), adr = usd(adr14(w, i));
  const recent: Day[] = [];
  for (let k = Math.max(40, i - SHOWN); k < i; k++) { const p = closed[k - 1].bar!.close / 100; recent.push({ date: dayText(closed[k].day), real: r2(rangeOf(closed, k) * p), guess: r2(ACTIVE.predict(closed, k, ACTIVE.params) * p), adr: r2(adr14(closed, k) * p) }); }
  return {
    model: ACTIVE.name, version: ACTIVE.version, date: dayText(s.day), open: s.open, close: s.close, running: now >= s.open, holiday: holiday(s.day)?.name ?? null,
    prev, usd: guess, low: r2(guess * BAND[0]), high: r2(guess * BAND[1]), adr, done: live && live.day === s.day ? r2(live.high - live.low) : null,
    why: because(w, i), waiting: closed[i - 1].day !== lastClosed(now).day, recent,
  };
}
/** Tám trên mười phiên rơi vào khoảng này, nhân với con số đoán. Đo ở tập học và tập xác thực. */
export const BAND: [number, number] = [0.6079, 1.718];

/** Chấm các phiên sau ngày mô hình ra đời. Đây là bài thi sạch nhất, vì lúc viết công thức thì chưa ai biết các phiên này. */
export function liveOf(closed: World): Live {
  const from = ACTIVE.born, a = dayNo(from), rows = closed.flatMap((s, i) => (s.day >= a && i >= 40 ? [i] : []));
  if (!rows.length) return { from, n: 0, mine: null, adr: null, by: [], brake: brake([]) };
  const real = rows.map((i) => rangeOf(closed, i)), mae = (g: number[]) => errors(g, real).mae;
  const by = forecasters().map((m) => ({ version: m.version, mae: mae(rows.map((i) => m.predict(closed, i, m.params))) }));
  return { from, n: rows.length, mine: by.find((x) => x.version === ACTIVE.version)!.mae, adr: mae(rows.map((i) => adr14(closed, i))), by, brake: brake(rows.map((i, k) => { const a = adr14(closed, i); return (Math.abs(a - real[k]) - Math.abs(ACTIVE.predict(closed, i, ACTIVE.params) - real[k])) / a; })) };
}
