/** Dịch vụ chấm mô hình: tự chấm lúc rảnh, giữ sổ điểm, bấm chấm lại, giấu điểm của mô hình gian lận, và biết dừng khi máy chủ không kham nổi */
import { ComputeService, Stopped } from '../apps/api/src/compute/compute.service';
import { toBlocks } from '../apps/api/src/data/block';
import { currentOrNext, dayOf, DAY, isOpen, lastClosed, session } from '../apps/api/src/data/calendar';
import { group } from '../apps/api/src/data/frames';
import { cheats } from '../apps/api/src/evaluation/cheats';
import { evaluateAll } from '../apps/api/src/evaluation/evaluate';
import { EvaluationService } from '../apps/api/src/evaluation/evaluation.service';
import { MODELS } from '../apps/api/src/evaluation/registry';
import { SPLITS } from '../apps/api/src/evaluation/split';
import { DATA_TO } from '../apps/api/src/evaluation/world';
import { fakeDb } from './fake-db';
import { codeOf, reach, TRADING } from './imports';
import { walk } from './walk';
const ok = (c: boolean, m: string) => { console.log(c ? 'ok -' : 'FAIL -', m); if (!c) process.exitCode = 1; };
const at = (iso: string) => Date.parse(`${iso}Z`) / 1000, str = (x: unknown) => JSON.stringify(x);
const fails = (p: Promise<any>) => p.then(() => null, (e) => e), until = async (f: () => boolean) => { for (let k = 0; k < 3000 && !f(); k++) await new Promise((r) => setTimeout(r, 10)); return f(); };

SPLITS.splice(0, 3, { id: 'hoc', name: 'Học', from: '2024-01-02', to: '2025-06-30' }, { id: 'xac-thuc', name: 'Xác thực', from: '2025-07-01', to: '2026-02-27' }, { id: 'kiem-thu', name: 'Kiểm thử', from: '2026-03-02', to: '2026-12-03' });
const gold = walk(Infinity, 300, 8, { start: at('2024-01-01T23:00:00'), end: at('2027-01-20T00:00:00'), open: isOpen, price: 2000, vol: 4, trend: 0.05 });
let clock = at('2026-12-27T11:00:00'); // Chủ nhật, thị trường nghỉ
Date.now = () => clock * 1000;

/** Kho nến giả: chỉ đúng những gì dịch vụ cần */
function store() {
  const st = { ready: true, bars: gold, late: false, sessions: 0, history: 0 };
  const data: any = {
    hasHistory: async () => st.ready,
    history: async (to: number) => { st.history++; if (!st.ready) return null; const c = st.bars.filter((x) => x.time < to); return { d1: toBlocks(group(c, '1d'), '1d'), m15: toBlocks(group(c, '15m'), '15m'), m5: toBlocks(c.filter((x) => x.time >= at('2025-10-01T21:00:00')), '5m') }; },
    sessions: async (from: number) => { st.sessions++; const last = lastClosed(clock).day - (st.late ? 1 : 0), c = st.bars.filter((x) => dayOf(x.time) >= from && dayOf(x.time) <= last); return { d1: group(c, '1d'), m15: group(c, '15m') }; },
    running: async () => { const c = isOpen(clock) ? st.bars.filter((x) => x.time <= clock && dayOf(x.time) === dayOf(clock)) : []; return c.length ? { day: dayOf(clock), high: Math.max(...c.map((x) => x.high)), low: Math.min(...c.map((x) => x.low)), last: c[c.length - 1].close, at: c[c.length - 1].time } : null; },
  };
  return { st, data };
}
/** Chấm ngay trên luồng này, để thêm được mô hình gian lận vào danh sách */
const direct = () => ({ n: 0, run(_: string, input: any, o: any) { this.n++; return new Promise((done, fail) => setTimeout(() => { try { done(evaluateAll(input, (d, n) => o.onProgress(d / n))); } catch (e) { fail(e); } }, 0)); } });
const make = (db = fakeDb(), s = store(), compute: any = direct()) => { const svc: any = new EvaluationService(db.prisma, s.data, compute); svc.log = { log() {}, warn() {}, error() {} }; return { svc, db, s, compute, tick: () => svc.tick() }; };
const pick = (o: any, id: string, version: string) => o.models.find((m: any) => m.id === id).versions.find((v: any) => v.version === version);

