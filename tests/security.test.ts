import { Limiter, clientIp } from '../apps/api/src/common/limit';
import { sniffImage } from '../apps/api/src/files/files.service';
import { SessionService, stamp } from '../apps/api/src/auth/session.service';
import { publicError } from '../apps/api/src/common/public-error';
const ok = (c: boolean, m: string) => { console.log(c ? 'ok -' : 'FAIL -', m); if (!c) process.exitCode = 1; };
const denied = async (f: () => Promise<unknown>) => f().then(() => false, () => true);

(async () => {
  const l = new Limiter(3, 1000);
  for (let i = 0; i < 3; i++) l.add('a', 0);
  ok(l.blocked('a', 500) && !l.blocked('b', 500) && !l.blocked('a', 1001), 'giới hạn số lần theo thời gian');
  ok(clientIp({ headers: { 'cf-connecting-ip': '1.1.1.1', 'x-forwarded-for': '9.9.9.9' } }) === '1.1.1.1' && clientIp({ headers: {}, ip: '2.2.2.2' }) === '2.2.2.2', 'địa chỉ người gọi');

  const pad = Buffer.alloc(20);
  ok(sniffImage(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), pad])) === 'image/jpeg', 'nhận ra JPG');
  ok(!sniffImage(Buffer.from('<svg onload=alert(1)>........')) && !sniffImage(Buffer.from('<html><script>......')) && !sniffImage(pad.subarray(0, 4)), 'chặn SVG, HTML, file rỗng');

  const leak = publicError("Dữ liệu: Can't reach database server at `ep-mat-123.ap-southeast-1.aws.neon.tech`:`5432` postgresql://chu:matkhau@ep-mat-123.neon.tech/db");
  ok(!/neon|5432|matkhau|ep-mat/.test(leak) && leak.startsWith('Dữ liệu: Can') && publicError('Không tải được Nến 2021 đến 11/2026') === 'Không tải được Nến 2021 đến 11/2026', `trang công khai không lộ địa chỉ database: ${leak}`);

  let reads = 0, hash = 'h1';
  const s = new SessionService({ user: { findUnique: async ({ where }: any) => (reads++, where.id === 'u' ? { password: hash } : null) } } as any);
  await s.check({ sub: 'u', v: stamp('h1') }); await s.check({ sub: 'u', v: stamp('h1') });
  ok(reads === 1, 'kiểm phiên không đọc database mỗi lần');
  ok(await denied(() => s.check({ sub: 'u', v: 'sai' })), 'phiên giả bị chặn');
  ok(await denied(() => s.check({ sub: 'x', v: 'gì cũng được' })), 'tài khoản đã xoá bị chặn');
  hash = 'h2'; s.set('u', 'h2', true);
  ok(await denied(() => s.check({ sub: 'u', v: stamp('h1') })), 'đổi mật khẩu thì phiên cũ hết hạn');
  ok(await denied(() => s.check({ sub: 'moi', iat: Date.UTC(2027, 0, 1) / 1000 })), 'phiên không có dấu vân tay sau mốc chuyển đổi bị chặn');
})();
