/** Kho dữ liệu chạy từ đầu tới cuối: nạp lịch sử, đứt giữa chừng, ghi thêm mỗi đêm, nguồn giá hỏng, và tắt công tắc */
import { createHash } from 'crypto';
import { gzipSync } from 'zlib';
import { ComputeService } from '../apps/api/src/compute/compute.service';
import { readPart } from '../apps/api/src/data/history';
import { isOpen, session } from '../apps/api/src/data/calendar';
import { closedBy, group, READ, Tf } from '../apps/api/src/data/frames';
import { decode } from '../apps/api/src/data/block';
import { DataService } from '../apps/api/src/data/data.service';
import { IncidentLog } from '../apps/api/src/data/incidents';
import { Part, PARTS } from '../apps/api/src/data/sources';
import { CandleStore } from '../apps/api/src/data/store';
import { fakeDb } from './fake-db';
import { m15File, tickFile } from './files';
import { Candle, walk } from './walk';
const ok = (c: boolean, m: string) => { console.log(c ? 'ok -' : 'FAIL -', m); if (!c) process.exitCode = 1; };
const at = (iso: string) => Date.parse(`${iso}Z`) / 1000;
const same = (a: Candle[], b: Candle[]) => a.length === b.length && a.every((x, i) => (['time', 'open', 'high', 'low', 'close'] as const).every((k) => Math.abs(x[k] - b[i][k]) < 1e-9));

// ---------- Thế giới giả: một dãy giá thật duy nhất, các nguồn chỉ là những cách nhìn khác nhau vào nó ----------
const DENSE = at('2026-09-01T00:00:00'), SEAM = at('2026-11-05T00:15:00'), END = at('2026-12-03T22:00:00');
const gold = walk(Infinity, 300, 77, { start: at('2026-05-04T00:00:00'), end: at('2027-01-08T00:00:00'), open: isOpen, price: 4100, vol: 4, trend: 0.05 });
const cut = (from: number, to: number) => gold.filter((c) => c.time >= from && c.time < to);
const files: Record<string, Uint8Array> = {
  a: Buffer.from(m15File(group(cut(0, at('2026-11-20T00:00:00')), '15m'))),
  b: gzipSync(tickFile(cut(at('2026-08-01T00:00:00'), at('2026-11-10T00:00:00')))),
  c: gzipSync(tickFile(cut(at('2026-08-20T00:00:00'), at('2026-11-05T09:00:00')))),
  d: gzipSync(tickFile(cut(at('2026-11-04T23:00:00'), END))),
};
const part = (id: string, x: Partial<Part>): Part => ({ id, label: id, kind: 'tick', from: 0, to: 0, url: `https://lich-su.gia/${id}`, bytes: files[id].length, sha256: createHash('sha256').update(files[id]).digest('hex'), ...x });
PARTS.splice(0, PARTS.length, part('a', { kind: 'm15', to: DENSE }), part('b', { from: at('2026-08-01T00:00:00'), to: DENSE, sparse: true }), part('c', { from: DENSE, to: SEAM }), part('d', { from: SEAM, to: END }));

let clock = at('2026-12-26T13:30:00');
Date.now = () => clock * 1000;
const asked: string[] = [], down = new Set<string>();
globalThis.fetch = (async (u: any) => { const id = String(u).split('/').pop()!; asked.push(id); return down.has(id) ? new Response('', { status: 503 }) : new Response(files[id] as any); }) as any;

