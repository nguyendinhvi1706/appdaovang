/** Kho nến: ghi vào rồi đọc ra phải y nguyên, kể cả khi RAM không đủ chứa, khối hỏng hoặc database rớt giữa chừng */
import { blockOf, decode, encode, spanOf, STORED, toBlocks } from '../apps/api/src/data/block';
import { isOpen } from '../apps/api/src/data/calendar';
import { group, Tf } from '../apps/api/src/data/frames';
import { CandleStore } from '../apps/api/src/data/store';
import { fakeDb } from './fake-db';
import { Candle, walk } from './walk';
const ok = (c: boolean, m: string) => { console.log(c ? 'ok -' : 'FAIL -', m); if (!c) process.exitCode = 1; };
const same = (a: Candle[], b: Candle[]) => a.length === b.length && a.every((x, i) => (['time', 'open', 'high', 'low', 'close'] as const).every((k) => x[k] === b[i][k]));
const fails = (p: Promise<any>) => p.then(() => null, (e) => e);
const START = Date.UTC(2024, 0, 2) / 1000, m5 = walk(60_000, 300, 21, { start: START, open: isOpen });

(async () => {
  const cut = m5.slice(0, 900), b0 = blockOf(cut[0].time, '5m'), part = cut.filter((c) => c.time < b0 + spanOf('5m'));
  ok(same(decode({ start: b0, data: encode(part, b0) }, '5m'), part) && same(toBlocks(m5, '5m').flatMap((b) => decode(b, '5m')), m5), 'nén rồi mở ra y nguyên từng số');

  const db = fakeDb(), store = new CandleStore(db.prisma);
  for (const tf of STORED) await store.merge(tf, group(m5, tf));
  const fresh = () => new CandleStore(db.prisma);
  ok(same(await fresh().range('5m', 0, Infinity), m5) && same(await fresh().range('1h', 0, Infinity), group(m5, '1h')), `ghi ${m5.length} nến rồi đọc lại đủ`);
  const size = db.blocks.size, all5 = [...db.blocks.values()].filter((b) => b.tf === '5m');
  ok(size > 20 && all5.length > 5 && all5.reduce((s, b) => s + b.n, 0) === m5.length && all5.every((b) => b.data.length === b.n * 20), `chia thành ${size} khối, mỗi nến 20 byte`);

  // Từng làm mất nến một lần: đọc nhiều khối hơn mức RAM giữ được thì khối bị đẩy ra biến mất khỏi kết quả
  const small: any = fresh();
  const keep = small.keep.bind(small);
  small.keep = (k: string, b: Buffer) => { keep(k, b); while (small.cache.size > 2) { const [old] = small.cache.keys(); small.bytes -= small.cache.get(old).length; small.cache.delete(old); } };
  let whole = true;
  for (let i = 0; i < 3; i++) if (!same(await small.range('5m', 0, Infinity), m5) || !same(await small.tail('5m', 30_000), m5.slice(-30_000))) whole = false;
  ok(whole, 'RAM chỉ giữ được 2 khối thì vẫn đọc đủ, không mất nến nào');

  const s = fresh(), mid = m5[30_123].time;
  ok(same(await s.tail('5m', 5000), m5.slice(-5000)) && same(await s.tail('5m', 5000, mid), m5.slice(30_123 - 5000, 30_123)) && same(await s.range('5m', m5[100].time, mid), m5.slice(100, 30_123)), 'lấy nến cuối, lấy lùi từ một thời điểm, lấy một khoảng');
  let frames = true;
  for (const tf of ['30m', '15m', '1h', '4h', '1d'] as Tf[]) { const g = group(m5, tf), at = g[g.length >> 1].time; if (!same(await s.tail(tf, 300), g.slice(-300)) || !same(await s.tail(tf, 100, at), g.filter((c) => c.time < at).slice(-100))) frames = false; }
  ok(frames, 'năm khung lớn đều đúng, khung 30 phút gộp từ nến 15 phút');
  ok((await s.tail('5m', 10, m5[0].time)).length === 0 && (await s.range('5m', 0, 5)).length === 0 && (await new CandleStore(fakeDb().prisma).tail('1h', 10)).length === 0, 'hỏi trước nến đầu tiên hoặc kho trống thì ra rỗng');

  const reads = db.st.reads;
  await s.tail('1d', 100); await s.tail('1d', 100); await s.tail('5m', 5000);
  ok(db.st.reads === reads, 'xem lại đoạn vừa xem thì không gọi database');

  // Ghi chồng
  const before = db.dump(), writes = db.st.writes, again = await s.merge('5m', m5.slice(20_000, 40_000));
  ok(again.added === 0 && again.changed === 0 && db.st.writes === writes && db.dump() === before, 'ghi lại đúng dữ liệu cũ: không đổi gì, không ghi xuống database');
  const fix = m5.slice(40_000, 40_010).map((c, i) => (i < 3 ? { ...c, close: c.low } : c)), extra = { time: m5[m5.length - 1].time + 300, open: 3000, high: 3001, low: 2999, close: 3000.5 };
  const r = await s.merge('5m', [...fix, extra].sort((a, b) => a.time - b.time)), back = await fresh().range('5m', 0, Infinity);
  ok(r.added === 1 && r.changed === fix.slice(0, 3).filter((c, i) => c.close !== m5[40_000 + i].close).length && back.length === m5.length + 1 && back[40_000].close === fix[0].close && same(back.slice(0, 40_000), m5.slice(0, 40_000)), `sửa ${r.changed} nến, thêm 1 nến, những nến khác không đổi`);
  const two = await Promise.all([s.merge('1h', [{ ...extra, time: extra.time - (extra.time % 3600) + 7200 }]), s.merge('1h', [{ ...extra, time: extra.time - (extra.time % 3600) + 10800 }])]);
  ok(two.reduce((a, x) => a + x.added, 0) === 2 && (await fresh().tail('1h', 2)).every((c) => c.open === 3000), 'hai lượt ghi cùng lúc vào một khối: không lượt nào đè mất lượt kia');

  // Khối hỏng
  const key = [...db.blocks.keys()].filter((k) => k.startsWith('5m'))[2], row = db.blocks.get(key), good = row.data;
  row.data = Buffer.concat([good.subarray(20, 40), good.subarray(0, 20), good.subarray(40)]);
  const hurt = fresh(), seen = await hurt.range('5m', 0, Infinity), err = await fails(hurt.merge('5m', decode({ start: row.start, data: good }, '5m').slice(0, 5)));
  ok(seen.length === back.length - row.n && /sai thứ tự/.test(err?.message ?? '') && row.data.length === good.length, 'một khối hỏng: các khối khác vẫn đọc được, và không lặng lẽ ghi đè lên khối hỏng');
  row.data = good;
  const lost = fresh(); await lost.extent('5m'); db.blocks.delete(key);
  ok(/thiếu khối/.test((await fails(lost.range('5m', 0, Infinity)))?.message ?? '') && (await lost.range('5m', 0, Infinity)).length === back.length - row.n, 'mất một khối: báo lỗi một lần rồi tự đọc lại mục lục, không âm thầm trả thiếu');
  db.blocks.set(key, row);

  const off = fresh(); db.st.down = true;
  const e1 = await fails(off.tail('5m', 10)); db.st.down = false;
  ok(e1 instanceof Error && (await off.tail('5m', 10)).length === 10, 'database rớt rồi sống lại: lần sau đọc được bình thường');
})();
