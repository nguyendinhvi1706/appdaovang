import * as fs from 'fs';
import { closedDay, judge, lotFor, replayDay, utcOf } from '../apps/api/src/daily/us-open';
const ok = (c: boolean, m: string) => { console.log(c ? 'ok -' : 'FAIL -', m); if (!c) process.exitCode = 1; };
const bars = (JSON.parse(fs.readFileSync('fixtures/m5.json', 'utf8')) as number[][]).map(([time, open, high, low, close]) => ({ time, open, high, low, close }));
const T0 = '2026-10-27', late = (d: string) => utcOf(d, 1100);

ok(closedDay('2026-12-25') === 'Giáng Sinh' && !!closedDay('2026-12-26') && !closedDay('2026-12-28'), 'lịch nghỉ');
ok(utcOf('2026-07-01', 570) % 86400 === 13.5 * 3600 && utcOf('2026-12-01', 570) % 86400 === 14.5 * 3600, 'giờ mùa hè và mùa đông New York');

const wait = replayDay(bars.filter((b) => b.time < utcOf(T0, 630)), T0, -1, utcOf(T0, 632));
ok(wait.phase === 'CHO_PHA' && wait.entry === wait.lo && wait.sl === wait.hi, `có lệnh chờ bán ${wait.entry}, cắt lỗ ${wait.sl}`);
ok(replayDay(bars, T0, -1, late(T0)).phase === 'BO', 'phá đỉnh trước thì bỏ lệnh bán');
const buy = replayDay(bars, T0, 1, late(T0));
ok(buy.phase === 'XONG' && buy.fill!.price >= buy.hi! && Math.abs(buy.sl! - (buy.entry! - buy.risk!)) < 1e-9, `cùng ngày nếu là chiều mua thì vào lệnh, ra ${buy.exit!.why} ${buy.r!.toFixed(2)}R`);
ok(replayDay(bars.filter((b) => b.time < utcOf(T0, 590)), T0, 1, late(T0)).skip!.startsWith('Thiếu'), 'thiếu nến thì không vào lệnh');
ok(replayDay(bars, T0, 0, late(T0)).skip!.startsWith('Chưa xác định'), 'chưa có xu hướng thì không vào lệnh');
// Không được nhìn trước tương lai: kết quả tại lúc 11:30 phải giống hệt khi chỉ có nến tới 11:30
for (let m = 580; m < 965; m += 25) {
  const t = utcOf(T0, m), a = replayDay(bars, T0, 1, t), b = replayDay(bars.filter((x) => x.time <= t), T0, 1, t);
  if (JSON.stringify(a) !== JSON.stringify(b)) ok(false, `phút ${m} dùng nến tương lai`);
}
ok(true, 'không dùng nến tương lai');

ok(lotFor(10000, 0.5, 25).lot === 0.02, 'lot 10.000$, 0,5%, cắt lỗ 25$'); ok(lotFor(10000, 0.5, 0).lot === 0, 'khoảng cắt lỗ bằng 0 không chia lỗi');
ok(!judge([]).stop && judge(Array(60).fill(-1)).stop, 'thua liên tục thì tự ngừng');
