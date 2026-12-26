import { DailyService } from '../apps/api/src/daily/daily.service';
import { SessionBotService } from '../apps/api/src/daily/bot.service';
const ok = (c: boolean, m: string) => { console.log(c ? 'ok -' : 'FAIL -', m); if (!c) process.exitCode = 1; };
const KEY = 'daily:usopen', BAK = `${KEY}:bak`, BROKEN = `${KEY}:hong`;
const trade = (d: string, r: number) => ({ d, side: 1, en: 3600, sl: 3590, ex: 3600 + r * 10, why: 'GIO', r });
const book = (n: number) => ({ from: '2026-12-01', trades: Array.from({ length: n }, (_, i) => trade(`2026-12-${String(i + 1).padStart(2, '0')}`, 0.5)), skips: [], sent: [] });

function make(init: Record<string, string>) {
  const db = new Map(Object.entries(init)), log: string[] = [];
  const st = { down: false };
  const prisma: any = { appSetting: {
    findUnique: async ({ where }: any) => { if (st.down) throw new Error('mất kết nối'); return db.has(where.key) ? { key: where.key, value: db.get(where.key) } : null; },
    upsert: async ({ where, create }: any) => { if (st.down) throw new Error('mất kết nối'); log.push(where.key); db.set(where.key, create.value); },
  }, user: { findMany: async () => [] } };
  const svc: any = new DailyService(prisma, {} as any, {} as any, {} as any, {} as any, {} as any);
  return { db, log, st, svc, prisma };
}
const settle = () => new Promise((r) => setTimeout(r, 10));

(async () => {
  let t = make({ [KEY]: JSON.stringify(book(5)) });
  let s = await t.svc.load(); await settle();
  ok(s.trades.length === 5 && t.db.get(BAK) === t.db.get(KEY) && !t.svc.trouble, 'sổ tốt: đọc được và có ngay bản sao');

  t = make({ [KEY]: '{"from":"2026-12-01","trades":[{"d":"2026-1', [BAK]: JSON.stringify(book(4)) });
  s = await t.svc.load();
  ok(s.trades.length === 4 && !!t.db.get(BROKEN)?.startsWith('{"from"') && JSON.parse(t.db.get(KEY)!).trades.length === 4 && /khôi phục/.test(t.svc.trouble), 'sổ hỏng: khôi phục từ bản sao, cất lại bản hỏng, báo cho người dùng');

  t = make({ [KEY]: '{"from":"x","trades":"khong phai mang"}', [BAK]: 'hỏng nốt' });
  s = await t.svc.load();
  ok(s.trades.length === 0 && t.db.get(BROKEN) === '{"from":"x","trades":"khong phai mang"}' && t.log[0] === BROKEN, 'cả hai bản hỏng: cất bản cũ TRƯỚC khi tạo sổ mới');

  t = make({ [BAK]: JSON.stringify(book(3)) });
  ok((await t.svc.load()).trades.length === 3 && !t.db.has(BROKEN), 'sổ chính bị xoá mất: lấy lại từ bản sao');

  t = make({});
  ok((await t.svc.load()).trades.length === 0 && t.db.has(KEY) && !t.svc.trouble, 'lần đầu chạy: tạo sổ mới, không báo lỗi');

  t = make({ [KEY]: JSON.stringify(book(2)), [BAK]: JSON.stringify(book(9)) });
  await t.svc.load(); await settle();
  ok(JSON.parse(t.db.get(BAK)!).trades.length === 9, 'sổ chính bỗng ngắn hơn bản sao: không đè lên bản sao');

  t = make({ [KEY]: JSON.stringify(book(5)) }); t.st.down = true;
  const err = await t.svc.load().catch((e: any) => e); t.st.down = false;
  ok(err instanceof Error && !t.log.length && (await t.svc.load()).trades.length === 5, 'database mất kết nối: không ghi gì, lần sau đọc lại được');

  t = make({ [KEY]: JSON.stringify(book(1)) });
  await t.svc.load(); await settle(); t.log.length = 0;
  await t.svc.settle({ date: '2026-12-28', phase: 'XONG', side: -1, entry: 3600, sl: 3610, exit: { price: 3580, why: 'GIO' }, r: 1.98 }, false);
  ok(t.log.join() === `${KEY},${BAK}` && JSON.parse(t.db.get(BAK)!).trades.length === 2, 'có lệnh mới: ghi sổ chính trước rồi mới tới bản sao');

  const b = make({ 'daily:bot:u': '{hỏng' });
  const bot = new SessionBotService(b.prisma, {} as any);
  ok(Object.keys((await bot.store('u')).trades).length === 0 && b.db.get('daily:bot:u:hong') === '{hỏng', 'sổ của bot hỏng cũng được cất lại');
})();
