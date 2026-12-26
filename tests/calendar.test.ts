/** Lịch giao dịch vàng, đổi giờ mùa hè và cách cắt nến lớn */
import { currentOrNext, DAY, dayOf, dayStart, dayText, eachExpected, eetOffset, holiday, isOpen, lastClosed, nyOffset, session } from '../apps/api/src/data/calendar';
import { bucket, endOf, group, Tf } from '../apps/api/src/data/frames';
import { walk } from './walk';
const ok = (c: boolean, m: string) => { console.log(c ? 'ok -' : 'FAIL -', m); if (!c) process.exitCode = 1; };
const at = (iso: string) => Date.parse(`${iso}Z`) / 1000, iso = (t: number) => new Date(t * 1000).toISOString().slice(0, 16), day = (d: string) => Date.parse(`${d}T00:00:00Z`) / 1000 / DAY;

const zone = (tz: string) => {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit' });
  return (t: number) => { const p = Object.fromEntries(f.formatToParts(new Date(t * 1000)).map((x) => [x.type, +x.value])); return Date.UTC(p.year, p.month - 1, p.day, p.hour) / 1000 - t; };
};
const ny = zone('America/New_York'), eu = zone('Europe/Athens');
let n = 0, bad = 0;
for (let t = at('2012-01-01T00:00:00'); t < at('2031-01-01T00:00:00'); t += 3600 * 3) { n++; if (ny(t) !== nyOffset(t) || eu(t) !== eetOffset(t)) bad++; }
ok(n > 50_000 && !bad, `đổi giờ New York và Đông Âu khớp bảng múi giờ của hệ thống ở ${n} thời điểm`);

// Lấy từ nến thật: những ngày không có nến nào và những ngày đóng cửa sớm
const CLOSED = ['2012-12-25', '2013-03-29', '2015-04-03', '2016-12-26', '2017-01-02', '2020-04-10', '2021-12-24', '2022-12-26', '2023-01-02', '2024-03-29', '2025-04-18', '2026-01-01', '2026-04-03', '2026-12-25'];
const EARLY = ['2012-09-03', '2013-01-21', '2014-11-27', '2014-11-28', '2015-07-03', '2016-05-30', '2018-07-04', '2019-12-24', '2021-07-05', '2021-12-31', '2022-06-20', '2023-02-20', '2024-06-19', '2025-07-04', '2026-06-19', '2026-11-26', '2026-12-24'];
ok(CLOSED.every((d) => !session(day(d)) && holiday(day(d))?.closed), `${CLOSED.length} ngày nghỉ hẳn, có cả nghỉ bù`);
ok(EARLY.every((d) => { const s = session(day(d)); return s && s.must < s.close; }), `${EARLY.length} ngày lễ Mỹ đóng cửa sớm: buổi chiều vắng nến không tính là thiếu`);
ok(!holiday(day('2021-06-18')) && !!session(day('2021-06-18')), 'lễ Juneteenth chỉ tính từ 2022');

const s = session(day('2026-12-28'))!, summer = session(day('2026-07-15'))!;
ok(iso(s.open) === '2026-12-27T23:00' && iso(s.close) === '2026-12-28T22:00' && iso(summer.open) === '2026-07-14T22:00', 'phiên thứ Hai mở 18:00 Chủ nhật New York, mùa hè sớm hơn một giờ theo UTC');
ok(isOpen(at('2026-12-28T15:00:00')) && !isOpen(at('2026-12-28T22:30:00')) && !isOpen(at('2026-12-26T15:00:00')) && isOpen(at('2026-12-27T23:00:00')), 'giờ nghỉ hằng ngày, cuối tuần và lúc mở lại');
const now = at('2026-12-26T13:30:00');
ok(dayText(lastClosed(now).day) === '2026-12-24' && dayText(currentOrNext(now).day) === '2026-12-28', 'thứ Bảy sau Giáng Sinh: phiên gần nhất là 24/12, phiên tới là 28/12');
let count = 0;
eachExpected(300, dayStart(day('2026-12-14')), dayStart(day('2026-12-21')), () => count++);
ok(count === 5 * 23 * 12, `một tuần thường phải có ${count} nến 5 phút`);
let days = true;
for (let d = day('2012-01-02'); d < day('2030-01-01'); d++) {
  const x = session(d), next = session(d + 1);
  if (x && (dayOf(x.open) !== d || dayOf(x.close - 1) !== d || dayOf(x.close) !== d + 1 || (next && next.open !== x.close + 3600))) days = false;
}
ok(days, 'ranh giới ngày giao dịch không hụt không chồng, kể cả tuần đổi giờ');

ok(iso(bucket(at('2026-12-28T15:10:00'), '4h')) === '2026-12-28T14:00' && iso(bucket(at('2026-07-15T15:10:00'), '4h')) === '2026-07-15T13:00', 'nến 4 giờ cắt theo 17:00 New York');
ok(iso(bucket(at('2026-12-27T23:30:00'), '1d')) === '2026-12-28T00:00' && iso(endOf(day('2026-12-28') * DAY, '1d')) === '2026-12-28T22:00', 'tối Chủ nhật thuộc nến ngày thứ Hai, nến ngày đóng lúc 17:00 New York');
const m5 = walk(9000, 300, 4, { start: at('2026-02-20T00:00:00'), open: isOpen });
let sane = true;
for (const tf of ['15m', '30m', '1h', '4h', '1d'] as Tf[]) {
  const g = group(m5, tf), hi = Math.max(...m5.map((c) => c.high));
  if (g.some((c, i) => i > 0 && c.time <= g[i - 1].time) || Math.max(...g.map((c) => c.high)) !== hi || g[0].open !== m5[0].open || g[g.length - 1].close !== m5[m5.length - 1].close) sane = false;
  if (JSON.stringify(group(group(m5, '15m'), tf)) !== JSON.stringify(g)) sane = false; // gộp thẳng hay gộp hai bậc đều ra một kết quả
}
ok(sane, 'gộp nến qua tuần đổi giờ tháng 3: đúng đỉnh, đúng giá mở đóng, gộp mấy bậc cũng như nhau');
