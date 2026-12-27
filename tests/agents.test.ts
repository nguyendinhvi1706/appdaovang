/** Agent: hạn giờ, thử lại, soát dữ liệu, chặn kết quả sai, lịch chạy, sổ nhật ký, và ranh giới với bot */
import { existsSync, readFileSync } from 'fs';
import { dirname, join, relative, resolve } from 'path';
import { analyze } from '../apps/api/src/analysis/analyze';
import type { Analysis } from '../apps/api/src/analysis/types';
import { Agent, AgentResult, runStep } from '../apps/api/src/agents/agent';
import { AgentsService } from '../apps/api/src/agents/agents.service';
import { Closed, DataAgent, DataOut, DataSource } from '../apps/api/src/agents/data.agent';
import { orchestrate } from '../apps/api/src/agents/orchestrator';
import { attemptOf, currentSlot, nextSlot, restUntil } from '../apps/api/src/agents/schedule';
import { TechnicalAgent } from '../apps/api/src/agents/technical.agent';
import { PROMPT_HASH } from '../apps/api/src/agents/prompts';
import { byAi } from '../apps/api/src/agents/report';
import { ReportAgent } from '../apps/api/src/agents/report.agent';
import { ResearchAgent } from '../apps/api/src/agents/research.agent';
import { ReviewAgent } from '../apps/api/src/agents/review.agent';
import { ValidationAgent } from '../apps/api/src/agents/validation.agent';
import { DAY, isOpen } from '../apps/api/src/data/calendar';
import { closedBy, Frames, group, READ } from '../apps/api/src/data/frames';
import { fakeBrain, noBrain } from './brain';
import { fakeDb } from './fake-db';
import { Candle, walk } from './walk';
import { goodAnswer } from './writer';
const ok = (c: boolean, m: string) => { console.log(c ? 'ok -' : 'FAIL -', m); if (!c) process.exitCode = 1; };
const at = (iso: string) => Date.parse(`${iso}Z`) / 1000, wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------- Khuôn agent ----------
const plain = (run: (n: number, x: number) => Promise<AgentResult<number>> | AgentResult<number>, limits = {}): Agent<number, number> & { tries: number } => ({
  id: 'data', version: '1', name: 'thử', task: '', tries: 0, limits: { timeoutMs: 60, maxCalls: 0, maxTokens: 0, retries: 1, ...limits },
  async run(x) { return run(++this.tries, x); }, log: (input, output) => ({ input, output }),
});
const fine = (n: number): AgentResult<number> => ({ status: 'OK', data: n * 2, issues: [] }), far = () => Date.now() + 60_000, busy = (ms: number) => { const t = Date.now(); while (Date.now() - t < ms); };
const runs = async (a: Agent<number, number>, deadline = far()) => runStep(a, 21, { deadline, pauseMs: 1 });

// ---------- Dữ liệu giả cho agent dữ liệu ----------
const NOW = at('2026-12-08T14:00:00');
const gold = walk(Infinity, 300, 9, { start: at('2025-10-01T00:00:00'), end: at('2027-01-08T00:00:00'), open: isOpen, price: 4000, vol: 3.5, trend: 0.05 });
const upTo = (t: number, n = 1200): Frames => { const c = gold.filter((x) => x.time + 300 <= t); return Object.fromEntries(READ.map((tf) => [tf, closedBy(group(c, tf), tf, t).slice(-n)])) as Frames; };
const BASE = upTo(NOW), macroNow: any = { time: '', fredConfigured: true, rates: { y10: null, real10: { last: { date: '2026-12-04', value: 1.8 }, change5dBp: 2, history: [] }, breakeven10: null, y2: null }, dxy: { value: 99, change5dPct: 0.1, history: [], source: 'ICE-6 cặp', asOf: '2026-12-08', fallback: false }, surprises: [], upcoming: [], recent: [], errors: [] };
const source = (o: Partial<Closed> = {}, more: Partial<DataSource> = {}) => { const calls = { macro: 0, cross: 0 }; return { calls, closed: async () => ({ at: NOW, late: 0, stored: true, frames: BASE, ...o }), cross: async () => { calls.cross++; return null; }, macro: async () => { calls.macro++; return macroNow; }, ...more }; };
const ctx = (now = NOW + 60) => ({ signal: new AbortController().signal, now: () => now * 1000, attempt: 1, until: now * 1000 + 30_000 }), look = (s: DataSource, now?: number) => new DataAgent(s).run({ until: NOW }, ctx(now));
const has = (r: AgentResult<DataOut>, code: string) => r.issues.some((i) => i.code === code);

