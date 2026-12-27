/** Bộ chấm mô hình: chia ba tập, thước đo, phép dò rò rỉ, dự báo và file CSV. Tám mô hình gian lận phải bị bắt đủ tám. */
import { toBlocks } from '../apps/api/src/data/block';
import { currentOrNext, dayOf, dayStart, dayText, holiday, isOpen, session } from '../apps/api/src/data/calendar';
import { group } from '../apps/api/src/data/frames';
import { replayDay, trendOf, utcOf } from '../apps/api/src/daily/us-open';
import { cheats, selfTest } from '../apps/api/src/evaluation/cheats';
import { forecastCsv, ruleCsv } from '../apps/api/src/evaluation/csv';
import { evaluateAll } from '../apps/api/src/evaluation/evaluate';
import { BAND, forecastOf, liveOf } from '../apps/api/src/evaluation/forecast';
import { judge } from '../apps/api/src/evaluation/judge';
import { betterBy, errors, luck, quantile, trading } from '../apps/api/src/evaluation/metrics';
import { Forecaster, keyOf, Rule } from '../apps/api/src/evaluation/model';
import { cutForecaster, cutRule, flipRule, shuffleForecaster, tooGood } from '../apps/api/src/evaluation/probes';
import { adr14, ols, rangeV1, rangeV2 } from '../apps/api/src/evaluation/range';
import { ACTIVE, MODELS, PEEKED, printOf, toyWorld } from '../apps/api/src/evaluation/registry';
import { anyBreak, overAt, usOpen } from '../apps/api/src/evaluation/rules';
import { ForecastScore, RuleScore, score, WARM } from '../apps/api/src/evaluation/score';
import { GAP, Split, split, SPLITS } from '../apps/api/src/evaluation/split';
import { cutAt, DATA_TO, dateOf, dayNo, dirtyFrom, flips, garbage, rangeOf, rng, shuffled, World, worldFrom } from '../apps/api/src/evaluation/world';
import { walk } from './walk';
const ok = (c: boolean, m: string) => { console.log(c ? 'ok -' : 'FAIL -', m); if (!c) process.exitCode = 1; };
const near = (a: number, b: number, e = 1e-9) => Math.abs(a - b) <= e;
const str = (x: unknown) => JSON.stringify(x);
const dies = (f: () => unknown) => { try { f(); return false; } catch { return true; } };

// ---------- Chia tập ----------
const days: World = [];
for (let d = dayNo('2012-05-15'); d <= dayNo('2026-12-03'); d++) if (session(d)) days.push({ day: d, half: !!holiday(d), bar: null, rv: null, us: [], step: 0 });
{
  const s = split(days, 40), [a, b, c] = [s.hoc, s['xac-thuc'], s['kiem-thu']];
  ok(str(SPLITS.map((x) => [x.id, x.from, x.to])) === str([['hoc', '2012-05-15', '2019-12-31'], ['xac-thuc', '2020-01-01', '2022-12-31'], ['kiem-thu', '2023-01-01', '2026-12-03']]) && dateOf(dayOf(DATA_TO - 1)) === '2026-12-03', 'mốc chia ba tập và ngày dừng của dữ liệu không được đổi, đổi là thành đề thi khác');
  ok(a[0] === 40 && c[c.length - 1] === days.length - 1 && b[0] - a[a.length - 1] === GAP + 1 && c[0] - b[b.length - 1] === GAP + 1, `giữa hai tập có đúng ${GAP} phiên bỏ trống (${a.length}, ${b.length}, ${c.length} phiên)`);
  ok(dateOf(days[b[0]].day) === '2020-01-02' && dateOf(days[c[0]].day) === '2023-01-03' && new Set([...a, ...b, ...c]).size === a.length + b.length + c.length, 'ba tập theo đúng thứ tự thời gian, không phiên nào nằm ở hai tập');
  ok(GAP >= 22, 'khoảng trống dài ít nhất bằng số phiên mô hình nhìn lại');
}