/** Nguồn giá: có cả nến lấp cuối tuần như Twelve Data thật */
function source() {
  const st = { dead: false, late: 0, hide: (_: Candle) => false, calls: 0, live: 0, spot: 1, swiss: true, used: 0 };
  const rows = (from: number) => {
    const out: Candle[] = []; let last = gold[0], i = 0;
    const till = clock - st.late;
    for (let t = Math.floor(from / 300) * 300; t <= till; t += 300) {
      while (i < gold.length && gold[i].time < t) last = gold[i++];
      if (gold[i]?.time === t) { if (!st.hide(gold[i])) out.push({ ...gold[i] }); } else out.push({ time: t, open: last.close, high: last.close + 0.1, low: last.close - 0.1, close: last.close });
    }
    return out;
  };
  const market: any = {
    // Như thật: mỗi trang 5.000 nến, lùi tới khi qua được `since`
    spotSince: async (_: string, since: number) => { st.calls++; let from = clock; do from -= 5000 * 300; while (from > since); return st.dead ? null : rows(from); },
    spotCandles5m: async () => { st.live++; return st.dead ? null : rows(clock - 500 * 300); },
    quote: async () => ({ source: st.swiss ? 'swissquote' : 'yahoo', price: cut(0, clock + 1).pop()!.close * st.spot, time: new Date(clock * 1000).toISOString() }),
    candles: async (_: string, tf: Tf) => group(rows(clock - 500 * 3600).filter((c) => isOpen(c.time)), tf).slice(-500),
    tdUsed: () => st.used,
  };
  return { st, market, rows };
}
const direct: any = { run: (_: string, input: any, o: any) => readPart(input, (d, t) => o.onProgress?.(d / t)) };
function boot(db = fakeDb(), src = source(), compute = direct) {
  const store = new CandleStore(db.prisma), log = new IncidentLog(db.prisma), svc: any = new DataService(db.prisma, src.market, compute, store, log);
  for (const l of [svc.log, (log as any).log, (store as any).log]) for (const k of ['log', 'warn', 'error']) l[k] = () => {};
  return { db, src, store, log, svc, tick: () => svc.tick() as Promise<void> };
}
const open = (db: ReturnType<typeof fakeDb>) => db.events.filter((e) => !e.resolvedAt).map((e) => e.key);

