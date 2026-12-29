/** Báo cáo tự chấm sau 1, 3, 5 phiên: đúng mốc giờ, không nhìn sớm, đếm mỗi phiên một bài, và sổ lịch sử */
import { AgentsService } from '../apps/api/src/agents/agents.service';
import { HistoryService } from '../apps/api/src/agents/history.service';
import { AFTER, firstOfEach, homeOf, markOf, movesOf, outcomeOf, reportBrake, tally } from '../apps/api/src/agents/score';
import { dayText, isOpen, lastClosed, session } from '../apps/api/src/data/calendar';
import { fakeDb } from './fake-db';
import { walk } from './walk';
const ok = (c: boolean, m: string) => { console.log(c ? 'ok -' : 'FAIL -', m); if (!c) process.exitCode = 1; };
const vn = (s: string) => Date.parse(`${s}:00Z`) / 1000 - 7 * 3600, said = (t: number) => new Date((t + 7 * 3600) * 1000).toISOString().slice(0, 16).replace('T', ' ');
const marks = (at: number) => AFTER.map((n) => said(markOf(at, n).at)).join(', ');

// ---------- Mốc giờ ----------
ok(marks(vn('2026-12-07T13:30')) === '2026-12-08 13:30, 2026-12-10 13:30, 2026-12-14 13:30', `thứ Hai 13:30: chấm lúc ${marks(vn('2026-12-07T13:30'))}`);
ok(marks(vn('2026-12-06T10:00')) === '2026-12-08 05:00, 2026-12-10 05:00, 2026-12-12 05:00', 'viết Chủ nhật: tính từ giá đóng cửa thứ Sáu, chấm theo giá đóng cửa các phiên sau');
ok(dayText(homeOf(vn('2026-12-05T05:00')).day) === '2026-12-04' && marks(vn('2026-12-05T05:00')) === marks(vn('2026-12-06T10:00')), 'viết đúng lúc đóng cửa thứ Sáu cũng thuộc phiên thứ Sáu');
ok(marks(vn('2026-12-22T21:00')) === '2026-12-23 21:00, 2026-12-28 21:00, 2026-12-30 21:00', 'nghỉ Giáng Sinh thì mốc dời sang phiên kế tiếp, không đếm ngày nghỉ');
ok(marks(vn('2026-10-29T13:30')) === '2026-10-30 13:30, 2026-11-03 14:30, 2026-11-05 14:30', 'Mỹ đổi giờ giữa chừng: mốc đi theo giờ mở cửa của phiên');

// ---------- Giá ở mốc ----------
const gold = walk(Infinity, 900, 7, { start: vn('2026-11-23T06:00'), end: vn('2027-01-20T05:00'), open: isOpen, price: 4000, vol: 6 }), upTo = (t: number) => gold.filter((c) => c.time + 900 <= t);
const at = vn('2026-12-07T13:30'), price = upTo(at).at(-1)!.close, m = movesOf(at, price, gold), closeAt = (t: number) => upTo(t).at(-1)!.close;
ok(AFTER.every((n) => Math.abs(m[n]! - (closeAt(markOf(at, n).at) / price - 1) * 100) < 1e-3), `giá đổi ${AFTER.map((n) => `${m[n]}%`).join(', ')}, đúng bằng giá đóng của nến cuối trước mốc`);
const part = movesOf(at, price, upTo(vn('2026-12-11T05:00'))); ok(part[1] === m[1] && part[3] === m[3] && part[5] === null, 'mới qua 3 phiên thì mốc 5 còn trống');
const cut = AFTER.every((n) => movesOf(at, price, gold.map((c) => (c.time >= markOf(at, n).at ? { ...c, close: 1 } : c)))[n] === m[n]); ok(cut, 'sửa hết giá sau mốc cũng không đổi điểm: không nhìn quá mốc');
const day3 = session(markOf(at, 3).day)!; ok(movesOf(at, price, gold.filter((c) => c.time < day3.open || c.time >= day3.close))[3] === null, 'kho thiếu cả phiên đó thì để trống, không lấy tạm giá phiên khác');
const late = vn('2027-01-10T10:00');
ok(outcomeOf(1, { 1: 1, 3: 1, 5: 0.2 }, at, late) === 'DUNG' && outcomeOf(-1, { 1: 1, 3: 1, 5: 0.2 }, at, late) === 'SAI' && outcomeOf(1, { 1: 1, 3: 1, 5: 0 }, at, late) === 'SAI' && outcomeOf(0, { 1: 1, 3: 1, 5: 2 }, at, late) === 'KHONG_NGHIENG' && outcomeOf(1, { 1: 1, 3: null, 5: null }, at, at + 86400) === null && outcomeOf(1, { 1: 1, 3: null, 5: null }, at, late) === 'THIEU_NEN', 'đúng, sai, không nghiêng, đang đợi, thiếu nến');

