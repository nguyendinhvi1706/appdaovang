/** Đọc file lịch sử: hai kiểu file, đổi giờ mùa hè, cắt đợt giữa chừng, và file bị sai */
import { createHash } from 'crypto';
import { gzipSync } from 'zlib';
import { decode } from '../apps/api/src/data/block';
import { eetOffset, isOpen } from '../apps/api/src/data/calendar';
import { group, Tf } from '../apps/api/src/data/frames';
import { readPart, RowReader } from '../apps/api/src/data/history';
import { download, Part, PARTS } from '../apps/api/src/data/sources';
import { m15File, tickFile } from './files';
import { Candle, walk } from './walk';
const ok = (c: boolean, m: string) => { console.log(c ? 'ok -' : 'FAIL -', m); if (!c) process.exitCode = 1; };
const at = (iso: string) => Date.parse(`${iso}Z`) / 1000, fails = (p: Promise<any>) => p.then(() => null, (e) => e);
const same = (a: Candle[], b: Candle[]) => a.length === b.length && a.every((x, i) => (['time', 'open', 'high', 'low', 'close'] as const).every((k) => Math.abs(x[k] - b[i][k]) < 1e-9));

(async () => {
  // Bộ đọc dòng: cắt file ở bất kỳ byte nào cũng phải ra cùng kết quả
  const text = 'Date,Time,Open,High,Low,Close,Volume\n2020.10.05,3\r\n2020-10-05,00:05:30,1900.10,1901.255,1899,1900.5,12\n2020-10-05 00:10:00,1900.5,1902,1900,1901.75,9\r\nhỏng,x,1,2,3,4\n2020-10-06,23:59:59,1.5,2.25,1,2,0';
  const rows = (cuts: number) => { const out: number[][] = [], r = new RowReader((...x) => out.push(x)), b = Buffer.from(text); for (let i = 0; i < b.length; i += cuts) r.push(b.subarray(i, i + cuts)); r.end(); return JSON.stringify(out); };
  const want = JSON.stringify([[at('2020-10-05T00:05:30'), 1900.1, 1901.255, 1899, 1900.5], [at('2020-10-05T00:10:00'), 1900.5, 1902, 1900, 1901.75], [at('2020-10-06T23:59:59'), 1.5, 2.25, 1, 2]]);
  ok([1, 2, 3, 7, 50, 4096].every((n) => rows(n) === want), 'đọc dòng: bỏ dòng tiêu đề và dòng hỏng, dòng cuối thiếu dấu xuống dòng vẫn nhận');

  // Nến 15 phút theo giờ Đông Âu, đi qua cả hai lần đổi giờ và nhiều đợt đọc
  const m15 = walk(70_000, 900, 31, { start: at('2017-01-03T00:00:00'), open: isOpen, vol: 9 }), ticks: number[] = [];
  const a = await readPart({ kind: 'm15', from: 0, to: Infinity, file: Buffer.from(m15File(m15)) }, (d, t) => ticks.push(d / t));
  const of = (r: typeof a, tf: Tf) => r.packs.find((p) => p.tf === tf)?.blocks.flatMap((b) => decode(b, tf as any)) ?? [];
  ok(new Set(m15.map((c) => eetOffset(c.time))).size === 2 && same(of(a, '15m'), m15) && a.report.candles === 70_000 && !a.report.missing && !Object.keys(a.report.flaws).length, 'file giờ Đông Âu: 70.000 nến về đúng giờ UTC, không báo nhầm lỗi nào');
  ok((['1h', '4h', '1d'] as Tf[]).every((tf) => same(of(a, tf), group(m15, tf))) && !a.packs.some((p) => p.tf === '5m'), 'cắt thành nhiều đợt mà nến giờ, nến 4 giờ và nến ngày vẫn liền, y như gộp một lần');
  ok(ticks.length > 3 && ticks.every((x, i) => x >= 0 && x <= 1 && (!i || x >= ticks[i - 1])), 'có báo tiến độ');

  // Nến theo tick, nén gzip
  const m5 = walk(40_000, 300, 32, { start: at('2025-01-06T00:00:00'), open: isOpen, vol: 4 }), gz = gzipSync(tickFile(m5));
  const b = await readPart({ kind: 'tick', from: m5[0].time, to: m5[39_999].time, file: gz }, () => {});
  ok(same(of(b, '5m'), m5.slice(0, 39_999)) && same(of(b, '1d').slice(0, -1), group(m5, '1d').slice(0, -1)), 'file tick nén: gộp thành nến 5 phút đúng, chỉ lấy trong khoảng được giao');
  const thin = await readPart({ kind: 'tick', from: 0, to: Infinity, sparse: true, file: gz }, () => {});
  ok(thin.packs.map((p) => p.tf).join() === '5m', 'phần tick thưa chỉ dùng cho khung 5 phút');

  // File có chỗ hỏng thì bỏ nến hỏng, đếm lại
  const holes = m15.slice(0, 9000).filter((_, i) => i < 5000 || i >= 5020).map((c, i) => (i === 3000 ? { ...c, high: c.high * 10 } : c));
  const h = await readPart({ kind: 'm15', from: 0, to: Infinity, file: Buffer.from(m15File(holes)) }, () => {});
  ok(h.report.missing === 20 && h.report.flaws.THIEU === 20 && h.report.flaws.HONG === 1 && h.report.candles === 8979, 'thiếu 20 nến và một nến sai gấp mười: đếm đúng, nến sai không được ghi');
  ok(/không có nến/.test((await fails(readPart({ kind: 'm15', from: 0, to: 5, file: Buffer.from(m15File(m15.slice(0, 50))) }, () => {})))?.message ?? '') && !!(await fails(readPart({ kind: 'tick', from: 0, to: Infinity, file: gz.subarray(0, gz.length >> 1) }, () => {}))), 'file rỗng hoặc tải dở thì báo lỗi');

  // Tải về: phải đúng từng byte
  const real = globalThis.fetch, part: Part = { id: 'x', label: 'thử', kind: 'tick', from: 0, to: 1, url: 'https://x.gia/a.gz', bytes: gz.length, sha256: createHash('sha256').update(gz).digest('hex') };
  const serve = (body: Uint8Array, status = 200) => { globalThis.fetch = (async () => new Response(body as any, { status })) as any; };
  serve(gz); const got = await download(part), seen: number[] = []; await download(part, (x) => seen.push(x));
  const twisted = Buffer.from(gz); twisted[500] ^= 1;
  const bad: string[] = [];
  for (const [body, status] of [[twisted, 200], [gz.subarray(0, 900), 200], [Buffer.concat([gz, gz]), 200], [gz, 404]] as const) { serve(body, status); bad.push((await fails(download(part)))?.message ?? 'KHÔNG BÁO LỖI'); }
  globalThis.fetch = real;
  ok(Buffer.from(got).equals(gz) && seen[seen.length - 1] === 1 && /không đúng bản/.test(bad[0]) && /không đúng bản/.test(bad[1]) && /dài hơn/.test(bad[2]) && /HTTP 404/.test(bad[3]), 'tải về sai một bit, thiếu, thừa hoặc 404 thì từ chối, không nạp gì');
  ok(PARTS.every((p) => /\/[0-9a-f]{40}\//.test(p.url) && p.sha256.length === 64) && PARTS.every((p, i) => !i || p.sparse || PARTS[i - 1].to === p.from), 'nguồn lịch sử ghim theo phiên bản, các phần nối nhau không hở');
})();