(async () => {
  // ---------- Nạp lần đầu, qua đúng luồng riêng như trên máy chủ ----------
  const compute = new ComputeService(); (compute as any).log = { log() {}, warn() {}, error() {} };
  const one = boot(fakeDb(), source(), compute);
  ok((await one.svc.status()).loading.state === 'CHO' && (await one.svc.bars('1h', 100)).more === false, 'kho còn trống: trang Thị trường vẫn chạy bằng giá lấy thẳng từ nguồn');
  await one.tick();
  ok(one.svc.brief().kho === 'XONG' && asked.join('') === 'abcd', 'tải bốn phần rồi báo xong');
  const all5 = await one.store.range('5m', 0, Infinity), all15 = await one.store.range('15m', 0, Infinity), want5 = cut(at('2026-08-01T00:00:00'), END), want15 = group(cut(0, END), '15m');
  ok(same(all5, want5) && same(all15, want15), `đủ ${all5.length} nến 5 phút và ${all15.length} nến 15 phút, đúng từng giá`);
  let big = true;
  for (const tf of ['1h', '4h', '1d'] as Tf[]) if (!same(await one.store.range(tf, 0, Infinity), group(cut(0, END), tf))) big = false;
  ok(big, 'nến giờ, 4 giờ và nến ngày liền mạch, kể cả ngày nằm vắt qua hai phần');
  const golden = one.db.dump();
  compute.onModuleDestroy();

  // ---------- Đứt giữa chừng ----------
  asked.length = 0; down.add('c');
  const two = boot(); await two.tick();
  ok(/^LOI Không tải được/.test(two.svc.brief().kho) && asked.join('') === 'abc', 'phần thứ ba tải lỗi: dừng lại và báo rõ');
  await two.tick(); clock += 20 * 60; await two.tick();
  ok(asked.join('') === 'abc', 'chưa tới 30 phút thì không gọi lại liên tục');
  down.clear();
  const back = boot(two.db); await back.tick(); // máy chủ khởi động lại
  ok(asked.join('') === 'abccd' && back.svc.brief().kho === 'XONG' && back.db.dump() === golden, 'khởi động lại thì chạy tiếp từ phần thứ ba, kết quả y hệt lần nạp suôn sẻ');
  let crash = true;
  for (const n of [3, 9, 17, 26]) { const x = boot(); x.db.st.failWrites = n; await x.tick(); x.db.st.failWrites = 0; const y = boot(x.db); await y.tick(); if (y.db.dump() !== golden || y.svc.brief().kho !== 'XONG') crash = false; }
  ok(crash, 'database rớt ở bốn chỗ khác nhau trong lúc ghi: nạp lại vẫn ra đúng từng byte');

  // ---------- Ghi thêm mỗi đêm ----------
  const t = one, xmasEve = session(at('2026-12-24T00:00:00') / 86400)!;
  await t.tick();
  const n5 = await t.store.range('5m', 0, Infinity);
  ok(same(n5, cut(at('2026-08-01T00:00:00'), xmasEve.close)) && t.svc.brief().ghiToi === '2026-12-24' && t.svc.brief().chatLuong === 100, 'tối 26/12: nối tới hết phiên 24/12, bỏ nến lấp ngày Giáng Sinh và cuối tuần');
  ok(t.svc.brief().noi?.n > 1000 && t.svc.brief().noi.median === 0 && !open(t.db).length, 'đoạn hai nguồn cùng có thì khớp nhau, không sự cố nào');
  const calls = t.src.st.calls, writes = t.db.st.writes, reads = t.db.st.reads;
  for (let i = 0; i < 300; i++) { clock += 60; await t.tick(); }
  ok(t.src.st.calls === calls && t.db.st.writes === writes && t.db.st.reads === reads, '5 giờ tiếp theo không có việc gì: không gọi nguồn giá, không đụng database');

  // Thứ Hai: nguồn thiếu 40 phút. Thứ Ba: nguồn đã bù.
  const mon = session(at('2026-12-28T00:00:00') / 86400)!, hole = (c: Candle) => c.time >= mon.open + 7200 && c.time < mon.open + 9600;
  t.src.st.hide = hole; clock = mon.close + 5 * 60; await t.tick();
  ok(t.svc.brief().ghiToi === '2026-12-24', 'phiên vừa đóng 5 phút thì chờ nguồn chốt xong đã');
  clock = mon.close + 12 * 60; await t.tick();
  const ev = t.db.events.find((e) => e.key === 'ngay:2026-12-28');
  ok(t.svc.brief().ghiToi === '2026-12-28' && /thiếu 8 nến 5 phút, dài nhất từ 08:00 đến 08:40/.test(ev?.text ?? '') && !ev.resolvedAt && t.svc.brief().chatLuong < 100, `ghi sự cố: ${ev?.text}`);
  t.src.st.hide = () => false; clock += 86400; await t.tick();
  ok(t.svc.brief().ghiToi === '2026-12-29' && !!ev.resolvedAt && same(await t.store.range('5m', mon.open, mon.close), cut(mon.open, mon.close)) && same((await t.store.range('1h', mon.open, mon.close)), group(cut(mon.open, mon.close), '1h')), 'đêm sau nguồn bù đủ: kho tự lấp, nến giờ cũng được sửa theo, sự cố tự đóng');

  // Nguồn đổi số ở đoạn lịch sử thì kho không đổi theo
  const past = await t.store.range('5m', 0, END), saved = t.src.market.spotSince;
  t.src.market.spotSince = async (a: string, b: number) => (await saved(a, b)).map((c: Candle) => (c.time < END ? { ...c, close: c.close * 1.05, high: c.high * 1.05 } : c));
  clock += 86400; await t.tick(); t.src.market.spotSince = saved;
  ok(t.svc.brief().ghiToi === '2026-12-30' && same(await t.store.range('5m', 0, END), past), 'nến lịch sử đã kiểm thì không bao giờ bị nguồn khác sửa');

  // ---------- Nguồn giá chết ----------
  const dead = t.src.st.calls;
  t.src.st.dead = true; clock += 86400;
  for (let i = 0; i < 90; i++) { await t.tick(); clock += 60; }
  ok(open(t.db).includes('nguon:twelvedata') && t.src.st.calls - dead <= 5, `nguồn chết 90 phút: chỉ gọi thử ${t.src.st.calls - dead} lần và ghi một sự cố`);
  ok((await t.svc.bars('1h', 300)).bars.length === 300 && (await t.svc.table()).length === 4, 'trong lúc đó biểu đồ và bảng chỉ báo vẫn có số từ kho');
  t.src.st.dead = false; clock += 3600; await t.tick();
  ok(!open(t.db).includes('nguon:twelvedata') && t.svc.brief().ghiToi === '2026-12-31', 'nguồn sống lại: ghi bù và đóng sự cố');

  // ---------- Soát nguồn lúc thị trường mở ----------
  clock = at('2027-01-05T03:00:00'); await t.tick(); const calm = open(t.db).length;
  t.src.st.late = 50 * 60; clock += 31 * 60; await t.tick();
  ok(!calm && open(t.db).join() === 'nguon:tre' && (await t.svc.status()).feed.late >= 45 * 60, 'nến tới trễ 50 phút: ghi sự cố');
  t.src.st.late = 0; t.src.st.spot = 1.01; clock += 31 * 60; await t.tick();
  ok(open(t.db).join() === 'nguon:lech' && (await t.svc.status()).spot.gap.far, 'hai nguồn lệch nhau 1%: ghi sự cố, sự cố trễ tự đóng');
  t.src.st.spot = 1.0003; t.src.st.swiss = false; clock += 31 * 60; await t.tick();
  ok(open(t.db).includes('nguon:spot') && (await t.svc.status()).spot.source === 'Yahoo Finance', 'mất Swissquote: ghi sự cố nhẹ');
  t.src.st.swiss = true; clock += 31 * 60; await t.tick();
  ok(!open(t.db).length && !(await t.svc.status()).spot.gap.far, 'mọi thứ bình thường lại thì không còn sự cố nào mở');
  const s: any = await t.svc.status();
  ok(s.open && s.why === null && s.quality.score >= 99 && s.frames.length === 5 && Math.abs(s.prev - group(cut(0, clock), '1d').slice(-2)[0].close) < 0.01, 'trạng thái: đang mở, chất lượng, giá đóng phiên trước');

  // Nến đang chạy được nối vào sau nến trong kho
  const live = await t.svc.bars('15m', 200), truth = group(cut(0, clock + 1), '15m').slice(-200);
  ok(live.bars.every((b: number[], i: number) => b[0] === truth[i].time && Math.abs(b[4] - truth[i].close) < 0.006) && live.more, 'biểu đồ nối liền từ kho sang nến đang chạy, không hở không chồng');
  const old = await t.svc.bars('15m', 200, live.bars[0][0]);
  ok(old.bars.length === 200 && old.bars[199][0] < live.bars[0][0] && old.ind.ema200.every((x: any) => x != null), 'kéo về quá khứ lấy được đoạn liền trước');

  // Nến cho các agent: chỉ nến đã đóng hẳn, và biết mình có số liệu tới lúc nào
  const calmClock = clock, truthOf = (t: number, tf: Tf, n: number) => closedBy(group(cut(0, t), tf), tf, t).slice(-n), sameAll = (f: any, t: number, n: number) => READ.every((tf) => same(f[tf], truthOf(t, tf, n)));
  clock = at('2027-01-05T06:31:20'); const fresh1 = await t.svc.closed(clock - 60, 300), six30 = at('2027-01-05T06:30:00');
  ok(fresh1.at === six30 && fresh1.late === 0 && fresh1.stored && sameAll(fresh1.frames, six30, 300), 'lúc 13:31: đủ 300 nến mỗi khung, tính tới đúng 13:30');
  // Hai agent con cùng hỏi giá một lúc khi bản đang có đã cũ: chờ chung một câu trả lời, không ai cầm bản cũ
  clock = at('2027-01-05T07:46:10'); const once = t.src.st.live, quick = t.src.market.spotCandles5m; t.src.market.spotCandles5m = async () => { await new Promise((r) => setTimeout(r, 30)); return quick(); };
  const [gapNow, both] = await Promise.all([t.svc.cross(), t.svc.closed(clock - 60, 300)]); t.src.market.spotCandles5m = quick;
  ok(both.late === 0 && both.at === at('2027-01-05T07:45:00') && gapNow && !gapNow.far && t.src.st.live === once + 1, 'hỏi giá hai lần cùng lúc: chỉ gọi nguồn một lần và cả hai đều nhận bản mới');
  // Bản đang có mới 100 giây tuổi nhưng lấy trước lúc nến đóng: vẫn phải hỏi lại
  clock = at('2027-01-05T07:59:30'); await t.svc.cross(); clock = at('2027-01-05T08:01:10'); const edge8 = await t.svc.closed(clock - 60, 300);
  ok(edge8.late === 0 && edge8.at === at('2027-01-05T08:00:00') && sameAll(edge8.frames, edge8.at, 300), 'bản giá lấy trước khi nến đóng thì không dùng, dù còn mới');
  t.svc.feed.at = t.svc.feed.tried = 0;
  // Nguồn chết ngay sau khi gửi bản 13:42: nến 13:40 mới chạy được 2 phút, không được coi là đã đóng
  clock = at('2027-01-05T06:42:00'); await t.svc.closed(clock - 60, 300); t.src.st.dead = true; clock = at('2027-01-05T06:47:00');
  const partial = await t.svc.closed(clock - 60, 300);
  ok(partial.at === six30 && partial.late === 600 && sameAll(partial.frames, six30, 300), 'nguồn chết giữa cây nến: lùi về 13:30, không dùng cây nến mới chạy dở');
  t.src.st.dead = false; t.src.st.late = 50 * 60; clock = at('2027-01-05T08:01:30');
  const slow = await t.svc.closed(clock - 60, 300);
  ok(slow.at === at('2027-01-05T07:00:00') && slow.late >= 45 * 60 && sameAll(slow.frames, slow.at, 300), 'nguồn trễ 50 phút: tính tới lúc còn đủ nến và báo trễ bao lâu');
  t.src.st.late = 0; clock = calmClock; const asks = t.src.st.live, pastAt = at('2026-11-18T15:07:00'), past1 = await t.svc.closed(pastAt, 300);
  ok(past1.at === at('2026-11-18T15:00:00') && t.src.st.live === asks && sameAll(past1.frames, past1.at, 300), 'chạy lại một ngày cũ: chỉ đọc kho, không hỏi nguồn giá, không lấy nến nào về sau');
  clock = at('2027-01-03T05:00:00'); const sun = await t.svc.closed(clock - 60, 300);
  ok(sun.late === 0 && sun.at === at('2027-01-03T04:45:00') && sun.frames['1d'].at(-1)!.time === at('2026-12-31T00:00:00'), 'cuối tuần: không coi là trễ, nến ngày cuối cùng đã đóng vẫn được tính');
  clock = calmClock; t.svc.feed.at = t.svc.feed.tried = 0;

  // Nến cho phần chấm mô hình: chỉ các phiên đã đóng, đủ nến mới tính
  const hist = await t.svc.history(at('2026-12-03T22:00:00')), flat = (tf: any, b: any[]) => b.flatMap((x) => decode(x, tf)).filter((c) => c.time < at('2026-12-03T22:00:00'));
  ok(same(flat('5m', hist.m5), cut(at('2026-08-01T00:00:00'), at('2026-12-03T22:00:00'))) && same(flat('15m', hist.m15), group(cut(0, at('2026-12-03T22:00:00')), '15m')) && same(flat('1d', hist.d1), group(cut(0, at('2026-12-03T22:00:00')), '1d')), 'lấy cả kho ở dạng nén để chấm mô hình, đủ từng nến');
  const dayAt = (iso: string) => at(`${iso}T00:00:00`) / 86400, shut = (iso: string) => session(dayAt(iso))!.close, upTo = (x: any, iso: string) => same(x.d1, group(cut(session(dayAt('2026-12-14'))!.open, shut(iso)), '1d')) && same(x.m15, group(cut(session(dayAt('2026-12-14'))!.open, shut(iso)), '15m'));
  clock = at('2027-01-05T09:00:00'); const mid = await t.svc.sessions(dayAt('2026-12-14')), went = await t.svc.running(), part5 = cut(session(dayAt('2027-01-05'))!.open, clock + 1);
  ok(upTo(mid, '2027-01-04') && went.day === dayAt('2027-01-05') && went.high === Math.max(...part5.map((c) => c.high)) && went.low === Math.min(...part5.map((c) => c.low)) && went.last === part5[part5.length - 1].close, 'giữa phiên: phiên đang chạy không nằm trong các phiên đã đóng, và biết nó đã đi tới đâu');
  clock = shut('2027-01-05') + 600; const done5 = await t.svc.sessions(dayAt('2026-12-14'));
  ok(upTo(done5, '2027-01-05') && (await t.svc.running()) === null, 'vừa đóng cửa, kho chưa kịp ghi: nối thêm phiên đó từ nguồn giá');
  clock = at('2027-01-06T03:00:00'); t.svc.feed.at = t.svc.feed.tried = 0;
  ok(upTo(await t.svc.sessions(dayAt('2026-12-14')), '2027-01-05') && (await t.svc.running())!.day === dayAt('2027-01-06'), 'phiên sau đã mở mà kho vẫn chưa ghi phiên trước: không lẫn nến của phiên đang chạy');
  clock = shut('2027-01-05') + 600;
  t.svc.feed.at = t.svc.feed.tried = 0; t.src.st.late = 3 * 3600; const lag = await t.svc.sessions(dayAt('2026-12-14'));
  ok(upTo(lag, '2027-01-04'), 'nguồn giá chưa gửi hết phiên thì chưa tính phiên đó, vì nến ngày bị cụt sẽ làm sai phép đo');
  t.src.st.late = 0; clock = at('2027-01-03T05:00:00'); t.svc.feed.at = t.svc.feed.tried = 0;
  ok(upTo(await t.svc.sessions(dayAt('2026-12-14')), '2026-12-31') && (await t.svc.running()) === null, 'cuối tuần: tới phiên cuối cùng đã đóng, không có phiên nào đang chạy');
  ok((await boot().svc.history(at('2026-12-03T22:00:00'))) === null && (await boot().svc.sessions(1)) === null && (await boot().svc.hasHistory()) === false && (await t.svc.hasHistory()) === true, 'kho chưa nạp thì trả về trống');
  clock = calmClock; t.svc.feed.at = t.svc.feed.tried = 0;

  // Các kiểu nghỉ
  const say = async (iso: string) => { clock = at(iso); const x: any = await t.svc.status(); return [x.open, x.why, new Date(x.next * 1000).toISOString().slice(0, 16)].join(' '); };
  const keepClock = clock, prevOf = async () => (await t.svc.status()).prev, eve = (d: string) => group(cut(0, session(at(`${d}T00:00:00`) / 86400)!.close), '1d').pop()!.close;
  ok(await say('2027-01-05T22:20:00') === 'false giữa hai phiên 2027-01-05T23:00' && await say('2027-01-02T12:00:00') === 'false cuối tuần 2027-01-03T23:00' && await say('2027-01-01T12:00:00') === 'false Năm mới 2027-01-03T23:00', 'nghỉ giữa hai phiên, cuối tuần, ngày lễ: nói đúng lý do và lúc mở lại');
  const before = await say('2026-12-31T19:40:00');
  t.src.st.hide = (c) => c.time >= at('2026-12-31T18:45:00') && c.time < at('2026-12-31T22:00:00'); t.svc.feed.at = t.svc.feed.tried = 0; t.svc.memo.clear();
  ok(before === 'true  2026-12-31T22:00' && await say('2026-12-31T19:41:00') === 'false sớm Năm mới 2027-01-03T23:00' && Math.abs(await prevOf() - eve('2026-12-30')) < 0.01, 'ngày lễ Mỹ đóng cửa sớm: nửa tiếng không có nến mới thì báo nghỉ sớm, vẫn so với phiên trước');
  t.src.st.hide = () => false; clock = keepClock;

  // ---------- Giờ phiên Mỹ ----------
  const us = boot(); clock = at('2027-01-05T14:45:00'); asked.length = 0; await us.tick(); // 09:45 New York
  ok(!asked.length && !us.svc.brief().kho.startsWith('LOI'), 'đang giờ phiên Mỹ: chưa nạp, để dành máy cho lệnh');
  clock = at('2027-01-05T15:55:00'); await us.tick();
  ok(us.svc.brief().kho === 'XONG', 'qua giờ đó thì nạp');

  // ---------- Kho hỏng và công tắc ----------
  const key = [...t.db.blocks.keys()].filter((k) => k.startsWith('1h')).pop()!, keep = t.db.blocks.get(key), hurt = boot(t.db, t.src);
  await hurt.svc.status(); t.db.blocks.delete(key);
  ok((await hurt.svc.bars('1h', 100)).bars.length === 100, 'kho mất một khối: trang Thị trường tự lấy thẳng từ nguồn');
  t.db.blocks.set(key, keep);
  const bt = await t.svc.forBacktest('xauusd=X', '30m', 1000), none = await t.svc.forBacktest('EURUSD', '1h', 1000);
  ok(bt.tf === '15m' && bt.blocks.flatMap((b: any) => decode(b, '15m')).length >= 2000 && none === null, 'backtest vàng đọc từ kho, mã khác thì không');
  await t.svc.setOff(true);
  const calls2 = t.src.st.calls; clock += 3 * 86400; await t.tick();
  ok(t.src.st.calls === calls2 && t.svc.brief().kho === 'TAT' && (await t.svc.forBacktest('XAUUSD', '1h', 1000)) === null && (await t.svc.bars('1h', 100)).more === false, 'tắt công tắc: app chạy như trước khi có kho, không ghi gì nữa');
  const bare = await t.svc.closed(clock - 60, 300);
  ok(!bare.stored && READ.every((tf) => bare.frames[tf].length > 0 && bare.frames[tf].length <= 300), 'kho đang tắt: agent vẫn có nến lấy thẳng từ nguồn, và biết là ngoài kho');
  const again = boot(t.db, t.src); await again.svc.status();
  ok(again.svc.brief().kho === 'TAT', 'khởi động lại vẫn nhớ là đang tắt');
  await again.svc.setOff(false); await again.tick();
  ok(again.svc.brief().ghiToi === '2027-01-07' && same(await again.store.range('5m', END, clock), cut(END, session(at('2027-01-07T00:00:00') / 86400)!.close)), `bật lại thì ghi bù những ngày đã nghỉ, tới ${again.svc.brief().ghiToi}`);
})();