// ---------- Thước đo, so với số tính tay ----------
{
  const e = errors([1, 2, 3], [2, 2, 5]), t = trading([1, -1, 2, -0.5, -0.5, 0]);
  ok(e.n === 3 && e.mae === 1 && e.rmse === 1.29099 && e.bias === -1, 'MAE, RMSE và độ lệch đúng như tính tay');
  ok(t.n === 6 && t.sum === 1 && t.avg === 0.1667 && t.pf === 1.5 && t.dd === 1 && t.win === 0.3333 && t.t === 0.36, `R, profit factor, sụt vốn, tỉ lệ thắng và t đúng như tính tay (${str(t)})`);
  ok(trading([]).n === 0 && trading([]).pf === null && trading([1, 1]).pf === null && trading([1, 1]).t === 0, 'không có lệnh, hay không có lệnh thua, thì không bịa ra profit factor');
  ok(near(quantile([4, 1, 3, 2], 0.5), 2.5) && quantile([5], 0.9) === 5, 'phân vị đúng');
  ok(near(luck(0), 0.5, 1e-6) && luck(9) === 1e-7 && near(luck(3.9), 4.81e-5, 2e-7) && near(luck(1.96), 0.025, 1e-4) && near(luck(-1.96), 0.975, 1e-4) && near(luck(2.3), 0.0107, 1e-4), 'xác suất may rủi suy từ t đúng với bảng phân phối chuẩn');
  const r = rng(1), real = Array.from({ length: 400 }, () => 1 + r()), a = real.map(() => 1.5), noise = real.map((x) => x + (r() - 0.5) * 2);
  const half = betterBy(real.map((x) => x + 2), real.map((x) => x - 1), real, rng(3)), none = betterBy(a, a, real, rng(3)), bad = betterBy(a, noise, real, rng(3));
  ok(half.gain === 50 && half.low === 50 && half.high === 50 && half.p === 0.0005, 'sai bằng một nửa thì hơn đúng 50%, và không bao giờ nói may rủi bằng 0');
  ok(none.gain === 0 && none.p === 1 && bad.gain < 0 && bad.p > 0.95 && bad.low < bad.gain && bad.gain < bad.high, 'giống hệt thì không hơn gì, kém hơn thì xác suất may rủi gần 1');
  ok(str(betterBy(a, noise, real, rng(3))) === str(bad), 'chấm lại ra đúng con số cũ');
  // Hơn kém đi thành từng đợt 20 phiên: bốc rời từng phiên thì khoảng tin cậy hẹp giả tạo, phải bốc cả cụm
  const zero = real.map(() => 0), runs = betterBy(real.map(() => 1), real.map((_, k) => (Math.floor(k / 20) % 2 ? 0.4 : 1.4)), zero, rng(5)), mixed = betterBy(real.map(() => 1), real.map((_, k) => (k % 2 ? 0.4 : 1.4)), zero, rng(5));
  ok(runs.gain === 10 && mixed.gain === 10 && runs.high - runs.low > 18 && mixed.high - mixed.low < 5, `phiên gần nhau giống nhau thì khoảng tin cậy phải rộng ra (${(runs.high - runs.low).toFixed(0)} so với ${(mixed.high - mixed.low).toFixed(0)})`);
  ok(near(ols([[1, 0], [1, 1], [1, 2], [1, 3]], [1, 3, 5, 7])[1], 2) && dies(() => ols([[1, 1], [1, 1]], [1, 2])), 'tìm hệ số đúng, số liệu không đủ thì báo lỗi');
}