// ---------- Đếm ----------
const S = (day: string, lean: number, ret: number | null, by = 'AI') => ({ asOf: vn(day), lean, by, ret1: ret, ret3: ret, ret5: ret });
const some = [S('2026-12-07T13:30', 1, 1), S('2026-12-07T21:00', -1, 1), S('2026-12-08T13:30', -1, 0.5), S('2026-12-09T13:30', 0, 2), S('2026-12-10T13:30', -1, -1, 'CODE'), S('2026-12-11T13:30', 1, null)], t = tally(some);
ok(firstOfEach(some).length === 5 && t.reports === 6 && t.ai === 5 && t.sessions === 5 && t.leaning === 4 && t.after[5].n === 3 && t.after[5].right === 2 && t.after[5].up === 2, 'mỗi phiên tính bài đầu tiên, bài không nghiêng và bài chưa tới hạn không tính');
const long = tally(Array.from({ length: 60 }, (_, i) => ({ ...S('2026-12-07T13:30', 1, 1), asOf: vn('2026-08-03T13:30') + i * 86400 }))); ok(long.after[1].err! * 2 < long.after[5].err! && tally([]).after[1].err === null, 'sai số sau 5 phiên phải rộng hơn vì các bài trùng nhau bốn phiên');
const run = (n: number, right: boolean) => { const out = []; for (let d = session(lastClosed(vn('2026-01-06T10:00')).day)!, k = 0; k < n; k++, d = homeOf(d.close + 86400 * 3 > 0 ? markOf(d.open + 3600, 1).at : 0)) out.push({ asOf: d.open + 3600, lean: 1, by: 'AI', ret1: right ? 1 : -1, ret3: null, ret5: null }); return out; };
ok(!reportBrake(run(19, false)).stop && reportBrake(run(20, false)).stop && !reportBrake(run(40, true)).stop, 'sai liền 20 phiên thì phần nhận định bị phanh');

