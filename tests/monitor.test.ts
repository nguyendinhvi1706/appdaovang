/** Giám sát: giả lập sáu sự cố, mỗi sự cố nhắn đúng một lần; phanh chung; không để lộ chuyện của người này cho người khác */
import { AgentsService } from '../apps/api/src/agents/agents.service';
import { DailyService } from '../apps/api/src/daily/daily.service';
import { PrefsService } from '../apps/api/src/daily/prefs.service';
import { holiday, session } from '../apps/api/src/data/calendar';
import { DataService } from '../apps/api/src/data/data.service';
import { IncidentLog } from '../apps/api/src/data/incidents';
import { EvaluationService } from '../apps/api/src/evaluation/evaluation.service';
import { liveOf } from '../apps/api/src/evaluation/forecast';
import { ACTIVE } from '../apps/api/src/evaluation/registry';
import { brake, MIN_LIVE } from '../apps/api/src/evaluation/brake';
import { due } from '../apps/api/src/monitor/checks';
import { MonitorService } from '../apps/api/src/monitor/monitor.service';
import { cleanHistory, LiveData, slump } from '../apps/api/src/mt5-live/mt5-live.types';
import { dayNo, rng } from '../apps/api/src/evaluation/world';
import { fakeDb } from './fake-db';
import { codeOf, reach, TRADING } from './imports';
const ok = (c: boolean, m: string) => { console.log(c ? 'ok -' : 'FAIL -', m); if (!c) process.exitCode = 1; };
const vn = (s: string) => Date.parse(`${s}:00Z`) - 7 * 3600_000;

// ---------- Phanh ----------
const r = rng(4), flip = (p: number, n: number) => Array.from({ length: n }, () => (r() < p ? 1 : -1));
ok(!brake([]).stop && !brake(Array(MIN_LIVE - 1).fill(-1)).stop && brake(Array(MIN_LIVE).fill(-1)).stop && !brake(Array(60).fill(1)).stop, `chưa đủ ${MIN_LIVE} lần thì chưa phanh, đủ rồi mà lần nào cũng kém thì phanh`);
const ever = (p: number) => { let k = 0; for (let t = 0; t < 400; t++) { const v = flip(p, 250); for (let n = MIN_LIVE; n <= 250; n++) if (brake(v.slice(0, n)).stop) { k++; break; } } return k / 4; };
const fair = ever(0.52), poor = ever(0.35);
ok(fair < 9 && poor > 97, `soi mỗi phiên suốt 250 phiên: đoán đúng 52% bị phanh oan ${fair}% số lần, đoán đúng 35% bị phanh ${poor}%`);

// ---------- Sụt vốn ----------
const acc = (o: Partial<LiveData>): LiveData => ({ login: '1', server: '', broker: '', currency: 'USD', demo: true, connected: true, algo: true, balance: 1000, equity: 1000, margin: 0, freeMargin: 0, floating: 0, closedToday: 0, dayDd: 0, day: '2026-12-10', positionCount: 0, positions: [], bots: [], ...o });
const hist = (daily: any[]) => cleanHistory({ daily }), near = (a: number, b: number) => Math.abs(a - b) < 0.01;
ok(near(slump(acc({ equity: 750 })), 25) && slump(acc({ equity: 1200 })) === 0, 'không có lịch sử thì lấy vốn đầu ngày làm mốc');
ok(near(slump(acc({ balance: 900, equity: 900 }), hist([['2026-12-08', 200, 1, 0, 1200, 0], ['2026-12-09', -300, 1, 0, 900, 0]])), 25), 'lãi 200 rồi lỗ 300 trên 1.200: thấp hơn đỉnh 25%');
ok(slump(acc({ balance: 600, equity: 600 }), hist([['2026-12-09', 0, 0, -400, 600, 0]])) === 0 && near(slump(acc({ balance: 1500, equity: 1500 }), hist([['2026-12-08', -500, 1, 0, 500, 0], ['2026-12-09', 0, 0, 1000, 1500, 0]])), 50), 'rút 400 không phải là lỗ, nạp thêm 1.000 cũng không xoá được đoạn đã lỗ');
ok(near(slump(acc({ balance: 1800, equity: 1800 }), hist([['2026-12-09', -100, 1, 900, 1800, 0]])), 10), 'nạp 900 cùng ngày lỗ 100: vẫn tính ra lỗ 10% của 1.000 lúc đầu ngày');
ok(near(slump(acc({ balance: 800, equity: 700, closedToday: -200, floating: -100 }), hist([['2026-12-10', -200, 1, 0, 800, 0]])), 30), 'ngày đang chạy tính một lần, gồm cả lệnh đã đóng lẫn đang mở');