// ---------- Dựng thị trường từ kho nến ----------
const from5 = Date.parse('2026-05-31T22:00:00Z') / 1000, to5 = Date.parse('2026-08-14T21:00:00Z') / 1000;
const gold = walk(Infinity, 300, 31, { start: Date.parse('2026-03-01T23:00:00Z') / 1000, end: to5 + 3 * 86400, open: isOpen, price: 4000, vol: 5, trend: 0.1 });
const raw = (c = gold) => ({ d1: toBlocks(group(c, '1d'), '1d'), m15: toBlocks(group(c, '15m'), '15m'), m5: toBlocks(c.filter((x) => x.time >= from5), '5m') });
{
  const { world: w, hash } = worldFrom(raw(), to5), by = new Map<number, typeof gold>();
  for (const c of gold) if (c.time < to5) { const d = dayOf(c.time); by.set(d, [...(by.get(d) ?? []), c]); }
  ok(w.length === by.size && w.every((s) => { const c = by.get(s.day)!; return s.bar!.high === Math.max(...c.map((x) => x.high)) && s.bar!.low === Math.min(...c.map((x) => x.low)) && s.bar!.close === c[c.length - 1].close; }), `mỗi phiên có đúng giá cao, thấp, đóng của phiên đó (${w.length} phiên)`);
  const s = w[30], m15 = group(by.get(s.day)!, '15m'); let v = 0, last = m15[0].open;
  for (const c of m15) { v += Math.log(c.close / last) ** 2; last = c.close; }
  ok(near(s.rv!, 100 * Math.sqrt(v), 1e-9) && near(rangeOf(w, 30), (100 * (s.bar!.high - s.bar!.low)) / w[29].bar!.close, 1e-12), 'độ biến động cộng từ nến 15 phút, biên độ tính theo giá đóng phiên trước');
  const coarse = w.filter((x) => dayStart(x.day) < from5 - 86400), fine = w.filter((x) => dayStart(x.day) >= from5);
  ok(coarse.length > 40 && fine.length > 40 && coarse.every((x) => x.step === 900) && fine.every((x) => x.step === 300) && w.every((x) => x.us.every((c, k) => (!k || c.time === x.us[k - 1].time + x.step) && c.time >= utcOf(dateOf(x.day), 570) && c.time <= utcOf(dateOf(x.day), 1020))), 'phiên Mỹ dùng nến 5 phút khi có, trước đó dùng nến 15 phút, chỉ lấy từ 09:30 tới 17:00');
  const more = worldFrom(raw(), to5 + 86400 * 3), other = gold.map((c, i) => (i === 5000 ? { ...c, close: c.close + 0.01 } : c));
  ok(worldFrom(raw(), to5).hash === hash && worldFrom(raw(gold.filter((c) => c.time < to5)), to5).hash === hash && more.hash !== hash && more.world.length === w.length + 1, 'nến sau mốc dừng không lọt vào và không làm đổi mã băm');
  ok(worldFrom(raw(other), to5).hash !== hash, 'sửa một nến thì mã băm khác ngay');
  const r = raw(); r.m15[0].data = r.m15[0].data.slice(0, 50);
  ok(dies(() => worldFrom(r, to5)), 'khối nến hỏng thì dừng, không chấm trên số rác');
  const flat = (c: (typeof gold)[number]) => ({ ...c, open: 4000, high: 4000, low: 4000, close: 4000 }), hole = raw(gold.filter((c) => dayOf(c.time) !== w[20].day).map((c) => (dayOf(c.time) === w[25].day ? flat(c) : c))); hole.d1 = raw().d1;
  const x = worldFrom(hole, to5).world;
  ok(x.length === w.length && x[20].rv === null && x[25].rv === null && x[20].us.length === 0 && x[21].rv === w[21].rv, 'phiên thiếu nến nhỏ hoặc nến đứng im thì để trống, không lẫn sang phiên khác');
}

// ---------- Thị trường giả ----------
const w = toyWorld(900), at = (i: number) => dateOf(w[i].day);
const splits: Split[] = [{ id: 'hoc', name: 'Học', from: at(0), to: at(449) }, { id: 'xac-thuc', name: 'Xác thực', from: at(450), to: at(649) }, { id: 'kiem-thu', name: 'Kiểm thử', from: at(650), to: at(899) }];
const sets = split(w, WARM.DU_BAO, splits), learn = [...sets.hoc, ...sets['xac-thuc']], test = sets['kiem-thu'];
{
  const cut = cutAt(w, 200, w[200].us[10].time), dirty = dirtyFrom(w, garbage(w, rng(1)), 200, rng(2), w[200].us[10].time);
  ok(cut.length === 201 && cut[200].bar === null && cut[200].rv === null && cut[200].us.length === 11 && cut[200].day === w[200].day && cut[199] === w[199], 'cắt tương lai: chỉ còn quá khứ, ngày của phiên đang xét và phần nến đã mở');
  ok(dirty.length === w.length && dirty[199] === w[199] && str(dirty[200].us.slice(0, 11)) === str(w[200].us.slice(0, 11)) && dirty.slice(201).every((s, k) => s.bar!.close !== w[201 + k].bar!.close) && dirty[200].us.slice(11).every((c, k) => c.high !== w[200].us[11 + k].high), 'thay tương lai bằng số bịa: quá khứ giữ nguyên, mọi thứ về sau đều khác');
  const x = shuffled(w, rng(9)), sorted = (y: World) => y.slice(1).map((_, k) => rangeOf(y, k + 1)).sort((a, b) => a - b);
  ok(sorted(x).every((v, k) => near(v, sorted(w)[k], 1e-9)) && x.filter((s, k) => k && near(rangeOf(x, k), rangeOf(w, k), 1e-12)).length < 20 && x.every((s, k) => s.day === w[k].day), 'xáo trộn: vẫn đúng ngần ấy biên độ, chỉ đổi chỗ');
  const f = [...flips(w, rng(9))], sizes = (y: World) => y[300].us.map((c) => Math.abs(Math.log(c.close / c.open)));
  ok(sizes(f).every((v, k) => near(v, sizes(w)[k], 1e-9)) && f.every((s) => s.us.every((c) => c.high >= Math.max(c.open, c.close) - 1e-9 && c.low <= Math.min(c.open, c.close) + 1e-9)) && f.every((s) => s.us.every((c) => c.high <= s.bar!.high + 1e-6 && c.low >= s.bar!.low - 1e-6)), 'tung đồng xu: nến nào cũng giữ nguyên độ dài, giá cao thấp của phiên vẫn bao hết các nến');
}