(async () => {
  // ---------- Tự chấm ----------
  const pool = new ComputeService(), a = make(fakeDb(), store(), pool);
  clock = at('2026-12-28T14:40:00'); // 09:40 New York, thứ Hai
  await a.tick();
  ok(!a.svc.job && !a.s.st.history && !a.db.st.writes, 'quanh giờ ra lệnh phiên Mỹ thì chưa chấm, cũng không đụng tới kho');
  clock = at('2026-12-28T06:35:00'); // 13:35 Việt Nam, agent đang chạy
  await a.tick();
  ok(!a.s.st.history, 'lúc agent chạy thì cũng nhường');
  clock = at('2026-12-27T11:00:00');
  const parts: number[] = [], spy = setInterval(() => a.svc.job && parts.push(a.svc.job.part), 5);
  await a.tick(); clearInterval(spy);
  ok(a.db.evals.length === 3 && a.db.versions.length === 3 && !a.svc.job && a.svc.error === null, 'máy chủ rảnh thì tự chấm ở luồng riêng, mỗi mô hình một dòng');
  ok(parts.some((x) => x > 0 && x < 1) && parts.every((x, k) => !k || x >= parts[k - 1]), 'có tiến độ trong lúc chấm');
  ok(a.db.evals.every((r) => r.opened && r.rows.length > 100 && r.body.rows === undefined && r.dataTo.getTime() === DATA_TO * 1000 && r.body.self.caught === 8) && a.db.versions.every((v) => v.model === 'code'), 'lưu đủ điểm, từng phiên và kết quả thử chuông, phần từng phiên để riêng');
  ok(a.db.versions.map((v) => `${v.name}@${v.version}:${v.hash}`).join() === 'bien-do@1:a30b5b668a67,bien-do@2:cb02a8ec963f,phien-my@1:d77891e4f37a', 'mỗi điểm gắn với đúng công thức đã chấm');
  ok([...a.db.settings.values()].join().endsWith('|0'), 'chấm xong thì xoá sổ đứt ngang');
  const quiet = str(a.db.st); await a.tick(); await a.tick();
  ok(str(a.db.st) === quiet && a.s.st.history === 1, 'đủ điểm rồi thì không chấm nữa, cũng không đánh thức database');

  // ---------- Màn hình ----------
  const o = await a.svc.overview(), v2 = pick(o, 'bien-do', '2'), rule = pick(o, 'phien-my', '1');
  ok(o.models.map((m: any) => `${m.id}:${m.opens}:${m.versions.map((v: any) => v.version).join('')}`).join() === 'bien-do:2:21,phien-my:1101:1', 'đếm đúng số lần tập kiểm thử bị mở, bản mới đứng trước');
  ok(v2.active && v2.score.parts.length === 3 && v2.score.against[0].version === '1' && v2.score.probes.length === 3 && v2.score.print && v2.score.rows === undefined && v2.score.self === undefined && v2.score.params === undefined, 'đủ số liệu cho màn hình, không gửi thừa');
  ok(rule.score.all.mine.n > 100 && rule.score.luck === Math.round(rule.score.edge.p * 1101 * 1e4) / 1e4 && v2.score.luck === Math.round(v2.score.edge.p * 2 * 1e4) / 1e4 && o.self.caught === 8 && o.data.sessions > 600 && o.gap === 22 && o.splits.length === 3, 'may rủi được nhân lên theo số lần mở tập kiểm thử');
  ok(o.next.date === '2026-12-28' && !o.next.running && o.live.n === 0 && o.next.recent.length === 30 && o.job === null && o.manual.no === null, 'có dự báo cho phiên tới');
  const seen = a.s.st.sessions; await a.svc.overview(); await a.svc.overview();
  ok(a.s.st.sessions === seen, 'mở trang nhiều lần thì chỉ đọc nến một lần');
  const csv = (await a.svc.csv('bien-do')).split('\r\n');
  ok(csv[0].endsWith('ban_1_pct,ban_2_pct') && csv.length === a.db.evals[1].rows.length + 2 && (await a.svc.csv('phien-my')).startsWith('ngay,tap,chieu') && (await fails(a.svc.csv('khong-co')))?.status === 404, 'xuất CSV được, mô hình lạ thì báo không có');
  ok(/^DAT|^CHUA_CHAC|^KEM/.test(a.svc.brief().ban['bien-do@2']) && / lenh /.test(a.svc.brief().ban['phien-my@1']) && a.svc.brief().dangCham === null, 'health có tóm tắt');

  // ---------- Khởi động lại ----------
  const b = make(a.db, a.s, pool);
  await b.tick();
  const o2 = await b.svc.overview();
  ok(a.s.st.history === 1 && str(o2.models) === str(o.models), 'khởi động lại thì đọc sổ cũ, không chấm lại');

  // ---------- Bấm chấm lại ----------
  ok((await b.svc.again()).ok && (await fails(b.svc.again()))?.status === 409, 'bấm chấm lại, đang chấm thì không cho bấm chồng');
  ok((await b.svc.overview()).job?.by === 'TAY' && await until(() => !b.svc.job), 'màn hình biết đang chấm');
  const s2 = pick(await b.svc.overview(), 'bien-do', '2').score;
  ok(a.db.evals.length === 3 && a.db.evals.every((r) => r.times === 2) && s2.times === 2 && s2.same && s2.print === v2.score.print, 'cùng dữ liệu thì ra đúng kết quả cũ, chỉ tăng số lần chấm');
  a.s.st.bars = gold.map((c, i) => (i === 9000 ? { ...c, high: c.high + 30 } : c)); clock += 3600;
  await b.svc.again(); await until(() => !b.svc.job);
  const s3 = pick(await b.svc.overview(), 'bien-do', '2').score;
  ok(a.db.evals.length === 6 && !s3.same && s3.times === 1 && s3.print !== s2.print && +s3.first === +s2.first && pick(await make(a.db).svc.overview(), 'bien-do', '2').score.same === false, 'dữ liệu khác đi thì ghi dòng mới và nói rõ là đã khác');
  a.s.st.bars = gold;
  await b.svc.again(); await until(() => !b.svc.job);
  ok((await fails(b.svc.again()))?.status === 429 && (await b.svc.overview()).manual.used === 3, 'mỗi ngày bấm tay nhiều nhất 3 lần');
  clock += DAY; ok((await b.svc.overview()).manual.used === 0, 'sang ngày mới thì bấm lại được');
  clock = at('2026-12-28T15:10:00'); const no = await fails(b.svc.again());
  ok(no?.status === 409 && /phiên Mỹ/.test(no.message) && /phiên Mỹ/.test((await b.svc.overview()).manual.no), 'quanh giờ ra lệnh thì không cho bấm, và nói rõ vì sao');
  clock = at('2026-12-27T11:00:00');

  // ---------- Mô hình gian lận lọt vào danh sách ----------
  const crook = { ...cheats([])[0], id: 'thu-nghiem', version: '1' } as any;
  MODELS.push(crook);
  const c = make(); await c.tick();
  const bad = (await c.svc.overview()).models.find((m: any) => m.id === 'thu-nghiem').versions[0].score;
  ok(bad.verdict === 'BI_CHAN' && !bad.probes[0].pass && bad.parts === undefined && bad.edge === undefined && bad.years === undefined, 'mô hình nhìn trước bị chặn: chỉ hiện lý do, không hiện điểm');
  ok((await fails(c.svc.csv('thu-nghiem')))?.status === 404, 'và không xuất được CSV');
  const own = c.db.evals.find((r) => c.db.versions.find((v) => v.id === r.versionId)!.version === '2')!, held = async (edit: (b: any) => void) => { const keep = str(own.body); edit(own.body); const x = await make(c.db).svc.overview(); own.body = JSON.parse(keep); return x; };
  const h1 = await held((b) => { b.probes[0].pass = false; }), h2 = await held((b) => { b.edge.gain = -1; }), h3 = await held(() => {});
  ok(h1.held === 'BI_CHAN' && h1.next === null && h2.held === 'KEM' && h2.next === null && h3.held === null && h3.next.usd > 0, 'chính mô hình đang dùng bị chặn hoặc không đạt thì cũng không được hiện dự báo');
  MODELS.pop();
  const after = make(c.db), left = await after.svc.overview();
  ok(left.models.length === 2 && !left.models.some((m: any) => m.id === 'thu-nghiem'), 'bỏ mô hình khỏi danh sách thì hết hiện');
  // Bản bị bỏ vẫn tính là một lần đã mở đề thi
  c.db.versions.push({ id: 'cu', name: 'bien-do', version: '0', model: 'code', hash: 'x' }); c.db.evals.push({ ...c.db.evals[0], id: 'cu', versionId: 'cu' });
  ok((await make(c.db).svc.overview()).models[0].opens === 3, 'bản cũ đã bỏ vẫn được tính là một lần mở tập kiểm thử');
  // Công thức đổi mà quên tăng số bản
  c.db.versions.find((v) => v.name === 'bien-do' && v.version === '2')!.hash = 'khac';
  const d = make(c.db), before = c.db.evals.length;
  ok(pick(await d.svc.overview(), 'bien-do', '2').score === null, 'điểm của công thức khác thì không gắn cho bản đang dùng');
  await d.tick(); ok(c.db.evals.length === before + 1 && pick(await d.svc.overview(), 'bien-do', '2').score.verdict !== 'BI_CHAN', 'và bản đó được chấm lại');

  // ---------- Trục trặc ----------
  const e = make(); e.s.st.ready = false;
  await e.tick(); clock += 240; await e.tick();
  ok(!e.db.st.writes && !e.compute.n && !e.svc.error, 'kho nến đang tắt thì chờ, không ghi gì vào database');
  e.s.st.ready = true; clock += 120; await e.tick();
  ok(e.db.evals.length === 3, 'kho bật lại thì chấm');
  const f = make(fakeDb(), store(), { n: 0, run() { this.n++; return Promise.reject(new Error('Luồng tính dừng đột ngột')); } });
  const tried: number[] = []; for (let k = 0; k < 60 * 12; k++) { const n = f.compute.n; await f.tick(); if (f.compute.n > n) tried.push(k); clock += 60; }
  ok(tried.join() === '0,30,150,630' && /dừng đột ngột/.test(f.svc.error) && !f.db.evals.length, `lỗi thì báo và thử lại thưa dần (phút ${tried.join(', ')})`);
  ok((await f.svc.overview()).error !== null && pick(await f.svc.overview(), 'bien-do', '2').score === null && (await f.svc.overview()).next !== null, 'chưa có điểm thì vẫn có dự báo');
  const g = make(fakeDb(), store(), { run: async (_: string, i: any, x: any) => { const r = evaluateAll(i, (p, n) => x.onProgress(p / n)); r.self = { of: 8, caught: 7, missed: ['Đếm lệch một phiên'] }; return r; } });
  await g.tick(); ok(!g.db.evals.length && /bỏ sót.*Đếm lệch/.test(g.svc.error), 'bộ dò bỏ sót một kẻ gian thì không ghi điểm nào');
  // Máy chủ bị tắt ngang giữa lúc chấm: luồng tính không bao giờ trả lời
  const h = fakeDb(), dead = { n: 0, run() { this.n++; return new Promise(() => {}); } };
  for (let k = 0; k < 5; k++) { const x = make(h, store(), dead); void x.tick(); await new Promise((r) => setTimeout(r, 40)); }
  const last = make(h, store()); await last.tick(); await last.tick();
  ok(dead.n === 3 && last.compute.n === 0 && /3 lần đều bị đứt/.test((await last.svc.overview()).error), 'chấm mà máy chủ bị tắt ngang 3 lần liền thì thôi tự chấm');
  await last.svc.again(); await until(() => !last.svc.job);
  ok(h.evals.length === 3 && last.svc.error === null, 'bấm tay thì vẫn chấm được, xong thì hết báo lỗi');
  const q = make(fakeDb(), store(), { run: () => Promise.reject(new Stopped('Máy chủ đang khởi động lại')) });
  await q.tick(); ok(q.svc.error === null && !q.svc.job && [...q.db.settings.values()].join().endsWith('|1'), 'máy chủ khởi động lại giữa chừng thì không báo lỗi, chỉ ghi nhớ một lần đứt');
  const z = make(); z.db.st.down = true; ok(!!(await fails(z.tick())) && !z.compute.n, 'mất database thì không chấm'); z.db.st.down = false; await z.tick(); ok(z.db.evals.length === 3, 'có database lại thì chấm');

  // ---------- Dự báo theo thời gian ----------
  const t = make(z.db); clock = at('2026-12-29T03:00:00'); // giữa phiên thứ Ba
  const p1 = await t.svc.overview();
  ok(p1.next.running && p1.next.date === '2026-12-29' && p1.next.done > 0 && p1.live.n === 1 && p1.live.mine > 0 && p1.live.by.length === 2, 'giữa phiên: có phần đã đi, và phiên đầu tiên chạy thật đã được chấm');
  clock = session(dayOf(clock))!.close + 600; t.s.st.late = true;
  const n1 = t.s.st.sessions, p2 = await t.svc.overview(); await t.svc.overview();
  ok(p2.next.waiting && p2.next.date === '2026-12-30' && t.s.st.sessions === n1 + 2, 'phiên vừa đóng mà nguồn giá chưa kịp gửi thì nói rõ, và lần sau đọc lại');
  t.s.st.late = false; const p3 = await t.svc.overview(), n2 = t.s.st.sessions; await t.svc.overview();
  ok(!p3.next.waiting && p3.live.n === 2 && p3.next.usd !== p2.next.usd && t.s.st.sessions === n2, 'có đủ nến thì dự báo mới, sau đó thôi đọc');
  t.s.data.sessions = async () => { throw new Error('nguồn giá hỏng'); }; clock = currentOrNext(clock).close + 60;
  const p4 = await t.svc.overview(); ok(p4.next === null && p4.models.length === 2 && pick(p4, 'bien-do', '2').score !== null, 'nguồn giá hỏng thì vẫn xem được bảng điểm');
  pool.onModuleDestroy();

  // ---------- Ranh giới ----------
  const reached = reach(['evaluation/evaluation.module.ts', 'evaluation/evaluation.controller.ts', 'evaluation/evaluation.service.ts', 'evaluation/evaluate.ts']), files = reached.filter((f) => f.startsWith('evaluation/')), bad2 = reached.filter((f) => TRADING.test(f) || f.startsWith('agents/') || f === 'ai/llm.ts');
  ok(files.length === 17 && !bad2.length, `phần chấm mô hình đi hết ${reached.length} file mà không gặp bot, tài khoản MT5, sổ lệnh, Telegram hay AI${bad2.length ? `: ${bad2.join(', ')}` : ''}`);
  ok(!files.some((f) => /\bfetch\(|https?:\/\/[a-z]/i.test(codeOf(f))), 'và không tự gọi mạng');
})();
