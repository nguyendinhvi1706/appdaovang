/** Cổng của Giai đoạn 1: cố tình xoá, nhân đôi và làm sai 100 nến thì bộ dò phải bắt đủ 100, không báo nhầm nến nào */
import { DAY, dayStart, isOpen, session } from '../apps/api/src/data/calendar';
import { Code, compare, inspect, lateBy } from '../apps/api/src/data/quality';
import { dayProblem } from '../apps/api/src/data/view';
import { Candle, rng, walk } from './walk';
const ok = (c: boolean, m: string) => { console.log(c ? 'ok -' : 'FAIL -', m); if (!c) process.exitCode = 1; };
const at = (iso: string) => Date.parse(`${iso}Z`) / 1000, sum = (r: ReturnType<typeof inspect>, code: Code) => r.flaws.filter((f) => f.code === code).reduce((s, f) => s + f.n, 0);
const START = at('2026-08-03T00:00:00'), all = (['open', 'high', 'low', 'close'] as const);

/** 34 nến bị xoá, 33 nến gửi hai lần, 33 nến sai số theo mười kiểu hay gặp ngoài đời */
function sabotage(src: Candle[], seed: number) {
  const r = rng(seed), picks = new Set<number>(), want = new Map<number, Code[]>(), out: Candle[] = [];
  while (picks.size < 100) picks.add(6 + Math.floor(r() * (src.length - 12)));
  const ids = [...picks], job = new Map(ids.map((i, k) => [i, k]));
  src.forEach((x, i) => {
    const k = job.get(i);
    if (k === undefined) return void out.push(x);
    if (k < 34) return void want.set(x.time, ['THIEU']);
    if (k < 67) { want.set(x.time, ['TRUNG']); return void out.push(x, { ...x }); }
    const c = { ...x }, p = 0.02 + r() * 0.05, scale = (z: number) => all.forEach((f) => { c[f] *= z; });
    [() => scale(1 + p), () => scale(1 - p), () => { c.high *= 1 + p; }, () => { c.low *= 1 - p; }, () => scale(10), () => scale(0.1),
      () => { [c.high, c.low] = [c.low - 0.01, c.high]; }, () => { c.low = 0; }, () => { c.close = NaN; }, () => { c.close = c.high * (1 + p); }][k % 10]();
    want.set(x.time, ['HONG', 'DANG_NGO']);
    out.push(c);
  });
  return { out, want };
}

for (const [tf, step] of [['5m', 300], ['15m', 900]] as const) {
  let caught = 0, wrong = 0, clean = true, blank = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const src = walk(6000, step, seed, { start: START, open: isOpen, vol: 3 + (seed % 7) }), to = src[src.length - 1].time + step, base = inspect(src, tf, src[0].time, to);
    if (base.flaws.length || base.score !== 100 || base.clean.length !== 6000) clean = false;
    const { out, want } = sabotage(src, seed), r = inspect(out, tf, src[0].time, to), found = new Map<number, Set<Code>>();
    for (const f of r.flaws) for (let i = 0; i < f.n; i++) found.set(f.t + i * step, (found.get(f.t + i * step) ?? new Set()).add(f.code));
    for (const [t, codes] of want) if (codes.some((c) => found.get(t)?.has(c))) caught++;
    for (const t of found.keys()) if (!want.has(t)) wrong++;
    const real = new Map(src.map((c) => [c.time, c]));
    if (r.clean.some((c) => all.some((f) => !(Math.abs(c[f] / real.get(c.time)![f] - 1) < 0.08)))) blank++; // số chia mười, nhân mười, số 0 và NaN đều phải bị bỏ
  }
  ok(clean, `${tf}: 30 chuỗi 6.000 nến sạch, không báo nhầm một nến nào`);
  ok(caught === 3000 && wrong === 0, `${tf}: phá 100 nến, làm 30 lần, bắt ${caught}/3000, báo nhầm ${wrong}`);
  ok(!blank, `${tf}: không số rác nào lọt vào phần được ghi vào kho`);
}