// ---------- Mô hình thật phải sạch, mô hình gian lận phải bị bắt ----------
{
  for (const m of [rangeV1, rangeV2]) ok(cutForecaster(m, w, learn, 40).pass && shuffleForecaster(m, w, learn, test).pass, `${keyOf(m)} qua được phép cắt tương lai và phép xáo trộn`);
  const a = cutRule(usOpen, w, 101), b = flipRule(usOpen, w, 101);
  ok(a.pass && b.pass && b.value < 0, `luật phiên Mỹ qua được phép cắt tương lai và phép tung đồng xu (${b.value}R mỗi lệnh)`);
  const self = selfTest(w, learn, test, WARM);
  ok(self.of === 8 && self.caught === 8 && !self.missed.length, `bắt đủ 8 trên 8 mô hình gian lận (${self.by.map((x) => x.id).join(', ')})`);
  ok(self.by.filter((x) => x.id === 'cat').length === 7 && self.by[4].id === 'kho-tin', 'bảy kẻ nhìn trộm lộ khi cắt tương lai, kẻ học thuộc đáp án lộ vì điểm đẹp khó tin');
  // Thử riêng từng phép dò, vì kẻ gian thường đã bị phép đầu tiên bắt nên các phép sau chưa có dịp chứng tỏ
  const peek = cheats(w)[0] as Forecaster, close = { ...usOpen, play: (x: World, i: number, now: number) => { const y = x[i].bar!, up = replayDay(x[i].us, dateOf(x[i].day), y.close > y.open ? 1 : -1, now); return { side: y.close > y.open ? 1 as const : -1 as const, entry: up.entry, sl: up.sl, fill: up.fill, exit: up.exit, r: up.r }; } } as Rule;
  const s = shuffleForecaster(peek, w, learn, test), f = flipRule(close, w, 101);
  ok(!s.pass && s.value > 90, `phép xáo trộn tự bắt được kẻ đọc trước đáp án (hơn may rủi ${s.value}%)`);
  ok(!f.pass && f.value > 0, `phép tung đồng xu tự bắt được kẻ biết trước giá đóng cửa (${f.value}R mỗi lệnh)`);
  ok(tooGood('DU_BAO', 15).pass && !tooGood('DU_BAO', 60).pass && tooGood('LUAT', 2.3).pass && !tooGood('LUAT', 12).pass, 'điểm đẹp khó tin thì bị nghi, điểm bình thường thì không');
  // Lỡ dùng nến của chính phiên cần đoán: lỗi hay gặp nhất khi viết code
  const slip: Forecaster = { ...rangeV2, predict: (x, i, p) => rangeV2.predict(x, i, p) * (x[i].rv ? 1.01 : 1) };
  ok(!cutForecaster(slip, w, learn, 40).pass, 'chỉ liếc xem phiên cần đoán đã có số liệu hay chưa cũng bị bắt');
  const greedy: Forecaster = { ...rangeV2, fit: (x, rows) => rangeV2.fit(x, [...rows, ...rows.slice(-5).map((k) => Math.min(x.length - 1, k + 30))]) };
  ok(!cutForecaster(greedy, w, learn, 40).pass, 'lúc học lấn sang tập sau dù chỉ vài phiên cũng bị bắt');
}