(async () => {
  let clock = vn('2026-12-07T13:35'); const real = Date.now; Date.now = () => clock * 1000;
  const db = fakeDb(), store = { off: false, short: false, reads: 0 };
  const data: any = { sessions: async (from: number) => { store.reads++; if (store.off) return null; const last = lastClosed(clock), to = store.short ? session(last.day)!.open : last.close; return { d1: [], m15: gold.filter((c) => c.time >= session(from)!.open && c.time < to) }; } };
  const version = await db.prisma.modelVersion.upsert({ where: { name_version_model_hash: { name: 'bao-cao', version: '7', model: 'gia/lap', hash: 'x' } }, create: { name: 'bao-cao', version: '7', model: 'gia/lap', hash: 'x' } });
  const write = async (id: string, when: string, lean: number, to?: any) => { const a = vn(when), p = upTo(a).at(-1)!.close, row = { id, runId: `r${id}`, versionId: version.id, by: 'AI', createdAt: new Date(a * 1000), asOf: new Date(a * 1000), price: p, lean, level: 'VUA', text: 'x', verdict: 'DAT', body: { dai: 'x'.repeat(50) }, calls: 1, tokens: 1, ret1: null, ret3: null, ret5: null, outcome: null, resolvedAt: null }; await db.prisma.analysisReport.create({ data: row }); const { body: _, versionId: __, ...line } = row; to?.onReport({ ...line, version: '7', model: 'gia/lap' }); };
  const agents: any = new AgentsService(db.prisma, {} as any, {} as any, {} as any), svc: any = new HistoryService(db.prisma, data, agents); for (const k of ['log', 'warn', 'error']) svc.log[k] = () => {};
  await write('a', '2026-12-07T13:30', 1); await svc.tick(); await write('b', '2026-12-07T21:00', 1, agents);
  ok((await svc.overview()).total === 2 && store.reads === 0 && agents.doubt() === null, 'báo cáo mới tự vào sổ, chưa tới hạn thì chưa đọc nến');
  const day = async (d: string) => { clock = vn(`${d}T05:30`); await svc.tick(); }, row = (id: string) => db.reports.find((x) => x.id === id)!;
  await day('2026-12-08'); ok(row('a').ret1 === null && store.reads === 0, 'phiên thứ Hai vừa đóng: mốc 1 phiên là thứ Ba nên chưa chấm');
  store.short = true; await day('2026-12-09'); ok(row('a').ret1 === null, 'phiên thứ Ba đóng mà nguồn chưa gửi đủ nến: đợi');
  store.short = false; await svc.tick(); ok(row('a').ret1 === m[1] && row('a').outcome === null, `lát sau đủ nến thì chấm mốc 1 phiên: ${row('a').ret1}%`);
  const w = db.st.writes, reads = store.reads; for (let i = 0; i < 40; i++) { clock += 600; await svc.tick(); } ok(db.st.writes === w && store.reads === reads, 'cả ngày sau đó không đọc nến, không ghi database lần nào nữa');
  store.off = true; await day('2026-12-11'); ok(row('a').ret3 === null, 'kho nến đang tắt: không chấm, không hỏng'); store.off = false; await svc.tick(); ok(row('a').ret3 === m[3], 'bật lại kho: chấm bù');
  await day('2026-12-15'); ok(row('a').ret5 === m[5] && row('a').outcome === (m[5]! > 0 ? 'DUNG' : 'SAI') && +row('a').resolvedAt === clock * 1000 && row('b').outcome, `đủ 5 phiên: ${row('a').ret5}%, ${row('a').outcome}`);
  const o = await svc.overview();
  ok(o.all.after[5].n === 1 && o.rows.length === 2 && o.rows[0].id === 'b' && !o.rows[0].counted && o.rows[1].counted && o.months[0].key === '2026-12' && o.versions[0].key === '7|gia/lap' && !JSON.stringify(o).includes('xxxx'), 'trang Lịch sử: hai bài cùng phiên chỉ tính một, có theo tháng và theo phiên bản, không kéo theo nội dung bài');
  const text = await svc.csv(); ok(text.split('\r\n').length === 4 && /^luc_utc,phien,gia/.test(text) && /,co\r\n/.test(text) && /,khong\r\n/.test(text), 'CSV có mọi báo cáo và cột được tính hay không');
  for (let i = 0; i < 50; i++) await write(`c${i}`, `2026-12-${String(1 + (i % 4)).padStart(2, '0')}T${String(8 + (i % 12)).padStart(2, '0')}:00`, 1, agents);
  const p1 = await svc.overview(), p2 = await svc.overview(p1.rows.at(-1).id); ok(p1.rows.length === 40 && p1.more && p2.rows.length === 12 && !p2.more && new Set([...p1.rows, ...p2.rows].map((r: any) => r.id)).size === 52, 'tải tiếp từng trang, không sót không trùng');
  const re: any = new HistoryService(db.prisma, data, agents), q = db.st.reads; await re.overview(); await re.overview(); ok(db.st.reads === q + 1, 'mở trang nhiều lần chỉ đọc database một lần');
  const bad = fakeDb(), sick: any = new HistoryService(bad.prisma, data, agents); bad.versions.push({ id: 'v', version: '7', model: 'm' }); run(25, false).forEach((r, i) => bad.reports.push({ id: `${i}`, runId: `${i}`, versionId: 'v', createdAt: new Date(r.asOf * 1000), asOf: new Date(r.asOf * 1000), price: 4000, level: 'CAO', lean: 1, by: 'AI', ret1: -1, ret3: -1, ret5: -1, outcome: 'SAI', resolvedAt: new Date(0) }));
  ok((await sick.brake()).stop && /đoán sai hướng nhiều hơn hẳn/.test(agents.doubt()!), 'bị phanh thì báo cáo trên trang Hôm nay có lời nhắc');
  Date.now = real; process.exit();
})();
