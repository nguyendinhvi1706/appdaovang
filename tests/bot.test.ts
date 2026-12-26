import { BotStore, botState, botText, cleanBotReport, compareDays, merge, summarize } from '../apps/api/src/daily/bot-compare';
const ok = (c: boolean, m: string) => { console.log(c ? 'ok -' : 'FAIL -', m); if (!c) process.exitCode = 1; };
const base = { v: '1.10', login: '123', symbol: 'XAUUSDm', demo: true, algo: true, clock: 'GMT+0', risk: 0.5, brake: false, spread: 0.3, balance: 10000, currency: 'USD', day: '2026-12-29', phase: 'CHO_PHA', why: '', side: -1, last: 1, ref: 2, hi: 3620, lo: 3600, trades: [] as any[] };
const blank = (): BotStore => ({ login: '', seen: 0, live: null, trades: {}, days: {} });
const T = (d: string, x: object = {}) => ({ d, side: -1, lot: 0.02, en: 3599.8, sl: 3620.3, ex: 3580, r: 0.96, money: 39, ti: 1, to: 2, ...x });
const A = (d: string, x: object = {}) => ({ d, side: -1 as const, en: 3600, sl: 3620, ex: 3580, why: 'GIO' as const, r: 0.98, ...x });

ok(!cleanBotReport(null) && !cleanBotReport({ ...base, login: 'abc' }) && !cleanBotReport({ ...base, day: 'hôm nay' }) && !cleanBotReport({ ...base, phase: 'HACK' }), 'gói hỏng bị loại');
const c = cleanBotReport({ ...base, symbol: '<b>x</b>', why: 'a\n<script>', trades: [T('2026-12-29'), T('x'), { d: '2026-12-29' }, ...Array(100).fill(T('2026-12-28'))] })!;
ok(!/[<>\n]/.test(c.live.symbol + c.live.why) && c.trades.length === 40, 'lọc ký tự lạ, giới hạn 40 lệnh');

let s = blank();
ok(merge(s, cleanBotReport(base)!, 100) && s.seen === 100, 'gói đầu tiên được lưu'); ok(!merge(s, cleanBotReport(base)!, 120) && s.seen === 120, 'gói giống hệt không ghi database');
ok(merge(s, cleanBotReport({ ...base, phase: 'XONG', trades: [T('2026-12-29')] })!, 140), 'có lệnh mới thì ghi');
merge(s, cleanBotReport({ ...base, login: '999' })!, 160); ok(!Object.keys(s.trades).length && s.login === '999', 'đổi tài khoản thì sổ cũ không trộn vào');

s = blank();
const rep = (day: string, x: object) => merge(s, cleanBotReport({ ...base, day, ...x })!, 1);
rep('2026-12-01', { phase: 'XONG', trades: [T('2026-12-01'), T('2026-12-02', { en: 3597.5, r: 0.74 }), T('2026-12-03', { ex: 3620.3, r: -1 }), T('2026-12-07', { side: 1, sl: 3579, ex: 3610, r: 0.5 }), T('2026-12-08')] });
rep('2026-12-04', { phase: 'BO', why: 'Vốn quá nhỏ cho mức rủi ro này' }); rep('2026-12-09', { phase: 'BO', why: 'Giá phá ngược chiều trước' });
const rows = compareDays([A('2026-11-30'), A('2026-12-01'), A('2026-12-02'), A('2026-12-03'), A('2026-12-04'), A('2026-12-05'), A('2026-12-07')], [{ d: '2026-12-08', why: 'Giá không ra khỏi vùng' }, { d: '2026-12-09', why: 'x' }], s), v = Object.fromEntries(rows.map((r) => [r.d.slice(5), r]));
ok(!v['11-30'], 'ngày trước khi có bot không bị tính là bot lỡ');
ok(v['12-01'].verdict === 'KHOP' && v['12-01'].slip === 0.2 && Math.abs(v['12-01'].bot!.r - 0.984) < 0.001, `cùng lệnh thì khớp, trượt ${v['12-01'].slip}$, R theo thước đo của app ${v['12-01'].bot!.r}`);
ok(v['12-02'].verdict === 'LECH' && v['12-02'].note === 'Khớp xấu hơn 2,50$', v['12-02'].note); ok(v['12-03'].verdict === 'LECH' && /chạm cắt lỗ/.test(v['12-03'].note), v['12-03'].note);
ok(v['12-04'].verdict === 'BOT_BO' && /Vốn quá nhỏ/.test(v['12-04'].note), v['12-04'].note); ok(v['12-05'].verdict === 'BOT_TAT', v['12-05'].note); ok(v['12-07'].verdict === 'LECH' && /ngược chiều/.test(v['12-07'].note), v['12-07'].note); ok(v['12-08'].verdict === 'APP_BO', v['12-08'].note); ok(v['12-09'].verdict === 'KHOP', 'cả hai cùng bỏ là khớp');
const z = summarize(rows); ok(z.days === 7 && z.same === 2 && z.both === 4 && z.missed === 2 && z.off === 1 && Math.abs(z.missedR - 1.96) < 1e-9, `tổng kết: giống ${z.same}/${z.days}, lỡ ${z.missed} lệnh ${z.missedR}R`);
const t = botText(cleanBotReport(base)!.live, true, rows); ok(/đang nối/.test(t) && !/123\b/.test(t) && !/undefined|NaN/.test(t), 'khối chữ cho AI không lộ số tài khoản');
for (const phase of ['CHO', 'VUNG', 'CHUA_DAT', 'CHO_PHA', 'CHAY', 'XONG', 'BO', 'NGHI']) if (/undefined|NaN/.test(botState(cleanBotReport({ ...base, phase })!.live))) ok(false, phase);
ok(/Algo Trading/.test(botState(cleanBotReport({ ...base, algo: false })!.live)), 'tắt Algo Trading thì nói rõ');