// ---------- Công thức đã đóng băng ----------
ok(str(MODELS.map((m) => [keyOf(m), printOf(m)])) === str([['bien-do@1', 'a30b5b668a67'], ['bien-do@2', 'cb02a8ec963f'], ['phien-my@1', 'd77891e4f37a']]), 'công thức của từng bản không đổi. Muốn đổi thì thêm bản mới, đừng sửa bản cũ rồi ghim lại');
ok(ACTIVE === rangeV2 && PEEKED['phien-my'] === 1100 && usOpen.tried === 1100 && rangeV2.tried === 34 && MODELS.every((m) => m.how.length > 20 && m.tried >= 1), 'có ghi đã thử bao nhiêu cách trước khi chọn');
ok(printOf({ ...rangeV2, params: rangeV2.params.map((x, k) => (k === 1 ? x + 1e-5 : x)) }) !== printOf(rangeV2), 'xê dịch một hệ số chút xíu thì dấu vân tay khác ngay');
{
  // Luật được chấm phải là đúng luật app chạy mỗi ngày
  const same = [150, 333, 500, 700, 899].every((i) => [w[i].us[14].time, overAt(w, i)].every((now) => {
    const side = trendOf(w.slice(0, i).map((s) => ({ time: s.day * 86400, ...s.bar! })), at(i))!.side, a = replayDay(w[i].us, at(i), side, now), b = usOpen.play(w, i, now);
    return a.r === b.r && a.entry === b.entry && str(a.exit) === str(b.exit) && b.side === side;
  }));
  ok(same, 'luật được chấm ra đúng kết quả của luật app đang chạy');
  const quarter = w.slice(0, 400).map((s) => ({ ...s, us: group(s.us, '15m'), step: 900 }));
  ok(replayDay(quarter[300].us, at(300), 1, overAt(w, 300)).skip?.startsWith('Thiếu dữ liệu') === true && usOpen.play(quarter, 300, overAt(w, 300)).entry !== null, 'nến 15 phút thì giờ đầu phiên chỉ cần 3 nến, luật chạy thật vẫn đòi 9 nến 5 phút');
  const both = Array.from({ length: 100 }, (_, k) => 300 + k).map((i) => ({ p: anyBreak(w, i, overAt(w, i)), up: replayDay(w[i].us, at(i), 1, overAt(w, i)), dn: replayDay(w[i].us, at(i), -1, overAt(w, i)) })), count = (f: (x: (typeof both)[number]) => unknown) => both.filter(f).length;
  ok(both.every((x) => !(x.up.fill && x.dn.fill) && str(x.p.fill) === str(x.up.fill ?? x.dn.fill)) && count((x) => x.up.fill) > 20 && count((x) => x.dn.fill) > 20, `cách đơn giản để so thì theo cạnh nào bị phá trước (${count((x) => x.up.fill)} lần lên, ${count((x) => x.dn.fill)} lần xuống)`);
}