(async () => {
  let clock = vn('2026-12-09T09:00'); const real = Date.now; Date.now = () => clock;
  const world = () => ({ kho: 'XONG', news: { A: 5, B: 3, C: 'HTTP 403' } as Record<string, number | string>, macro: true, ai: null as string | null, agent: null as string | null, rule: false, range: null as string | null, report: false, accounts: [] as any[], telegram: true });
  const boot = (db = fakeDb(), w = world(), mail: { to: string; text: string }[] = []) => {
    const book = new IncidentLog(db.prisma), quiet = (o: any) => { for (const k of ['log', 'warn', 'error']) o.log[k] = () => {}; return o; };
    quiet(book);
    const b = (stop: boolean) => ({ n: 24, min: 20, stop }), prefs = new PrefsService(db.prisma);
    const svc: any = quiet(new MonitorService(db.prisma, book, { brief: () => ({ kho: w.kho, ghiToi: '2026-12-08', chatLuong: 100 }) } as any, { newsStatus: () => w.news } as any,
      { peek: () => ({ rates: { real10: w.macro ? { last: {} } : null, y2: null }, dxy: w.macro ? {} : null }) } as any, { mute: async () => w.ai, trouble: async () => w.agent, brief: () => ({ aiHomNay: 3, tat: false, cuoi: {} }) } as any, { brake: async () => b(w.report) } as any,
      { watch: async () => ({ held: w.range, live: { n: 24, brake: b(false) } }) } as any, { brake: async () => ({ ...b(w.rule), why: w.rule ? 'Kết quả thấp hơn 95% kịch bản của kiểm định' : null }) } as any,
      { slumps: async (u?: string) => w.accounts.filter((a) => !u || a.userId === u) } as any, { sendToUser: async (to: string, text: string) => { if (w.telegram) mail.push({ to, text }); return w.telegram; } } as any, prefs));
    return { db, w, mail, svc, book, prefs, go: async (min: number) => { for (let i = 0; i < min; i++) { clock += 60_000; await svc.tick(); } } };
  };
  const people = (db: ReturnType<typeof fakeDb>) => db.users.push({ id: 'vi', telegramChatId: '1' }, { id: 'ban', telegramChatId: '2' }, { id: 'im', telegramChatId: null });

  // ---------- Cổng: sáu sự cố, mỗi sự cố đúng một tin ----------
  const x = boot(); people(x.db); await x.go(60);
  ok(!x.mail.length && !x.db.events.length && x.db.st.writes === 0, 'mọi thứ bình thường suốt một giờ: không tin nào, không ghi gì vào database');
  const reads = x.db.st.reads; await x.go(30); ok(x.db.st.reads === reads, 'canh mỗi phút chỉ đọc RAM, không đánh thức database');
  // Nguồn giá do phần dữ liệu tự ghi sổ, ở đây ghi thay nó
  const feed = { key: 'nguon:loi', code: 'nguon:loi', level: 'CANH_BAO' as const, source: 'Twelve Data', text: 'Không lấy được nến từ Twelve Data.' };
  const six: [string, RegExp, () => unknown, () => unknown][] = [
    ['dữ liệu kém', /5 phiên|phiên gần nhất chỉ đủ/, () => x.book.report({ key: 'chat-luong', code: 'chat-luong', level: 'CANH_BAO', source: 'Kho nến', text: 'Năm phiên gần nhất chỉ đủ và sạch dưới 95%, các phép tính có thể sai.' }), () => x.book.clear('chat-luong')],
    ['nguồn giá chết', /Twelve Data/, () => x.book.report(feed), () => x.book.clear('nguon:loi')],
    ['AI hết hạn mức', /AI không viết được báo cáo: hôm nay các agent đã gọi AI đủ 15 lần/, () => { x.w.ai = 'hôm nay các agent đã gọi AI đủ 15 lần'; }, () => { x.w.ai = null; }],
    ['mô hình lệch', /biên độ đoán lệch hơn hẳn ADR 14/, () => { x.w.range = 'LECH'; }, () => { x.w.range = null; }],
    ['tài khoản demo sụt sâu', /Tài khoản 555 \(demo\) đang thấp hơn đỉnh hơn 20%/, () => { x.w.accounts = [{ userId: 'vi', login: '555', demo: true, pct: 23.4, at: 0 }]; }, () => { x.w.accounts = [{ userId: 'vi', login: '555', demo: true, pct: 3, at: 0 }]; }],
    ['lượt phân tích hỏng', /Các agent hỏng hai lượt liền/, () => { x.w.agent = 'Các agent hỏng hai lượt liền: kho chết.'; }, () => { x.w.agent = null; }],
  ];
  for (const [name, says, on, off] of six) {
    x.mail.length = 0; await on(); await x.go(90);
    const mine = x.mail.filter((m) => m.to === 'vi'), own = /tài khoản/.test(name), open = (await x.book.open()).length; await off(); await x.go(40);
    ok(mine.length === 1 && says.test(mine[0].text) && x.mail.length === (own ? 1 : 2) && open === 1 && (await x.book.open()).length === 0, `${name}: kéo dài 90 phút, mỗi người đúng một tin${own ? ', chỉ chủ tài khoản nhận' : ''}; hết thì tự đóng sổ`);
  }
  ok(x.db.events.length === 6 && x.db.events.every((e) => e.resolvedAt), 'sổ có đúng sáu sự cố, đều đã đóng');

  // ---------- Những chỗ dễ nhắn lặp ----------
  x.mail.length = 0; for (let i = 0; i < 4; i++) { x.w.ai = 'AI đang bị giới hạn lượt gọi'; await x.go(10); x.w.ai = null; await x.go(10); }
  ok(x.mail.length === 2 && x.db.events.length === 10, 'chập chờn bốn lần trong hơn một giờ: ghi sổ đủ bốn, mỗi người chỉ nhận một tin'); x.mail.length = 0;
  clock += 7 * 3600_000; clock = vn('2026-12-10T10:00'); x.w.ai = 'hôm nay các agent đã gọi AI đủ 15 lần'; await x.go(5);
  ok(x.mail.length === 2, 'hôm sau lại hết lượt: đó là sự cố mới nên nhắn lại một lần');
  const again = boot(x.db, x.w, x.mail); await again.go(30); ok(x.mail.length === 2 && x.db.events.filter((e) => !e.resolvedAt).length === 1, 'khởi động lại giữa lúc đang có sự cố: không nhắn lại, không mở thêm dòng');
  for (let i = 0; i < 90; i++) x.db.events.push({ id: `cu${i}`, key: `ngay:${i}`, level: 'INFO', source: '', code: 'NEN_NGAY', text: 'x', count: 1, firstAt: new Date(clock), lastAt: new Date(clock + 1000), resolvedAt: new Date(clock) });
  const third = boot(x.db, x.w, x.mail); await third.go(5); ok(x.mail.length === 2 && x.db.events.filter((e) => e.key === 'ai:het' && !e.resolvedAt).length === 1, 'sự cố đang mở bị 90 dòng mới hơn đẩy xuống dưới: khởi động lại vẫn nhận ra');

  const y = boot(); people(y.db); await y.book.report(feed); await y.go(20); await y.book.clear('nguon:loi'); await y.go(60);
  ok(!y.mail.length, 'nguồn giá chết 20 phút rồi tự khỏi: không làm phiền');
  clock = vn('2026-12-11T01:00'); y.w.agent = 'Các agent hỏng hai lượt liền: kho chết.'; y.w.accounts = [{ userId: 'vi', login: '7', demo: true, pct: 31, at: 0 }]; await y.go(30);
  ok(y.mail.length === 1 && /hơn 30%/.test(y.mail[0].text), 'một giờ sáng: chỉ nhắn chuyện nặng là tài khoản sụt vốn');
  clock = vn('2026-12-11T06:58'); await y.go(5); ok(y.mail.length === 3 && y.mail.slice(1).every((m) => /hai lượt liền/.test(m.text)), 'bảy giờ sáng mà vẫn chưa hết thì nhắn chuyện còn lại');
  y.w.accounts[0].pct = 47; await y.go(5); ok(y.mail.length === 3 && y.db.events.some((e) => /hơn 40%/.test(e.text)), 'sụt sâu thêm: sổ đổi chữ, không nhắn thêm tin');
  y.w.rule = true; clock += 3600_000; await y.go(3); ok(y.mail.length === 3 && y.db.events.some((e) => e.key === 'mo-hinh:phien-my'), 'luật phiên Mỹ bị phanh: ghi sổ thôi, vì chính luật đã gửi tin ngừng lệnh');

  // Telegram hỏng, người dùng tắt báo
  const z = boot(); people(z.db); await z.prefs.set('ban', { alerts: false }); clock = vn('2026-12-14T09:00'); z.w.telegram = false; z.w.ai = 'app chưa có khoá AI'; await z.go(10);
  const none = z.mail.length; z.w.telegram = true; await z.go(10); ok(none === 0 && z.mail.map((m) => m.to).join() === 'vi', 'Telegram rớt 10 phút: gửi lại được đúng một tin, người đã tắt báo thì không nhận');
  ok((await z.prefs.get('vi')).alerts === true && (await z.prefs.get('ban')).capital === 0, 'mặc định là có báo, đổi mục này không động tới vốn và rủi ro');
  // Một phần hỏng thì các phần khác vẫn được canh
  const h = boot(); people(h.db); h.svc.mt5.slumps = async () => { throw new Error('hỏng'); }; h.svc.evaluation.watch = async () => { throw new Error('hỏng'); }; h.w.ai = 'khoá AI không dùng được'; await h.go(3);
  ok(h.mail.length === 2, 'phần xem tài khoản và mô hình hỏng: vẫn báo được chuyện AI');
  const down = boot(); people(down.db); down.w.ai = 'app chưa có khoá AI'; down.db.st.down = true; await down.svc.tick().catch(() => {}); down.db.st.down = false; await down.go(3);
  ok(down.mail.length === 2 && down.db.events.length === 1, 'database rớt đúng lúc có sự cố: nối lại được thì vẫn ghi và nhắn một lần');

  // ---------- Nơi đưa tin cho phần giám sát ----------
  // Thị trường tốt cho mô hình: biên độ lên xuống từng đợt và số đo biến động đi theo. Thị trường xấu: biên độ đứng yên mà số đo nhảy vọt.
  const market = (wrong: boolean, n = 24) => { const w: any[] = [], born = dayNo(ACTIVE.born); for (let d = born - 90, k = 0; k < n; d++) { const s0 = session(d); if (!s0) continue; if (d >= born) k++; const u = wrong ? 1 : 1 + 0.5 * Math.sin(d / 6); w.push({ day: d, half: !!holiday(d), bar: { open: 4000, close: 4000, high: 4000 + 40 * u, low: 4000 - 40 * u }, rv: wrong && d >= born ? 9 : 1.4 * u, us: [], step: 0 }); } return w; };
  ok(liveOf(market(true)).brake.stop && !liveOf(market(false)).brake.stop && !liveOf(market(true, 15)).brake.stop, 'mô hình biên độ chạy thật kém hẳn ADR 14 qua 20 phiên thì bị phanh, chưa đủ phiên hay còn tốt thì không');
  const ev: any = new EvaluationService({} as any, { running: async () => null } as any, {} as any); ev.restore = async () => {}; ev.closed = async () => market(true);
  const held = await ev.watch(), shown = await ev.forecast(); ev.closed = async () => market(false); ok(held.held === 'LECH' && shown.next === null && shown.live.n === 24 && (await ev.watch()).held === null && (await ev.forecast()).next, 'bị phanh thì trang Mô hình giấu con số dự báo, vẫn đếm tiếp phiên chạy thật');
  const day: any = new DailyService({} as any, {} as any, {} as any, {} as any, {} as any, {} as any), book = (r: number) => { day.store = { from: '', trades: Array.from({ length: 25 }, () => ({ r })), skips: [], sent: [] }; return day.brake(); };
  ok((await book(-1)).stop && (await book(-1)).n === 25 && !(await book(0.1)).stop, 'luật phiên Mỹ báo đúng tình trạng phanh của nó');
  const ag: any = new AgentsService({} as any, {} as any, {} as any, {} as any), turn = (...l: string[]) => { ag.rows = l.map((x) => ({ status: x === 'CHAN' ? 'XONG' : x, verdict: x === 'CHAN' ? 'CHAN' : 'DAT', error: 'kho chết' })); return ag.trouble(); }; ag.restore = async () => {};
  ok((await turn('LOI', 'XONG')) === null && /hai lượt liền: kho chết/.test(await turn('LOI', 'LOI', 'XONG')) && /bị chặn/.test(await turn('CHAN', 'XONG')) && (await turn('CHAY', 'XONG')) === null && (await turn()) === null, 'agent hỏng một lượt thì còn lượt chạy lại nên chưa nói, hỏng hai lượt liền hoặc bị chặn thì nói');
  ag.off = true; ok((await turn('LOI', 'LOI')) === null, 'agent đang tắt thì không kêu'); ag.off = false;
  ag.brain.closed = () => null; const last = (reason: string | null, hours: number) => { ag.reports = [{ createdAt: new Date(clock - hours * 3600_000), body: { by: reason ? 'CODE' : 'AI', reason } }]; return ag.mute(); };
  ok((await last('khoá AI không dùng được', 2)) === 'khoá AI không dùng được' && (await last('khoá AI không dùng được', 30)) === null && (await last('bài AI viết có chỗ không khớp số liệu', 2)) === null && (await last(null, 2)) === null, 'AI không gọi được ở lượt vừa rồi thì báo, bài bị chê vì viết sai số thì không phải AI hỏng');
  const seen: string[] = [], d: any = new DataService({} as any, { quote: async () => null } as any, {} as any, {} as any, { report: async (e: any) => { seen.push(e.key); }, clear: async (k: string) => { seen.push(`-${k}`); } } as any); d.live = async () => ({ raw: [], bars: [{ time: clock / 1000 - 300, high: 1, low: 1, close: 1 }], error: null });
  d.quality = async () => ({ score: 94.9 }); await d.check(clock / 1000); d.quality = async () => ({ score: 95 }); await d.check(clock / 1000); ok(seen.includes('chat-luong') && seen.lastIndexOf('-chat-luong') > seen.indexOf('chat-luong'), 'năm phiên gần nhất sạch dưới 95% thì mở sự cố, lên lại thì đóng');

  // ---------- Riêng tư ----------
  const mine = await y.svc.overview('vi'), his = await y.svc.overview('ban');
  ok(mine.events.some((e: any) => e.code === 'SUT_VON') && !his.events.some((e: any) => e.code === 'SUT_VON') && !JSON.stringify(his).includes('"7"') && !/rieng:|"key"/.test(JSON.stringify(mine)), 'người khác không thấy sự cố và số tài khoản của mình');
  const area = (o: any, id: string) => o.areas.find((a: any) => a.id === id);
  ok(area(mine, 'tai-khoan').tone === 'bad' && area(his, 'tai-khoan').tone === 'idle' && area(his, 'agent').tone === 'warn' && area(his, 'du-lieu').tone === 'good' && mine.areas.length === 6 && mine.models.length === 3, `trang Giám sát tách đúng từng người: ${area(mine, 'tai-khoan').text}`);
  const log = new IncidentLog(y.db.prisma), page: any = new DataService(y.db.prisma, {} as any, {} as any, {} as any, log);
  ok((await page.trouble()) === null && (await log.recent(12, (k) => /^nguon/.test(k))).length === 1, 'trang Thị trường và Hôm nay chỉ nhìn sự cố giá, không lẫn chuyện AI hay tài khoản');
  ok(due([{ id: 'a', key: 'ngay:2026-12-01', level: 'CANH_BAO', firstAt: new Date(0) }, { id: 'b', key: 'nguon:spot', level: 'INFO', firstAt: new Date(0) }], { ids: [], keys: {} }, clock).tell.length === 0, 'ngày cũ thiếu nến và chuyện nhỏ thì không nhắn');

  // ---------- Ranh giới ----------
  const files = reach(['agents/agents.module.ts', 'evaluation/evaluation.module.ts', 'data/data.module.ts']);
  ok(!files.some((f) => TRADING.test(f) || f.startsWith('monitor/')) && !/placeOrder|orderSend/i.test(codeOf('monitor/monitor.service.ts')), 'phần phân tích vẫn không có đường nào tới lệnh, và không dựa vào phần giám sát');
  Date.now = real; process.exit();
})();
