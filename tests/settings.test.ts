/** Trang Cài đặt: token được mã hoá, khoá chỉ nói tình trạng, nhật ký lỗi không lộ bí mật; và vài sửa nhỏ đi kèm giai đoạn 6 */
import { ErrorBook, scrub } from '../apps/api/src/common/error-book';
import { KeyBook, keyBook, troubleOf } from '../apps/api/src/common/key-book';
import { isSealed, seal, unseal } from '../apps/api/src/common/secret';
import { IncidentLog } from '../apps/api/src/data/incidents';
import { MarketService } from '../apps/api/src/market/market.service';
import { keyView } from '../apps/api/src/settings/keys';
import { TelegramService } from '../apps/api/src/telegram/telegram.service';
import { headline, sessionName } from '../apps/web/src/lib/daily';
import { brief, SECTIONS, Settings, todos } from '../apps/web/src/lib/settings';
import { fakeDb } from './fake-db';
const ok = (c: boolean, m: string) => { console.log(c ? 'ok -' : 'FAIL -', m); if (!c) process.exitCode = 1; };
const TOKEN = '123456789:AAbbCCddEEffGGhhIIjjKKllMMnnOOpp-_q', USE = 'telegram_bot_token';
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });

(async () => {
  process.env.JWT_SECRET = 'mot-chuoi-bi-mat-dai-de-kiem-thu-123';
  delete process.env.TELEGRAM_BOT_TOKEN;

  // ---------- Mã hoá ----------
  const a = seal(TOKEN, USE), b = seal(TOKEN, USE);
  ok(isSealed(a) && !a.includes(TOKEN.slice(12)) && a !== b && unseal(a, USE) === TOKEN && unseal(b, USE) === TOKEN, 'mã hoá hai lần ra hai chuỗi khác nhau, đều mở lại đúng');
  const flip = (s: string, i: number) => s.slice(0, i) + (s[i] === 'A' ? 'B' : 'A') + s.slice(i + 1);
  ok([6, 25, 45, a.length - 3].every((i) => unseal(flip(a, i), USE) === null) && unseal('enc1:', USE) === null && unseal('enc1:abc', USE) === null, 'sửa một chữ ở bất kỳ đâu thì không mở được');
  ok(unseal(a, 'khac') === null, 'bản mã của thứ này không dùng cho thứ khác');
  process.env.JWT_SECRET = 'chuoi-moi-hoan-toan-khac-chuoi-cu-456';
  ok(unseal(a, USE) === null, 'đổi JWT_SECRET thì bản mã cũ không mở được');
  process.env.JWT_SECRET = 'mot-chuoi-bi-mat-dai-de-kiem-thu-123';

  // ---------- Token Telegram ----------
  const store = (init: Record<string, string>) => {
    const { prisma } = fakeDb(), kv = new Map(Object.entries(init)), log: string[] = [];
    prisma.appSetting = {
      findMany: async ({ where }: any) => where.key.in.filter((k: string) => kv.has(k)).map((key: string) => ({ key, value: kv.get(key) })),
      upsert: async ({ where, create }: any) => { kv.set(where.key, create.value); log.push(where.key); },
      updateMany: async ({ where, data }: any) => { if (kv.get(where.key) === where.value) { kv.set(where.key, data.value); log.push('doi'); } },
    };
    return { kv, log, svc: new TelegramService(prisma) };
  };
  const old = store({ telegram_bot_token: TOKEN, telegram_bot_username: 'bot' });
  let c = await old.svc.getConfig();
  ok(c.token === TOKEN && !c.broken && isSealed(old.kv.get(USE)!) && unseal(old.kv.get(USE)!, USE) === TOKEN && old.log.length === 1, 'token cũ lưu chữ thường: đọc được ngay và tự đổi sang bản mã đúng một lần');
  const again = store({ telegram_bot_token: old.kv.get(USE)!, telegram_bot_username: 'bot' });
  c = await again.svc.getConfig();
  ok(c.token === TOKEN && again.log.length === 0, 'lần sau đọc bản mã, không ghi lại');
  const race = store({ telegram_bot_token: TOKEN }), read = (race.svc as any).prisma.appSetting.findMany;
  (race.svc as any).prisma.appSetting.findMany = async (q: any) => { const r = await read(q); race.kv.set(USE, 'token-nguoi-dung-vua-thay'); return r; };
  await race.svc.getConfig();
  ok(race.kv.get(USE) === 'token-nguoi-dung-vua-thay', 'đang đổi mà người dùng vừa thay token thì không đè lên');
  const lost = store({ telegram_bot_token: 'enc1:' + 'A'.repeat(90), telegram_bot_username: 'bot' });
  c = await lost.svc.getConfig();
  ok(c.broken === true && !c.token, 'bản mã không mở được thì báo hỏng, không đem chuỗi mã đi gọi Telegram');
  process.env.TELEGRAM_BOT_TOKEN = TOKEN;
  c = await store({ telegram_bot_token: 'enc1:' + 'A'.repeat(90) }).svc.getConfig();
  ok(c.broken === true && c.token === TOKEN, 'có token dự phòng trên Render thì dùng tạm, vẫn báo là bản trong app hỏng');
  delete process.env.TELEGRAM_BOT_TOKEN;
  const real = globalThis.fetch;
  globalThis.fetch = (async () => json({ ok: true, result: { username: 'bot_moi' } })) as any;
  const fresh = store({});
  await fresh.svc.saveConfig(TOKEN);
  ok(isSealed(fresh.kv.get(USE)!) && fresh.kv.get('telegram_bot_username') === 'bot_moi' && (await fresh.svc.getConfig()).token === TOKEN, 'lưu token mới thì vào database đã là bản mã');
  globalThis.fetch = (async () => json({ ok: false, error_code: 401 }, 401)) as any;
  keyBook.forget('telegram');
  await (fresh.svc as any).pollOnce();
  ok(keyBook.read('telegram').trouble === 'TU_CHOI', 'token bị thu hồi thì biết ngay ở lần hỏi tin kế tiếp');

  // ---------- Tình trạng khoá ----------
  ok(troubleOf(401) === 'TU_CHOI' && troubleOf(400, 'Bad Request. The value for variable api_key is not registered.') === 'TU_CHOI' && troubleOf(429) === 'HET_LUOT' && troubleOf(200, 'You have run out of API credits for the day') === 'HET_LUOT' && troubleOf(503) === 'MANG' && troubleOf(null) === 'MANG', 'phân biệt khoá sai, hết lượt và lỗi mạng');
  const kb = new KeyBook();
  kb.bad('fred', 'TU_CHOI', 10); const bad = kb.read('fred'); kb.ok('fred', 20); const good = kb.read('fred');
  ok(bad.trouble === 'TU_CHOI' && good.trouble === null && good.okAt === 20 && kb.read('ai').at === null, 'lỗi rồi gọi lại được thì hết lỗi');
  const seen = (trouble: any) => ({ okAt: null, trouble, at: 5000 });
  ok(keyView('twelve', false, seen('TU_CHOI')).state === 'CHUA_DAT' && keyView('twelve', true, seen('TU_CHOI')).state === 'LOI' && keyView('twelve', true, seen('HET_LUOT')).state === 'DA_DAT' && keyView('twelve', true, seen('HET_LUOT')).warn && !keyView('ai', true, seen(null)).warn, 'ba trạng thái: hết lượt hay đứt mạng không bị gọi nhầm là khoá lỗi');
  process.env.TWELVEDATA_API_KEY = 'khoa-that-cua-toi-9f8e7d';
  keyBook.forget('twelve');
  globalThis.fetch = (async () => json({ status: 'error', code: 401, message: '**apikey** parameter is incorrect or not specified' })) as any;
  const market = new MarketService();
  await (market as any).twelveDataCandles('XAUUSD', '1h');
  ok(keyBook.read('twelve').trouble === 'TU_CHOI', 'Twelve Data chê khoá trong câu trả lời 200 thì vẫn nhận ra');
  globalThis.fetch = (async () => json({ status: 'ok', values: [{ datetime: '2026-12-08 10:00:00', open: '1', high: '2', low: '1', close: '2' }] })) as any;
  await (market as any).twelveDataCandles('XAUUSD', '1h');
  ok(keyBook.read('twelve').trouble === null, 'lấy được nến thì khoá tốt trở lại');
  globalThis.fetch = real;

  // ---------- Nhật ký lỗi ----------
  Object.assign(process.env, { FRED_API_KEY: 'fredkhoabimat123', DATABASE_URL: 'postgresql://chu:matkhau@ep-mat-123.neon.tech/db', RESET_PASSWORD: 'toi@gmail.com:mat-khau-moi' });
  const dirty = [`GET https://api.stlouisfed.org/x?api_key=fredkhoabimat123&file=json lỗi`, `https://a.vn/?apikey=abcdef&x=1 token=zzz ?token=bimat`, `bot${TOKEN}/getMe`, 'nối postgresql://chu:matkhau@ep-mat-123.neon.tech/db hỏng', 'postgres://ai:do@may-khac.vn/x', 'Authorization: Bearer abc.def', 'phiên eyJhbGciOi.eyJzdWIiOi.abc_-9', 'khoá gsk_abcdefghijklmnop123', 'người dùng nguyen.van+a@gmail.com cmb1234567890abcdefghijkl', 'đặt lại toi@gmail.com:mat-khau-moi'];
  const leaks = /fredkhoabimat|abcdef&|=bimat|AAbbCC|matkhau|ai:do|abc\.def|eyJ|gsk_|gmail|cmb1234|mat-khau-moi/;
  ok(dirty.every((x) => !leaks.test(scrub(x))), `xoá khoá, mật khẩu, email, mã người dùng: ${scrub(dirty[0])}`);
  ok(scrub('Nến trễ 3.2h, thử nguồn khác') === 'Nến trễ 3.2h, thử nguồn khác' && scrub('Lúc 10:20:30 còn 1.234.567 nến') === 'Lúc 10:20:30 còn 1.234.567 nến', 'câu bình thường giữ nguyên');
  const eb = new ErrorBook(3);
  eb.add('CANH_BAO', 'Nguồn tin', 'FXStreet: HTTP 403', 1); eb.add('CANH_BAO', 'Nguồn tin', 'FXStreet: HTTP 403', 9); eb.add('LOI', 'Máy chủ', new Error('Invalid call\n  chi tiết\nDatabase không trả lời'), 5);
  const [x, y] = eb.list();
  ok(x.text === 'Database không trả lời' && y.count === 2 && y.first === 1 && y.at === 9 && eb.total === 3, 'dòng lặp lại được gộp và đếm, lỗi nhiều dòng thì lấy dòng cuối');
  for (let i = 0; i < 9; i++) eb.add('LOI', `nơi ${'abcdefghi'[i]}`, 'x', 20 + i);
  ok(eb.list().length === 3 && eb.list()[0].where === 'nơi i', 'chỉ giữ số dòng đã định, mới nhất ở trên');
  const { prisma } = fakeDb(), lines: string[] = [], il = new IncidentLog(prisma);
  (il as any).log = { log: () => {}, warn: (m: string) => lines.push(m) };
  await il.report({ key: 'rieng:u1:sut:555', level: 'NANG', source: 'MT5', code: 'SUT_VON', text: 'Tài khoản 555 đang thấp hơn đỉnh hơn 20%.' });
  ok(!lines.length, 'sự cố riêng của một người không lọt vào nhật ký chung');

  // ---------- Danh sách mục ----------
  const base: Settings = {
    now: 1e9, server: { version: 'x', since: 0, ramMB: 1, ramLimit: 512 }, keys: [keyView('twelve', true, { okAt: 1, trouble: null, at: 1 }), keyView('fred', true, { okAt: 1, trouble: null, at: 1 }), keyView('ai', true, { okAt: 1, trouble: null, at: 1 })] as any,
    feeds: [], price: { used: 1, limit: 800 }, storeOff: false, ai: { model: 'm', today: { calls: 3, failed: 0, limited: 0, by: {} }, quota: null }, agent: { off: false, running: false, next: null, used: 0, limit: 15, closed: null },
    telegram: { state: 'DA_DAT', note: null, linked: true, alerts: true, lab: false }, mt5: { hasKey: true, accounts: [{ login: '1', demo: true, online: true }], lossPct: 5, offlineAlert: true }, risk: { capital: 5000, riskPct: 0.5 },
    security: { users: 1, registerOpen: false, weakSecret: false, cronOpen: false, resetLeft: false }, errors: { total: 0, lines: [] },
  };
  ok(SECTIONS.every((s) => brief(s.id, base).tone === 'good'), 'mọi thứ ổn thì mục nào cũng xanh');
  const broke: Settings = { ...base, keys: base.keys.map((k) => ({ ...k, state: k.id === 'fred' ? 'LOI' : k.id === 'twelve' ? 'CHUA_DAT' : 'LOI' }) as any), agent: { ...base.agent, off: true }, telegram: { ...base.telegram, state: 'LOI' }, mt5: { ...base.mt5, hasKey: false, accounts: [] }, risk: { capital: 0, riskPct: 0.5 }, security: { users: 2, registerOpen: true, weakSecret: true, cronOpen: true, resetLeft: true }, errors: { total: 1, lines: [{ at: 1, first: 1, level: 'LOI', where: 'a', text: 'b', count: 1 }] } };
  ok(SECTIONS.every((s) => brief(s.id, broke).tone !== 'good') && brief('nguon', broke).text === 'Khoá FRED đang lỗi' && todos(broke.security).length === 5, 'có chuyện thì mục đó đổi màu, khoá lỗi được nói trước khoá chưa đặt');
  ok(brief('telegram', { ...base, telegram: { ...base.telegram, linked: false } }).tone === 'warn', 'có bot mà chưa nối thì vẫn nhắc');

  // ---------- Sáng hôm sau ----------
  const vn = (s: string) => Date.parse(`${s}:00Z`) / 1000 - 7 * 3600, start = vn('2026-12-28T21:30');
  ok(sessionName(start, vn('2026-12-28T23:00')) === 'phiên này' && sessionName(start, vn('2026-12-29T00:30')) === 'phiên tối qua' && sessionName(start, vn('2026-12-29T08:00')) === 'phiên tối qua' && sessionName(start, vn('2026-12-30T08:00')) === 'phiên thứ hai, 28/12', 'gọi đúng tên phiên khi đã sang ngày khác');
  const day = (phase: any, extra = {}) => ({ state: { side: 1, phase, rangeStart: start, skip: 'Giá không ra khỏi vùng', r: 1.2, entry: 1, exit: { t: 1, price: 2, why: 'GIO' }, ...extra }, price: 1 }) as any;
  ok(headline(day('BO'), vn('2026-12-29T08:00')).title === 'Phiên tối qua không vào lệnh' && headline(day('BO'), vn('2026-12-28T23:30')).title === 'Phiên này không vào lệnh' && headline(day('XONG'), vn('2026-12-29T08:00')).title === '+1,20R phiên tối qua', 'trang Hôm nay buổi sáng nói rõ là phiên tối qua');
})();