// ---------- Chấm ----------
{
  const s = score(rangeV2, w, splits) as ForecastScore, i = sets['xac-thuc'][50], j = test[50], row = (k: number) => s.rows.find((r) => r[0] === w[k].day)!;
  ok(s.parts.map((p) => p.mine.n).join() === [sets.hoc, sets['xac-thuc'], test].map((x) => x.length).join() && s.rows.length === learn.length + test.length && s.parts.every((p) => p.mine.n === p.base.n), 'cả ba tập đều được chấm, mỗi phiên một dòng');
  ok(near(row(i)[4] as number, rangeV2.predict(w, i, rangeV2.fit(w, sets.hoc)), 5e-5) && near(row(j)[4] as number, rangeV2.predict(w, j, rangeV2.fit(w, learn)), 5e-5), 'chấm tập xác thực thì chỉ học ở tập học, chấm tập kiểm thử thì học cả hai tập trước');
  ok(!near(row(i)[4] as number, rangeV2.predict(w, i, rangeV2.fit(w, learn)), 1e-4), 'và hai cách học đó cho hai con số khác nhau, nên bài trên có ý nghĩa');
  let hand = 0; for (let k = 1; k <= 14; k++) hand += w[j - k].bar!.high - w[j - k].bar!.low;
  ok(near(adr14(w, j), (100 * (hand / 14)) / w[j - 1].bar!.close), 'ADR 14 là trung bình biên độ của đúng 14 phiên trước đó');
  ok(near(row(j)[2] as number, rangeOf(w, j), 5e-5) && near(row(j)[3] as number, adr14(w, j), 5e-5) && near(s.edge.gain, 100 * (1 - s.parts[2].mine.mae / s.parts[2].base.mae), 0.02), 'phần trăm hơn khớp với hai con số MAE, cách đơn giản là ADR 14');
  ok(!s.frozen && (score({ ...rangeV2, params: s.params }, w, splits) as ForecastScore).frozen, 'hệ số ghi cứng khác hệ số học ra thì báo');
  ok(s.cover > 65 && s.cover < 95 && s.band[0] < 1 && s.band[1] > 1 && s.years.reduce((n, y) => n + y.mine.n, 0) === s.rows.length, `khoảng dự báo trùm được ${s.cover}% số phiên của tập kiểm thử`);
  const near2 = test.map(row).filter((r) => Math.abs((r[4] as number) - (r[2] as number)) < Math.abs((r[3] as number) - (r[2] as number))).length;
  ok(Math.abs(s.closer - (100 * near2) / test.length) <= 1 && s.closer > 40 && s.closer < 75, `cứ 100 phiên thì ${s.closer} phiên mô hình sát hơn cách đơn giản`);
  const r = score(usOpen, w, splits) as RuleScore, sum = r.rows.reduce((x, y) => x + (y[7] as number), 0);
  ok(r.all.mine.n === r.rows.length && near(r.all.mine.sum, sum, 0.01) && near(r.curve[r.curve.length - 1], sum, 0.06) && r.years.reduce((n, y) => n + y.mine.n, 0) === r.all.mine.n, `luật: số lệnh, tổng R, đường vốn và bảng từng năm khớp nhau (${r.all.mine.n} lệnh)`);
  ok(r.parts.reduce((n, p) => n + p.mine.n, 0) === r.rows.filter((x) => x[1] !== null).length && r.rows.some((x) => x[1] === null), 'lệnh rơi vào khoảng trống thì không tính cho tập nào');
  ok(dies(() => score(rangeV2, w.slice(0, 200), splits)), 'thiếu dữ liệu thì báo lỗi, không chấm đại');
  ok(str(score(rangeV2, w, splits)) === str(s), 'chấm lại ra y hệt');

  // ---------- Kết luận ----------
  const as = (p: number, gain = 5, pass = true, mae = 0.5) => ({ ...s, edge: { ...s.edge, gain, p }, probes: s.probes.map((x, k) => (k ? x : { ...x, pass })), parts: s.parts.map((x) => ({ ...x, mine: { ...x.mine, mae }, base: { ...x.base, mae: 0.6 } })) }) as ForecastScore;
  const v = (...a: Parameters<typeof as>) => (opens: number) => judge(as(...a), opens).verdict;
  ok(v(0.01)(1) === 'DAT' && v(0.01)(4) === 'DAT' && v(0.01)(5) === 'CHUA_CHAC' && judge(as(0.01), 5).luck === 0.05 && judge(as(0.3), 100).luck === 1, 'mở tập kiểm thử càng nhiều lần thì càng khó được công nhận');
  ok(v(0.0001, -2)(1) === 'KEM' && v(0.001, 5, true, 0.7)(1) === 'KEM', 'không hơn cách đơn giản ở tập kiểm thử hoặc tập xác thực thì là kém');
  ok(v(0, 90, false)(1) === 'BI_CHAN', 'lộ dấu hiệu nhìn trước thì bị chặn dù điểm đẹp');
  const lose = { ...r, all: { ...r.all, mine: { ...r.all.mine, sum: -3 } } };
  ok(judge({ ...r, edge: { ...r.edge, p: 0.01 }, all: { ...r.all, mine: { ...r.all.mine, sum: 9 } }, parts: r.parts.map((p) => ({ ...p, mine: { ...p.mine, sum: 3 } })) }, 1101).verdict === 'CHUA_CHAC' && judge(lose, 1).verdict === 'KEM', 'luật chọn sau 1.100 lần thử thì không được gọi là đạt, luật lỗ là kém');

  // ---------- CSV ----------
  const one = score(rangeV1, w, splits) as ForecastScore, a = forecastCsv([{ version: '1', rows: one.rows }, { version: '2', rows: s.rows }]).split('\r\n'), b = ruleCsv(r.rows).split('\r\n');
  const k = a.findIndex((x) => x.startsWith(at(j)));
  ok(a[0] === 'ngay,tap,bien_do_that_pct,adr14_pct,ban_1_pct,ban_2_pct' && a.length === s.rows.length + 2 && a[a.length - 1] === '' && a[k] === [at(j), 'kiem-thu', row(j)[2], row(j)[3], one.rows.find((x) => x[0] === w[j].day)![4], row(j)[4]].join(), 'CSV có hai bản nằm cạnh nhau trên cùng một phiên');
  ok(b[0] === 'ngay,tap,chieu,gia_vao,cat_lo,gia_ra,ly_do,R' && b.length === r.rows.length + 2 && b.slice(1, -1).every((x) => /^\d{4}-\d\d-\d\d,(hoc|xac-thuc|kiem-thu|khoang trong),(mua|ban),[\d.]+,[\d.]+,[\d.]+,(cat lo|het phien),-?[\d.e-]+$/.test(x)) && b.slice(1, -1).map((x) => x.split(',')).every((x) => (x[2] === 'mua') === +x[3] > +x[4] && (x[2] === 'ban') === +x[3] < +x[4]), 'CSV của luật có một dòng cho mỗi lệnh, chữ không dấu, mua thì cắt lỗ nằm dưới giá vào');
}

