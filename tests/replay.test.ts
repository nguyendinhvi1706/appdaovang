/**
 * Diễn lại 44 phiên Mỹ từng phút một: máy chủ khởi động lại giữa phiên, ngủ qua giờ đóng phiên, nguồn giá hỏng... thì sổ lệnh vẫn phải
 * trùng với kết quả tính thẳng từ nến của cả ngày. Dùng nến giả có hạt giống nên chạy ở đâu cũng ra một kết quả.
 */
import { DailyService } from '../apps/api/src/daily/daily.service';
import { SessionBotService } from '../apps/api/src/daily/bot.service';
import { PrefsService } from '../apps/api/src/daily/prefs.service';
import { addDays, closedDay, ny, replayDay, trendOf, utcOf } from '../apps/api/src/daily/us-open';
import { Candle, walk } from './walk';
const ok = (c: boolean, m: string) => { console.log(c ? 'ok -' : 'FAIL -', m); if (!c) process.exitCode = 1; };

const FROM = '2026-10-05', TO = '2026-12-04';
const all = walk(66000, 300, 13, { start: Date.UTC(2026, 3, 6) / 1000, price: 4000, vol: 7 });
const d1: Candle[] = [];
for (const b of all) {
  const time = Math.floor(b.time / 86400) * 86400, x = d1[d1.length - 1];
  if (x?.time === time) { x.high = Math.max(x.high, b.high); x.low = Math.min(x.low, b.low); x.close = b.close; } else d1.push({ ...b, time });
}
const upTo = (t: number) => { let a = 0, b = all.length; while (a < b) { const m = (a + b) >> 1; if (all[m].time <= t) a = m + 1; else b = m; } return a; };

let T = 0, calls = 0, writes = 0, fail = false;
Date.now = () => T * 1000;
const market: any = {
  // Nến cuối còn đang chạy dở, giống dữ liệu thật
  spotCandles5m: async () => {
    calls++;
    if (fail) return null;
    const i = upTo(T), w = all.slice(Math.max(0, i - 500), i), l = w[w.length - 1], part = (T - l.time) / 300;
    if (part < 0.5) w[w.length - 1] = { ...l, high: l.open + (l.high - l.open) * part * 2, low: l.open + (l.low - l.open) * part * 2, close: l.open };
    return w;
  },
  candles: async () => d1.filter((x) => x.time <= T).slice(-500),
  quote: async () => { const p = all[upTo(T) - 1].open; return { price: p, bid: p, ask: p }; },
};
const db = new Map<string, string>(), msgs: { day: string; text: string }[] = [];
const prisma: any = {
  appSetting: { findUnique: async ({ where }: any) => (db.has(where.key) ? { value: db.get(where.key) } : null), upsert: async ({ where, create }: any) => { writes++; db.set(where.key, create.value); } },
  user: { findMany: async () => [{ id: 'u' }] },
};
const telegram: any = { sendToUser: async (_: string, text: string) => { msgs.push({ day: ny(T).date, text }); return true; } };
const live: any = { overview: async () => ({ accounts: [{ currency: 'USD', ageSec: 5, equity: 10000 }] }) };
const boot = () => new DailyService(prisma, market, telegram, live, new PrefsService(prisma), new SessionBotService(prisma, live)) as any;

(async () => {
  let svc = boot();
  for (T = utcOf(FROM, 0); ny(T).date < TO; T += 60) {
    const { date, min } = ny(T);
    if (date === '2026-10-20' && min === 700) svc = boot(); // khởi động lại giữa phiên
    if (date === '2026-10-27' && min % 45 === 0) svc = boot(); // khởi động lại liên tục cả ngày
    const asleep = (date === '2026-11-10' && min > 800) || (date === '2026-11-11' && min < 300); // ngủ qua giờ đóng phiên
    fail = (date === '2026-11-18' && min > 900) || (date === '2026-11-24' && min > 560 && min < 640); // nguồn giá hỏng lúc đóng phiên, lúc chốt vùng giá
    if (!asleep && ((min >= 560 && min <= 1000) || min % 30 === 0)) await svc.tick();
  }
  const book = JSON.parse(db.get('daily:usopen')!), wrong: string[] = [];
  let days = 0;
  for (let d = FROM; d < TO; d = addDays(d, 1)) {
    if (closedDay(d)) continue;
    days++;
    const bars = all.filter((b) => b.time > utcOf(d, 0) && b.time < utcOf(d, 0) + 86400), x = replayDay(bars, d, trendOf(d1, d)!.side, utcOf(d, 1100));
    const t = book.trades.find((y: any) => y.d === d), s = book.skips.find((y: any) => y.d === d);
    if (x.phase === 'XONG' ? !(t && Math.abs(t.r - x.r!) < 0.002) : !s) wrong.push(`${d}: tính thẳng ${x.phase} ${x.r ?? x.skip}, sổ ${t ? t.r : s ? s.why : 'không có'}`);
  }
  ok(days === 44 && !wrong.length && book.trades.length + book.skips.length === days, `sổ trùng ${days} phiên: ${book.trades.length} lệnh, ${book.skips.length} ngày bỏ qua ${wrong.slice(0, 3).join('; ')}`);
  ok(book.trades.some((t: any) => t.why === 'SL') && book.trades.some((t: any) => t.why === 'GIO') && book.trades.some((t: any) => t.side > 0) && book.trades.some((t: any) => t.side < 0) && book.skips.length > 5, 'có đủ tình huống: chạm cắt lỗ, đóng cuối phiên, mua, bán, bỏ qua');
  ok(db.get('daily:usopen:bak') !== undefined && JSON.parse(db.get('daily:usopen:bak')!).trades.length === book.trades.length, 'bản sao đủ lệnh như sổ chính');
  ok(calls / days < 100, `mỗi ngày gọi giá ${Math.round(calls / days)} lượt, còn xa hạn mức 800`);
  ok(writes / days < 10, `mỗi ngày ghi database ${(writes / days).toFixed(1)} lần`);

  const seen = new Set<string>(), twice = msgs.filter((x) => { const k = `${x.day} ${x.text}`, dup = seen.has(k); seen.add(k); return dup; });
  ok(!twice.length, `khởi động lại nhiều lần vẫn không báo Telegram trùng tin nào ${twice.map((x) => x.day).join()}`);
  const told = book.trades.filter((t: any) => msgs.some((x) => x.text.includes('vàng: ') && x.text.includes(t.en.toFixed(2)))).length;
  ok(told === book.trades.length, `lệnh nào cũng được báo kết quả (${told}/${book.trades.length})`);
})();