(async () => {
  const good = await runs(plain((n, x) => fine(x)));
  ok(good.data === 42 && good.log.status === 'OK' && good.log.attempts === 1 && good.log.input === 21 && good.log.output === 42, 'chạy bình thường: trả kết quả và ghi đủ đầu vào, đầu ra');
  const second = await runs(plain((n, x) => { if (n === 1) throw new Error('mạng rớt'); return fine(x); }));
  ok(second.data === 42 && second.log.attempts === 2 && !second.log.error, 'hỏng lần đầu: tự thử lại một lần');
  const dead = plain(() => { throw new Error('mạng rớt'); }), d = await runs(dead);
  ok(d.data === null && d.log.status === 'LOI' && dead.tries === 2 && d.log.error === 'mạng rớt', 'hỏng cả hai lần: báo lỗi, không thử mãi');
  const hang = await runs(plain(() => new Promise(() => {})));
  ok(hang.log.status === 'LOI' && /Chạy quá/.test(hang.log.error!) && hang.log.ms < 1000, 'treo thì bị ngắt đúng hạn giờ');
  const hog = await runs(plain((n, x) => { busy(90); return fine(x); }));
  ok(hog.log.status === 'LOI' && /Chạy quá/.test(hog.log.error!), 'tính liền một mạch quá hạn giờ cũng bị coi là hỏng');
  const spent = plain((n, x) => fine(x)), s = await runs(spent, Date.now() - 1);
  ok(s.log.status === 'LOI' && spent.tries === 0, 'cả lượt đã hết giờ thì không chạy bước mới');
  const greedy = await runs(plain((n, x) => ({ ...fine(x), usage: { calls: 1, tokens: 900 } })));
  ok(greedy.log.calls === 1 && greedy.log.tokens === 900 && greedy.log.issues.some((i) => i.code === 'VUOT_MUC'), 'agent bằng code mà gọi AI thì bị ghi là vượt mức');
  const blocked = await runs(plain(() => ({ status: 'LOI', data: 1, issues: [{ level: 'CHAN', code: 'X', text: 'nến quá cũ' }] })));
  ok(blocked.data === null && blocked.log.error === 'nến quá cũ' && blocked.log.attempts === 2, 'agent tự báo lỗi thì không trả số liệu cho bước sau');

  // ---------- Agent dữ liệu ----------
  const src = source(), clean = await look(src);
  ok(clean.status === 'OK' && !clean.issues.length && !clean.data!.doubts.length && clean.data!.score === 100 && src.calls.macro === 1, 'nến sạch, vĩ mô đủ: không cảnh báo gì');
  const gap = BASE['15m'].filter((c, i) => i < 900 || i > 960), holes = await look(source({ frames: { ...BASE, '15m': gap } }));
  ok(holes.status === 'THIEU' && has(holes, 'NEN_LOI') && holes.data!.doubts.length === 2 && holes.data!.score! < 98, `thiếu 61 nến: ${holes.issues[0].text}`);
  const off = BASE['4h'].map((c, i, l) => (i === l.length - 3 ? { ...c, high: c.high + 5 } : c)), split = await look(source({ frames: { ...BASE, '4h': off } }));
  ok(has(split, 'LECH_KHUNG') && split.data!.doubts.length === 1, 'nến 4 giờ sai một đỉnh: lộ ra khi gộp lại từ nến 15 phút');
  const late = await look(source({ late: 20 * 60 })), old = await look(source({ late: 3 * 3600 }));
  ok(has(late, 'TRE') && late.data!.doubts.length === 1 && old.status === 'LOI' && old.data === null && has(old, 'QUA_CU'), 'trễ 20 phút thì cảnh báo, trễ 3 giờ thì dừng');
  const bare = await look(source({ stored: false })), wide = await look(source({}, { cross: async () => ({ pct: 0.6, far: true }) }));
  ok(has(bare, 'NGOAI_KHO') && bare.data!.doubts.length === 1 && has(wide, 'LECH_NGUON') && wide.data!.doubts.length === 1, 'không có kho hoặc hai nguồn giá lệch nhau: ghi nghi ngờ');
  const none = await look(source({}, { macro: async () => { throw new Error('FRED chết'); } }));
  ok(none.status === 'THIEU' && has(none, 'KHONG_VI_MO') && !none.data!.doubts.length && none.data!.macro === null, 'vĩ mô hỏng: đi tiếp chỉ với giá, không nghi ngờ phần giá');
  const stale = await look(source({}, { macro: async () => ({ ...macroNow, rates: { ...macroNow.rates, real10: { last: { date: '2026-11-20', value: 1.8 }, change5dBp: 2, history: [] } } }) }));
  ok(has(stale, 'LOI_SUAT_CU'), 'lợi suất quá một tuần: nói rõ là số cũ');
  const replay = source(), again = await look(replay, NOW + 30 * DAY);
  ok(replay.calls.macro === 0 && replay.calls.cross === 0 && again.data!.macro === null && again.status === 'OK', 'chạy lại một ngày cũ: không lấy vĩ mô và giá của hôm nay');
  const short = await look(source({ frames: { ...BASE, '1d': BASE['1d'].slice(-90) } }));
  ok(short.status === 'LOI' && has(short, 'IT_NEN'), `ít nến quá thì dừng: ${short.issues[0].text}`);

  // ---------- Bộ điều phối ----------
  const agents = (x: DataSource, brain = noBrain(), news: any = async () => []) => ({ data: new DataAgent(x), technical: new TechnicalAgent(), research: new ResearchAgent({ news }, brain), validation: new ValidationAgent(), report: new ReportAgent(brain), review: new ReviewAgent() }), order: string[] = [];
  const full = await orchestrate(agents(source()), NOW, { deadline: far(), now: () => (NOW + 60) * 1000, onStart: (a) => { order.push(a); }, onStep: (l, n) => { order.push(`${l.agent}:${n}`); } });
  ok(full.ok && order.join() === 'data,data:1,technical,technical:2,research,research:3,validation,validation:4,report,report:5,validation,validation:6' && full.validation!.verdict !== 'CHAN' && full.report!.title === full.analysis!.text, `năm agent chạy lần lượt sáu bước: ${full.validation!.verdict}, ${full.analysis!.text}`);
  const size = JSON.stringify(full.steps).length;
  ok(size < 26_000 && !JSON.stringify(full.steps[0]).includes('"open"') && (full.steps[0].output as any).print.length === 12, `nhật ký một lượt ${(size / 1000).toFixed(1)} KB, giữ dấu vân tay của nến thay vì chép cả nghìn nến`);
  // Lưới cuối: agent Báo cáo có hỏng hay làm sai thì bản cuối vẫn phải đúng
  const swap = (o: object) => orchestrate(Object.assign(agents(source()), o) as any, NOW, { deadline: far(), now: () => (NOW + 60) * 1000, pauseMs: 1 }), fake = (id: string, run: (x: any) => any) => ({ id, version: '1', name: id === 'report' ? 'Báo cáo' : 'Tin tức', task: '', limits: { timeoutMs: 500, maxCalls: 0, maxTokens: 0, retries: 0 }, run: async (x: any) => run(x), log: () => ({ input: null, output: null }) });
  const sly = await swap({ report: fake('report', (x) => ({ status: 'OK', issues: [], data: { ...byAi(x, { 'tom-tat': 'Vàng vừa chạm 9876.54 rồi quay đầu đi xuống trong phiên này.', gia: 'Giá đang nằm dưới các đường trung bình của khung ngày.', 'boi-canh': 'Bối cảnh chưa có gì thay đổi so với lần trước.' }, 'gia/lap-1'), drafts: [] } })) });
  ok(sly.ok && sly.report!.by === 'CODE' && /lần soát cuối/.test(sly.report!.reason!) && !JSON.stringify(sly.report).includes('9876.54') && sly.steps.map((x) => x.agent).join() === 'data,technical,research,validation,report,validation,validation', 'agent Báo cáo nộp bài có số lạ mà tưởng là đúng: lần soát cuối chặn, code viết bản khác rồi soát lại');
  const crash = await swap({ report: fake('report', () => { throw new Error('hỏng bất ngờ'); }) }), mute = await swap({ research: fake('research', () => { throw new Error('hỏng bất ngờ'); }) });
  ok(crash.ok && crash.report!.by === 'CODE' && crash.error === 'Báo cáo: hỏng bất ngờ' && mute.ok && !mute.error && mute.report!.missing.join() === 'tin tức', 'agent Báo cáo hoặc Tin tức hỏng hẳn: lượt chạy vẫn xong, vẫn có báo cáo, thiếu gì thì ghi rõ');
  const wall = await swap({ review: { ...fake('validation', (x) => ({ status: 'OK', issues: [], data: { verdict: 'CHAN', checks: [] } })), name: 'Kiểm tra báo cáo' } }), stop = await swap({ validation: { ...fake('validation', () => ({ status: 'OK', issues: [], data: { verdict: 'CHAN', checks: [], held: null } })), name: 'Kiểm tra' } });
  ok(wall.ok && wall.report === null && stop.ok && stop.report === null && stop.steps.slice(-2).every((x) => x.status === 'BO_QUA'), 'soát mãi không đạt, hoặc số liệu đã bị chặn từ trước: không hiện báo cáo nào');
  const lean500 = await orchestrate(agents(source({ stored: false, frames: upTo(NOW, 500) })), NOW, { deadline: far(), now: () => (NOW + 60) * 1000 });
  ok(lean500.ok && lean500.validation!.verdict === 'CANH_BAO' && lean500.analysis!.level !== 'CAO', 'kho nến đang tắt, chỉ có 500 nến mỗi khung: vẫn chạy trọn lượt, có cảnh báo');
  const cut = await orchestrate(agents(source({ late: 9999 })), NOW, { deadline: far(), pauseMs: 1 });
  ok(!cut.ok && cut.steps.map((x) => x.status).join() === 'LOI,BO_QUA,BO_QUA,BO_QUA,BO_QUA,BO_QUA' && !cut.report && /^Dữ liệu: Nến mới nhất trễ 167 phút/.test(cut.error!), `bước dữ liệu hỏng thì các bước sau không chạy: ${cut.error}`);

  // ---------- Kiểm tra: cài lỗi vào kết quả, lỗi nào cũng phải bị chặn ----------
  const data: DataOut = { at: NOW, frames: BASE, macro: null, doubts: [], score: 100, late: 0, stored: true }, honest = analyze(data), check = async (a: Analysis, x = data) => (await new ValidationAgent().run({ data: x, analysis: a })).data!;
  const edit = (f: (a: Analysis) => void) => { const a: Analysis = JSON.parse(JSON.stringify(honest)); f(a); return a; }, first = (a: Analysis) => a.findings[0].reasons[0];
  ok((await check(honest)).verdict !== 'CHAN', 'kết quả thật thì không bị chặn');
  const tail = BASE['15m'][BASE['15m'].length - 1], plants: [string, string, Analysis, DataOut?][] = [
    ['tuong-lai', 'nến đóng sau lúc phân tích', honest, { ...data, frames: { ...BASE, '15m': [...BASE['15m'], { ...tail, time: NOW }] } }],
    ['muc-gia', 'giá khác nến cuối', edit((a) => { a.price += 1; })],
    ['muc-gia', 'mức giá bịa ra', edit((a) => { a.levels.up[0] = a.price + 1234.56; })],
    ['con-so', 'sửa một con số trong lời văn', edit((a) => { first(a).text = first(a).text.replace(/\d+\.\d+/, '4321.09'); })],
    ['khoang', 'RSI 130', edit((a) => { a.nums.rsiD1 = 130; })],
    ['khoang', 'số rỗng', edit((a) => { a.nums.atrD1 = NaN; })],
    ['khoang', 'đỉnh nằm dưới giá', edit((a) => { a.levels.up = [BASE['4h'][0].low]; })],
    ['dem-lai', 'đổi chiều kết luận', edit((a) => { a.lean = a.lean > 0 ? -1 : 1; })],
    ['dem-lai', 'nâng mức chắc chắn', edit((a) => { a.findings.forEach((f) => f.reasons.forEach((r) => { r.lean = 0; })); a.tally = { up: 0, down: 0, flat: 11 }; a.level = 'CAO'; })],
    ['loi-van', 'khuyên vào lệnh', edit((a) => { a.notes.push('Bạn nên mua ngay.'); })],
    ['loi-van', 'hứa giá sẽ tăng', edit((a) => { a.findings[0].text = 'Vàng sẽ tăng mạnh'; })],
    ['loi-van', 'nói chắc chắn', edit((a) => { a.text = 'Chắc chắn vàng còn lên và lãi'; })],
  ];
  const missed: string[] = [];
  for (const [id, name, a, x] of plants) { const v = await check(a, x); if (v.verdict !== 'CHAN' || !v.checks.some((c) => c.id === id && c.result === 'CHAN')) missed.push(name); }
  ok(!missed.length, `cài ${plants.length} lỗi vào kết quả, chặn được cả ${plants.length}${missed.length ? `, lọt: ${missed.join('; ')}` : ''}`);
  const shaky = await check(analyze({ ...data, doubts: ['nến tới trễ'] }), { ...data, doubts: ['nến tới trễ'] });
  ok(shaky.verdict === 'CANH_BAO' && /nến tới trễ/.test(shaky.checks.find((c) => c.id === 'du-lieu')!.text), 'dữ liệu đáng ngờ: cảnh báo chứ không chặn');

  // ---------- Lịch ----------
  const vn = (s: string) => at(`${s}:00`) - 7 * 3600, key = (t: number) => currentSlot(t)?.key ?? null;
  ok(key(vn('2026-12-28T13:30')) === null && key(vn('2026-12-28T13:31')) === '2026-12-28 13:30' && key(vn('2026-12-28T16:29')) === '2026-12-28 13:30' && key(vn('2026-12-28T16:30')) === null && key(vn('2026-12-28T21:05')) === '2026-12-28 21:00', 'thứ Hai: chạy lúc 13:31 và 21:01, lỡ thì chạy bù trong 3 giờ');
  ok(key(vn('2026-12-26T13:35')) === null && key(vn('2026-12-27T21:05')) === null && key(vn('2026-12-25T21:05')) === null && key(vn('2027-03-26T13:31')) === null, 'cuối tuần, Giáng Sinh và Thứ Sáu Tuần Thánh thì nghỉ');
  ok(nextSlot(vn('2026-12-25T10:00')) === vn('2026-12-28T13:30') && nextSlot(vn('2026-12-28T13:30')) === vn('2026-12-28T21:00') && nextSlot(vn('2026-12-28T22:00')) === vn('2026-12-29T13:30'), 'lượt kế tiếp bỏ qua ngày nghỉ');
  const row = (slot: string, status: string, ago: number) => ({ slot, status, startedAt: new Date((vn('2026-12-28T14:00') - ago) * 1000) }), slot = { key: '2026-12-28 13:30', at: 0 }, try_ = (...r: any[]) => attemptOf(slot, r, vn('2026-12-28T14:00'));
  ok(try_() === '2026-12-28 13:30 #1' && try_(row('2026-12-28 13:30 #1', 'XONG', 900)) === null && try_(row('2026-12-28 13:30 #1', 'CHAY', 900)) === null, 'mỗi mốc chỉ chạy một lần');
  ok(try_(row('2026-12-28 13:30 #1', 'LOI', 100)) === null && try_(row('2026-12-28 13:30 #1', 'LOI', 400)) === '2026-12-28 13:30 #2' && try_(row('2026-12-28 13:30 #1', 'LOI', 900), row('2026-12-28 13:30 #2', 'LOI', 400)) === null, 'mốc bị hỏng: nghỉ 5 phút rồi chạy lại đúng một lần');
  ok(restUntil(vn('2026-12-28T22:14')) === null && restUntil(vn('2026-12-28T22:15')) === vn('2026-12-28T22:45') && restUntil(vn('2026-12-28T22:44')) === vn('2026-12-28T22:45') && restUntil(vn('2026-12-28T22:45')) === null, 'mùa đông: nghỉ từ 22:15 tới 22:45, quanh giờ ra lệnh 22:30');
  ok(restUntil(vn('2026-07-06T21:15')) === vn('2026-07-06T21:45') && restUntil(vn('2026-07-06T21:01')) === null && restUntil(vn('2026-12-26T22:30')) === null, 'mùa hè: nghỉ từ 21:15, lượt 21:00 vẫn kịp chạy');

  // ---------- Dịch vụ: chạy nhiều ngày trên máy chủ giả ----------
  let clock = vn('2026-12-08T10:00'); const realNow = Date.now; Date.now = () => clock * 1000;
  const world = { dead: false, calls: 0, loading: false };
  const paper = [['US weekly claims at 214K, forecast 223K', 2], ['Vàng thế giới tăng khi đồng USD suy yếu', 5], ['Fed holds rate steady, Powell cites inflation', 9]].map(([title, h]) => ({ title: title as string, description: '', source: 'Báo thử', link: `https://tin.thu/${h}`, h: h as number }));
  const boot = (db = fakeDb()) => {
    const closed = async (until: number) => { world.calls++; if (world.dead) throw new Error('kho chết'); const t = Math.floor(until / 900) * 900; return { at: t, late: 0, stored: true, frames: upTo(t) }; };
    const svc: any = new AgentsService(db.prisma, { closed, cross: async () => null, get settled() { return !world.loading; }, brief: () => ({ kho: 'XONG', ghiToi: '2026-12-07', chatLuong: 100 }), trouble: async () => null } as any,
      { snapshot: async () => macroNow, peek: () => macroNow, calendar: async () => week } as any, { news: async () => paper.map(({ h, ...n }) => ({ ...n, pubDate: new Date((clock - h * 3600) * 1000).toISOString() })), newsStatus: () => ({ A: 5, B: 'HTTP 403', C: 4, D: 9 }) } as any);
    for (const k of ['log', 'warn', 'error']) svc.log[k] = () => {};
    const settle = async () => { for (let i = 0; i < 400 && svc.running; i++) await wait(10); };
    return { db, svc, settle, tick: async () => { await svc.tick(); await settle(); } };
  };
  const slow = globalThis.setTimeout; (globalThis as any).setTimeout = (f: any, ms: number, ...a: any[]) => slow(f, ms >= 1000 && ms <= 2000 ? 1 : ms, ...a); // các quãng nghỉ trước khi thử lại
  const go = async (x: ReturnType<typeof boot>, to: number, by = 60) => { while (clock < to) { clock += by; await x.tick(); } };

  const week: any[] = [['2026-12-08T13:30:00.000Z', 'JOLTS Job Openings', 'High', '7.1M'], ['2026-12-10T13:30:00.000Z', 'CPI m/m', 'High', '0.3%'], ['2026-12-10T15:00:00.000Z', 'Final Wholesale Inventories m/m', 'Low', '']].map(([time, title, impact, forecast]) => ({ time, title, impact, forecast, previous: '', country: 'USD' }));
  const one = boot(); world.loading = true; await one.tick();
  ok(one.db.runs.length === 0, 'kho nến đang nạp dở: đợi nạp xong mới chạy');
  world.loading = false; await one.tick();
  ok(one.db.runs.length === 1 && one.db.runs[0].trigger === 'DAU' && one.db.runs[0].status === 'XONG' && one.db.steps.length === 6 && one.db.reports.length === 1, 'chưa có lượt nào: tự chạy lượt đầu để trang không trống');
  const saved = one.db.runs[0];
  ok(saved.verdict && saved.level && saved.price > 0 && +saved.asOf === (vn('2026-12-08T09:45')) * 1000 && saved.version === 'local' && saved.endedAt, `sổ ghi đủ: ${saved.verdict}, ${saved.text}, số liệu tới 09:45`);
  const reads = one.db.st.reads, writes = one.db.st.writes, asked = world.calls;
  await go(one, vn('2026-12-08T13:30'), 600);
  ok(one.db.st.reads === reads && one.db.st.writes === writes && world.calls === asked && one.db.runs.length === 1, 'cả buổi sáng không có việc: không đụng database, không gọi nguồn giá');
  await go(one, vn('2026-12-08T22:00'), 120);
  ok(one.db.runs.length === 3 && one.db.runs.slice(1).map((r) => `${r.trigger} ${r.slot}`).join() === 'LICH 2026-12-08 13:30 #1,LICH 2026-12-08 21:00 #1' && one.db.runs.every((r) => r.status === 'XONG'), 'trong ngày chạy đúng hai lượt theo lịch');

  // Bấm tay
  const press = async (x = one) => { try { const r = await x.svc.runNow(); await x.settle(); return r.id as string; } catch (e: any) { return `${e.status} ${e.message}`; } };
  const p = [await press(), await press(), await press(), await press()];
  ok(p.slice(0, 3).every((x) => /^r\d+$/.test(x)) && /^429 Hôm nay đã chạy tay đủ 3 lượt/.test(p[3]), `bấm tay tối đa 3 lượt mỗi ngày: ${p[3]}`);
  clock = vn('2026-12-09T00:10'); const both = await Promise.all([one.svc.runNow().then(() => 'chạy', (e: any) => e.message), one.svc.runNow().then(() => 'chạy', (e: any) => e.message)]); await one.settle();
  ok(both.filter((x) => x === 'chạy').length === 1 && both.some((x) => /Đang có một lượt chạy/.test(x)), 'sang ngày mới bấm lại được, bấm hai lần liền thì chỉ một lượt chạy');
  world.dead = true; const broke = await press(); world.dead = false;
  const lastRun = one.db.runs.find((r) => r.id === broke)!;
  ok(lastRun.status === 'LOI' && lastRun.error === 'Dữ liệu: kho chết' && one.db.steps.filter((s) => s.runId === broke).map((s) => `${s.agent} ${s.status} ${s.attempts}`).join() === 'data LOI 2,technical BO_QUA 0,research BO_QUA 0,validation BO_QUA 0,report BO_QUA 0,validation BO_QUA 0' && (await one.svc.overview()).manual.used === 1, 'lượt hỏng: ghi rõ bước nào hỏng, đã thử mấy lần, và không trừ vào số lượt bấm tay');
  const real = one.svc.agents.technical.log; one.svc.agents.technical.log = () => { throw new Error('ghi nhật ký hỏng'); }; clock += 60; const odd = await press(); one.svc.agents.technical.log = real;
  const oddRun = one.db.runs.find((r) => r.id === odd)!; ok(oddRun.status === 'LOI' && oddRun.error === 'Bộ điều phối: ghi nhật ký hỏng' && !one.svc.running, 'bộ điều phối hỏng bất ngờ: vẫn ghi đúng lý do và không kẹt ở "đang chạy"');
  const view = await one.svc.overview();
  ok(view.latest.run.id !== broke && view.latest.analysis.findings.length === 5 && view.runs[0].id === odd && view.runs[1].id === broke && view.agents.length === 5 && view.agents.every((a: any) => a.last.status), 'trang Agent vẫn hiện lượt tốt gần nhất, danh sách có cả lượt hỏng');
  clock = vn('2026-12-09T22:20');
  ok(/^409 Agent nghỉ quanh giờ ra lệnh phiên Mỹ. Chạy lại được từ 22:45/.test(await press()), 'quanh giờ ra lệnh phiên Mỹ thì không cho chạy');

  // Công tắc
  clock = vn('2026-12-10T10:00'); await one.svc.setOff(true); const before = one.db.runs.length;
  await go(one, vn('2026-12-10T21:30'), 600);
  ok(one.db.runs.length === before && /^409 Agent đang tắt/.test(await press()) && (await one.svc.overview()).next === null && one.svc.brief().tat, 'tắt công tắc: không chạy theo lịch, không bấm tay được');
  const re = boot(one.db); ok((await re.svc.overview()).off === true && (await re.svc.overview()).latest.analysis.text === view.latest.analysis.text, 'khởi động lại: vẫn đang tắt, vẫn còn kết quả cũ');
  await re.svc.setOff(false); await re.tick();
  ok(re.db.runs.length === before + 1 && re.db.runs[before].slot === '2026-12-10 21:00 #1', 'bật lại lúc 21:30: chạy bù lượt 21:00');

  // Máy chủ tắt ngang giữa lượt
  clock = vn('2026-12-11T13:33'); const half = boot(); half.db.runs.push({ id: 'cu', trigger: 'LICH', slot: '2026-12-11 13:30 #1', status: 'CHAY', startedAt: new Date((clock - 60) * 1000), version: 'x' });
  await half.tick(); ok(half.db.runs.length === 1 && half.db.runs[0].status === 'CHAY', 'lượt đang chạy ở máy chủ kia: để yên');
  await go(half, vn('2026-12-11T13:45'));
  ok(half.db.runs[0].status === 'LOI' && /khởi động lại giữa chừng/.test(half.db.runs[0].error) && half.db.runs.length === 2 && half.db.runs[1].slot === '2026-12-11 13:30 #2' && half.db.runs[1].status === 'XONG', 'máy chủ tắt ngang giữa lượt: đánh dấu lỗi rồi chạy lại đúng mốc đó');

  // Hai máy chủ chồng nhau lúc cập nhật app
  clock = vn('2026-12-11T21:01'); const twin = fakeDb(), A = boot(twin), B = boot(twin); await A.svc.overview(); await B.svc.overview();
  await Promise.all([A.svc.tick(), B.svc.tick()]); await A.settle(); await B.settle(); await A.tick(); await B.tick();
  ok(twin.runs.filter((r) => r.slot?.startsWith('2026-12-11 21:00')).length === 1, 'hai máy chủ cùng thức lúc 21:01: chỉ một bên chạy mốc đó');

  // Database rớt lúc ghi
  clock = vn('2026-12-14T21:02'); const flaky = boot(); await flaky.svc.overview(); flaky.db.st.failWrites = 3; await flaky.tick();
  ok((await flaky.svc.overview()).latest?.analysis?.findings.length === 5, 'database rớt giữa lượt: kết quả vẫn hiện từ RAM, lượt chạy không hỏng theo');
  const found = await one.svc.detail(one.db.runs[1].id).catch(() => null), lost = await one.svc.detail('khong-co').catch((e: any) => e.status);
  ok(found?.steps.length === 6 && found.run.slot === '2026-12-08 13:30 #1' && lost === 404, 'mở lại được nhật ký của một lượt cũ');

  // Báo cáo: lưu, hiện, mở lại, và lượng AI đã dùng
  const day1 = await flaky.svc.today();
  ok(day1.report?.body.parts.length === 3 && day1.report.body.by === 'CODE' && /khoá AI/.test(day1.report.body.reason) && flaky.db.reports.length === 0, 'database rớt lúc ghi báo cáo: trang Hôm nay vẫn có báo cáo để đọc');
  const kept = one.db.reports.find((r) => r.runId === saved.id)!, byHand = one.db.versions.filter((v) => v.model === 'code');
  ok(kept.by === 'CODE' && kept.text === saved.text && kept.price === saved.price && +kept.asOf === +saved.asOf && kept.body.parts.length === 3 && kept.calls === 0 && kept.resolvedAt === undefined && byHand.length === 1 && byHand[0].name === 'bao-cao' && byHand[0].hash === PROMPT_HASH && one.db.reports.every((r) => r.versionId === byHand[0].id), `mỗi lượt chạy xong có một báo cáo, ${one.db.reports.length} bài dùng chung một dòng phiên bản`);
  ok(one.db.reports.length === one.db.runs.filter((r) => r.status === 'XONG' && r.verdict !== 'CHAN').length, 'lượt hỏng thì không có báo cáo');
  clock = vn('2026-12-14T10:00'); const smart = boot(); let talks = 0;
  smart.svc.brain.closed = () => null; smart.svc.brain.ask = async function (q: any) { this.count++; return { text: goodAnswer(q.messages, talks++), model: 'gia/lap-1', tokens: 900 }; };
  for (const d of [15, 16, 17, 18]) for (const h of ['13:32', '21:02']) { clock = vn(`2026-12-${d}T${h}`); await smart.tick(); }
  const seenNow = await smart.svc.today(), ids = smart.db.reports.map((r) => r.id).reverse();
  ok(seenNow.report.id === ids[0] && seenNow.older.map((r: any) => r.id).join() === ids.slice(1, 6).join() && seenNow.older[0].title && !('body' in seenNow.older[0]), `trang Hôm nay có báo cáo mới nhất và ${seenNow.older.length} báo cáo trước đó, theo đúng thứ tự`);
  ok(seenNow.report.body.by === 'AI' && seenNow.report.model === 'gia/lap-1' && seenNow.report.calls === 2 && seenNow.report.tokens === 1800 && smart.db.versions.length === 1 && seenNow.report.body.points.some((x: any) => x.kind === 'TIN' && x.sources[0].url === 'https://tin.thu/5'), 'báo cáo do AI viết: ghi đúng model, số lần gọi, và tin nào cũng có đường dẫn');
  ok(seenNow.events.rows.every((e: any) => e.name && e.t) && seenNow.status.map((x: any) => x.id).join() === 'gia,kho,vi-mo,tin,agent,ai' && /3 trên 4 nguồn đọc được, hỏng B/.test(seenNow.status[3].text), `trạng thái: ${seenNow.status[3].text}; ${seenNow.status[5].text}`);
  const readsNow = smart.db.st.reads; await smart.svc.today(); await smart.svc.report(ids[3]); const quietly = smart.db.st.reads === readsNow, deep = boot(smart.db);
  ok(quietly && (await deep.svc.today()).report.id === ids[0], 'mở trang Hôm nay và báo cáo gần đây chỉ đọc RAM; khởi động lại vẫn còn báo cáo');
  ok(deep.svc.brain.used() === smart.svc.brain.used() && deep.svc.brain.used() === (await smart.svc.overview()).ai.used, `khởi động lại: nhớ đúng số lần đã gọi AI hôm nay (${deep.svc.brain.used()})`);
  smart.svc.reports.push(...Array.from({ length: 20 }, () => smart.svc.reports[0])); clock = vn('2026-12-21T13:32'); await smart.tick();
  ok(smart.svc.reports.length === 14 && smart.svc.reports[0].id === smart.db.reports.at(-1).id, 'RAM chỉ giữ 14 báo cáo gần nhất');
  for (let i = 0; i < 9; i++) smart.db.reports.unshift({ ...smart.db.reports[0], id: `xua${i}`, runId: `x${i}`, createdAt: new Date(+smart.db.reports[0].createdAt - 86400_000) });
  ok((await deep.svc.report('xua8')).body.title && (await deep.svc.report('khong-co').catch((e: any) => e.status)) === 404, 'báo cáo cũ hơn thì đọc từ database, mã sai thì báo không tìm thấy');

  // Bản code mới trên một database đã có lượt chạy của bản cũ
  clock = vn('2026-12-22T10:00'); const upgraded = boot(); upgraded.db.runs.push({ id: 'cu', trigger: 'LICH', slot: '2026-12-21 21:00 #1', status: 'XONG', startedAt: new Date((clock - 13 * 3600) * 1000), version: 'ban-cu' }); world.dead = true;
  await go(upgraded, clock + 600); world.dead = false; await go(upgraded, clock + 600);
  ok(upgraded.db.runs.length === 2 && upgraded.db.runs[1].trigger === 'DAU' && upgraded.db.runs[1].status === 'LOI', 'bản mới lên mà chưa có báo cáo nào: tự chạy một lượt, hỏng thì không chạy đi chạy lại');
  clock = vn('2026-12-22T21:02'); await upgraded.tick(); clock = vn('2026-12-23T10:00'); const same = boot(upgraded.db); await go(same, clock + 300);
  ok(same.db.runs.length === 3 && same.db.reports.length === 1, 'khởi động lại mà lời dặn AI không đổi: giữ báo cáo cũ, không viết lại');
  for (const r of same.db.runs) r.version = 'ban-cu'; same.db.versions[0].version = '0'; const renewed = boot(same.db); let room = false; renewed.svc.brain.room = (n: number) => room && n === 3; await go(renewed, clock + 300);
  ok(renewed.db.runs.length === 3 && renewed.db.reports.length === 1, 'lời dặn AI đổi mà hôm nay không còn đủ lượt AI cho một bài: giữ bài cũ, đợi tới lúc đủ');
  room = true; await go(renewed, clock + 300);
  ok(renewed.db.runs.length === 4 && renewed.db.runs[3].trigger === 'DAU' && renewed.db.reports.length === 2 && renewed.db.versions.length === 2 && (await renewed.svc.today()).report.id === renewed.db.reports[1].id, 'lời dặn AI đổi: tự viết lại đúng một bản để không hiện mãi bài do lời dặn cũ viết');
  Date.now = realNow; globalThis.setTimeout = slow;

  // ---------- Ranh giới: agent không có đường nào tới bot, tài khoản MT5 hay Telegram ----------
  const root = resolve(__dirname, '../apps/api/src'), seen = new Set<string>(), walkIn = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const m of readFileSync(file, 'utf8').matchAll(/^(?:import|export)\s+(?!type\b)[^;'"]*?from\s+'(\.[^']+)'|require\(['"](\.[^'"]+)['"]\)|import\(['"](\.[^'"]+)['"]\)/gm)) {
      const base = join(dirname(file), m[1] ?? m[2] ?? m[3]), hit = [`${base}.ts`, join(base, 'index.ts')].find(existsSync);
      if (hit) walkIn(hit); else throw new Error(`không tìm thấy ${base}`);
    }
  };
  for (const f of ['agents/agents.module.ts', 'agents/agents.controller.ts', 'agents/agents.service.ts', 'analysis/analyze.ts']) walkIn(join(root, f));
  const reached = [...seen].map((f) => relative(root, f)), forbidden = reached.filter((f) => /^(mt5-|telegram\/|journal\/|daily\/(?!us-open\.ts)|ai\/ai\.)/.test(f));
  ok(reached.length > 25 && reached.includes('agents/orchestrator.ts') && !forbidden.length, `từ agent đi hết ${reached.length} file mà không gặp bot, tài khoản MT5, sổ lệnh hay Telegram${forbidden.length ? `: ${forbidden.join(', ')}` : ''}`);
  const own = reached.filter((f) => /^(agents|analysis)\//.test(f)), code = (f: string) => readFileSync(join(root, f), 'utf8'), doors = own.filter((f) => /^import (?!type)[^;]*from '\.\.\/ai\/llm'/m.test(code(f)));
  ok(!own.some((f) => /\bfetch\(|https?:\/\/[a-z]/i.test(code(f))) && doors.join() === 'agents/brain.ts', `code của agent không tự gọi mạng, và chỉ gọi AI qua đúng một cửa: ${doors.join()}`);
})();