// ---------- Chấm cả bộ trên kho nến ----------
{
  const gone = walk(Infinity, 300, 8, { start: Date.parse('2024-01-01T23:00:00Z') / 1000, end: DATA_TO + 12 * 86400, open: isOpen, price: 2000, vol: 4, trend: 0.05 }), then = gone.filter((x) => x.time < DATA_TO), cutDay = Date.parse('2025-10-01T21:00:00Z') / 1000;
  const input = (c = then) => ({ d1: toBlocks(group(c, '1d'), '1d'), m15: toBlocks(group(c, '15m'), '15m'), m5: toBlocks(c.filter((x) => x.time >= cutDay), '5m'), to: DATA_TO, splits: [{ id: 'hoc', name: 'Học', from: '2024-01-02', to: '2025-06-30' }, { id: 'xac-thuc', name: 'Xác thực', from: '2025-07-01', to: '2026-02-27' }, { id: 'kiem-thu', name: 'Kiểm thử', from: '2026-03-02', to: '2026-12-03' }] as Split[] });
  const steps: number[] = [], a = evaluateAll(input(), (d, n) => steps.push(d / n)), b = evaluateAll(input(), () => {});
  ok(a.scores.map(keyOf).join() === MODELS.map(keyOf).join() && a.self.caught === 8 && a.self.of === 8, 'một lượt chấm đủ mọi mô hình và bắt đủ kẻ gian');
  ok(steps.every((x, k) => !k || x > steps[k - 1]) && near(steps[steps.length - 1], 1), 'tiến độ chỉ tăng và kết thúc đúng ở 100%');
  ok(a.scores.every((s, k) => s.print === b.scores[k].print) && a.data.hash === b.data.hash && new Set(a.scores.map((s) => s.print)).size === 3, 'chấm lại cùng dữ liệu ra cùng dấu kết quả');
  const [v1, v2, rule] = a.scores, x = v2.against[0], err = (s: ForecastScore, set: string) => { const r = s.rows.filter((y) => y[1] === set); return r.reduce((n, y) => n + Math.abs((y[4] as number) - (y[2] as number)), 0) / r.length; };
  ok(!v1.against.length && !rule.against.length && x.version === '1' && near(x.test.gain, 100 * (1 - err(v2 as ForecastScore, 'kiem-thu') / err(v1 as ForecastScore, 'kiem-thu')), 0.01) && near(x.valid.gain, 100 * (1 - err(v2 as ForecastScore, 'xac-thuc') / err(v1 as ForecastScore, 'xac-thuc')), 0.01), 'bản 2 được so với bản 1 trên đúng những phiên giống nhau');
  MODELS.push({ ...rangeV1, id: 'khac', version: '9' }); const plus = evaluateAll(input(), () => {}).scores; MODELS.pop();
  ok(plus.length === 4 && !plus[3].against.length && str(plus[1]) === str(a.scores[1]), 'mô hình khác việc thì không đem so với nhau, và thêm mô hình không làm đổi điểm của các mô hình cũ');
  const now = evaluateAll(input(gone), () => {});
  ok(gone.length > then.length + 2000 && now.data.hash === a.data.hash && now.scores.every((s, k) => s.print === a.scores[k].print), 'phiên mới thêm vào kho sau ngày dừng không làm đổi điểm');
}

