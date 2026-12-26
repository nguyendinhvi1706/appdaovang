/** File EA, mô tả sản phẩm và số kiểm định phải khớp nhau */
import { readdirSync, readFileSync } from 'fs';
import { SAMPLES } from '../apps/api/src/marketplace/samples';
import { TESTED } from '../apps/api/src/ai/tested';
import { MarketplaceService } from '../apps/api/src/marketplace/marketplace.service';
const ok = (c: boolean, m: string) => { console.log(c ? 'ok -' : 'FAIL -', m); if (!c) process.exitCode = 1; };
const DIR = '../marketplace-assets/', eas = readdirSync(DIR).filter((f) => f.endsWith('.mq5')), read = (f: string) => readFileSync(DIR + f, 'utf8');

// EA nào có thể đặt lệnh thì phải từ chối tài khoản thật ngay khi gắn vào biểu đồ
const places = eas.filter((f) => /\b\w*[tT]rade\.(Buy|Sell|BuyStop|SellStop|BuyLimit|SellLimit)\s*\(|OrderSend\s*\(/.test(read(f)));
const open = places.filter((f) => {
  const init = read(f).split(/int\s+OnInit\s*\(\s*\)/)[1] ?? '';
  return !/ACCOUNT_TRADE_MODE\)\s*(!=\s*ACCOUNT_TRADE_MODE_DEMO|==\s*ACCOUNT_TRADE_MODE_REAL)\)\s*\{[^}]*return\s*\(?\s*INIT_FAILED/.test(init);
});
ok(places.length === 6 && !open.length, `${places.length} EA đặt lệnh đều chặn tài khoản thật ${open.join()}`);
ok(eas.length === 7 && !places.includes('AppDaoVang_TaiKhoan.mq5'), 'EA xem tài khoản không có lệnh giao dịch nào');

const ev = JSON.parse(readFileSync('../apps/web/src/lib/evidence.json', 'utf8')).methods;
const wrong = (['SMC', 'SK', 'ICT'] as const).filter((k) => { const m = ev.find((x: any) => x.id === k.toLowerCase()); return !TESTED[k].includes(`${m.n.toLocaleString('vi-VN')} lệnh`) || !TESTED[k].includes(`lỗ ${Math.round(-m.sum)}R`); });
ok(!wrong.length, `câu kết quả kiểm định khớp trang Kiểm định ${wrong.join()}`);

for (const s of SAMPLES) if (!readdirSync(DIR).includes(s.fileName)) ok(false, `thiếu file ${s.fileName}`);
const ver = SAMPLES.filter((s) => s.fileName.endsWith('.mq5') && !read(s.fileName).includes(`#property version   "${s.version}"`)).map((s) => s.fileName);
ok(!ver.length, `phiên bản EA khớp mô tả ${ver.join()}`);
ok(SAMPLES.filter((s) => s.category === 'EA').every((s) => /tài khoản demo/.test(s.content)), 'mô tả EA nào cũng ghi chỉ chạy tài khoản demo');

(async () => {
  const rows: any[] = [], prisma: any = { marketItem: {
    findFirst: async ({ where }: any) => rows.find((r) => r.fileUrl === where.fileUrl) ?? null,
    create: async ({ data }: any) => { rows.push({ ...data }); },
    updateMany: async ({ where, data }: any) => { const hit = rows.filter((r) => r.fileUrl === where.fileUrl && Object.entries(where.NOT).some(([k, v]) => r[k] !== v)); hit.forEach((r) => Object.assign(r, data)); return { count: hit.length }; },
  } };
  const svc: any = new MarketplaceService(prisma, {} as any);
  const a = await svc.seedSamples('u'), b = await svc.seedSamples('u');
  ok(a.created === SAMPLES.length && b.created === 0 && b.skipped === SAMPLES.length, 'nạp mẫu hai lần không bị trùng');
  rows[0].description = 'Chưa kiểm chứng lợi thế'; rows.push({ title: 'Của người khác', description: 'giữ nguyên', fileUrl: 'file:abc' });
  await svc.syncSamples();
  ok(rows[0].description === SAMPLES[0].description && rows[rows.length - 1].description === 'giữ nguyên', 'mẫu đã nạp được cập nhật mô tả, sản phẩm người khác đăng không bị đụng');
})();