const src = walk(2000, 300, 5, { start: START, open: isOpen }), end = src[1999].time + 300, look = (c: Candle[], to = end) => inspect(c, '5m', src[0].time, to);
const run = look(src.map((c, i) => (i >= 900 && i < 906 ? { ...c, open: c.open + 60, high: c.high + 60, low: c.low + 60, close: c.close + 60 } : c)));
ok(run.flaws.length === 6 && run.flaws.every((f, i) => f.t === src[900 + i].time && f.code === 'HONG') && run.clean.length === 1994, 'sáu nến liền nhau cùng lệch: bắt trọn cả cụm');
const frozen = look(src.map((c, i) => (i >= 500 && i < 512 ? { ...src[500], time: c.time } : c)));
ok(sum(frozen, 'DUNG_GIA') === 12 && frozen.clean.length === 1988, 'nguồn treo gửi mãi một giá suốt một giờ: bắt được, không ghi vào kho');
const hole = look([...src.slice(0, 700), ...src.slice(750)]);
ok(hole.flaws.length === 1 && hole.flaws[0].n === 50 && hole.missing === 50 && hole.score === 97.5, 'mất 50 nến liền nhau: báo thành một chỗ hổng');
const mixed = look([...src.slice(0, 40), src[60], ...src.slice(40, 60), ...src.slice(61)]);
ok(sum(mixed, 'SAI_THU_TU') > 0 && mixed.missing === 0 && mixed.clean.every((c, i) => !i || c.time > mixed.clean[i - 1].time), 'nến gửi lộn xộn: báo lỗi, vẫn xếp lại được');
ok(sum(look(src.map((c, i) => (i === 100 ? { ...c, time: c.time + 60 } : c))), 'LECH_GIO') === 1, 'nến lệch khỏi mốc 5 phút');

// Twelve Data lấp nến giả lúc thị trường nghỉ, đó không phải lỗi
const pad: Candle[] = [], fri = at('2026-08-07T21:00:00');
for (let t = fri; t < fri + 49 * 3600; t += 300) pad.push({ time: t, open: 3600.12345, high: 3600.2, low: 3600, close: 3600.1 });
const wk = look([...src, ...pad].sort((a, b) => a.time - b.time));
ok(!wk.flaws.length && wk.filler === pad.length && wk.score === 100, `bỏ ${pad.length} nến lấp cuối tuần mà không coi là lỗi`);
const xmas = session(at('2026-12-24T00:00:00') / DAY)!, eve = walk(400, 300, 6, { start: xmas.open, end: xmas.must + 2 * 3600, open: isOpen }), last = eve[eve.length - 1];
const noel = inspect([...eve, ...Array.from({ length: 40 }, (_, i) => ({ time: last.time + 300 * (i + 1), open: 3650, high: 3650.1, low: 3649.9, close: 3650 }))], '5m', xmas.open, xmas.close);
ok(!noel.flaws.length && noel.filler === 40 && noel.score === 100, 'chiều 24/12 nghỉ sớm: không báo thiếu, nến lấp bị bỏ');

ok(lateBy(at('2026-08-05T14:00:00'), 300, at('2026-08-05T14:03:00')) === 0 && lateBy(at('2026-08-05T14:00:00'), 300, at('2026-08-05T14:45:00')) === 2400, 'nguồn trễ 40 phút giữa phiên');
ok(lateBy(at('2026-08-07T20:55:00'), 300, at('2026-08-08T12:00:00')) === 0 && lateBy(at('2026-08-07T18:55:00'), 300, at('2026-08-08T12:00:00')) === 7200, 'cuối tuần không coi là trễ, trừ khi thiếu đoạn cuối phiên');
const two = compare(src, src.map((c, i) => ({ ...c, close: c.close * (i % 100 ? 1.0001 : 1.01) })));
ok(two.n === 2000 && Math.abs(two.median - 0.01) < 0.001 && two.far === 20, 'so hai nguồn: lệch trung vị 0,01%, 20 nến lệch xa');

const day = at('2026-08-05T00:00:00') / DAY, s0 = session(day)!;
const text = dayProblem(day, [{ code: 'THIEU', t: s0.open + 3600, n: 14 }, { code: 'THIEU', t: s0.open + 9000, n: 1 }, { code: 'DANG_NGO', t: at('2026-08-05T13:30:00'), n: 1 }, { code: 'THIEU', t: dayStart(day + 1) + 7200, n: 9 }]);
ok(text?.text === 'Ngày 5/8: thiếu 15 nến 5 phút, dài nhất từ 06:00 đến 07:10; 1 nến có giá đáng ngờ lúc 20:30, vẫn giữ lại.' && text.level === 'CANH_BAO', `câu báo của một ngày: ${text?.text}`);
ok(dayProblem(day, [{ code: 'THIEU', t: s0.open, n: 2 }]) === null, 'thiếu một hai nến thì không làm phiền');