// ---------- Dự báo ----------
{
  const s = session(w[400].day)!, closed = w.slice(0, 401), now = s.close + 1800, next = currentOrNext(now), f = forecastOf(closed, now, null)!;
  const full = [...closed, { day: next.day, half: !!holiday(next.day), bar: null, rv: null, us: [], step: 0 }], pct = ACTIVE.predict(full, 401, ACTIVE.params), prev = w[400].bar!.close;
  ok(f.date === dayText(next.day) && !f.running && !f.waiting && near(f.usd, (pct * prev) / 100, 0.006) && near(f.low, f.usd * BAND[0], 0.006) && near(f.high, f.usd * BAND[1], 0.006) && near(f.adr, (adr14(full, 401) * prev) / 100, 0.006), `dự báo cho phiên tới, đổi ra USD theo giá đóng phiên trước (${f.usd} USD)`);
  const inside = forecastOf(closed, next.open + 7200, { day: next.day, high: 2010, low: 1999.5 })!, old = forecastOf(closed, next.open + 7200, { day: next.day - 1, high: 2010, low: 1 })!;
  ok(inside.running && inside.done === 10.5 && inside.usd === f.usd && old.done === null, 'giữa phiên thì con số không đổi, chỉ thêm phần đã đi. Số của phiên khác thì bỏ');
  ok(forecastOf(closed.slice(0, 400), now, null)!.waiting && forecastOf(w.slice(0, 44), now, null) === null, 'phiên vừa đóng chưa đủ nến thì nói rõ, quá ít phiên thì không đoán');
  ok(f.recent.length === 30 && f.recent[29].date === at(400) && near(f.recent[29].real, w[400].bar!.high - w[400].bar!.low, 0.006) && near(f.recent[29].guess, (ACTIVE.predict(w, 400, ACTIVE.params) * w[399].bar!.close) / 100, 0.006), '30 phiên gần nhất: mỗi phiên so với con số đoán trước phiên đó');
  const eve = w.findIndex((x, k) => k > 100 && holiday(currentOrNext(session(x.day)!.close + 60).day)), e = forecastOf(w.slice(0, eve + 1), session(w[eve].day)!.close + 60, null)!;
  ok(!!e.holiday && e.why.startsWith(`Thị trường nghỉ sớm vì ${e.holiday}`) && e.usd < 0.8 * forecastOf(w.slice(0, eve + 1).map((x) => x), session(w[eve].day)!.close + 60, null)!.adr, `ngày lễ Mỹ thì đoán hẹp hơn và nói lý do (${e.holiday})`);
  const quiet = closed.map((x, k) => (k > 395 ? { ...x, rv: 0.1 } : { ...x, rv: 0.5 })), loud = closed.map((x, k) => (k > 395 ? { ...x, rv: 0.9 } : { ...x, rv: 0.5 }));
  ok(/êm hơn hẳn/.test(forecastOf(quiet, now, null)!.why) && /động mạnh hơn/.test(forecastOf(loud, now, null)!.why) && /ngang mức/.test(forecastOf(closed.map((x) => ({ ...x, rv: 0.5 })), now, null)!.why), 'lý do nói đúng chiều của số liệu');
  const born = w.findIndex((x) => x.day >= dayNo(ACTIVE.born)), live = liveOf(w), real = w.slice(born).map((_, k) => rangeOf(w, born + k)), mine = w.slice(born).map((_, k) => ACTIVE.predict(w, born + k, ACTIVE.params));
  ok(born > 40 && live.n === w.length - born && live.from === '2026-12-28' && near(live.mine!, errors(mine, real).mae) && live.by.length === 2, `điểm chạy thật chỉ tính các phiên từ ngày mô hình ra đời (${live.n} phiên)`);
  ok(liveOf(w.slice(0, born)).n === 0 && liveOf(w.slice(0, born)).mine === null, 'chưa có phiên nào từ ngày ra đời thì để trống');
}
