/** Gọi ra ngoài: nguồn nào treo cũng không được làm app đứng theo */
import { readdirSync, readFileSync } from 'fs';
import { MarketService } from '../apps/api/src/market/market.service';
const ok = (c: boolean, m: string) => { console.log(c ? 'ok -' : 'FAIL -', m); if (!c) process.exitCode = 1; };

const src = '../apps/api/src', bare: string[] = [];
let n = 0;
for (const f of readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((x) => x.endsWith('.ts'))) {
  const s = readFileSync(`${src}/${f}`, 'utf8');
  for (const m of s.matchAll(/\bfetch\(/g)) {
    let i = m.index! + m[0].length, depth = 1; // tìm ngoặc đóng của lời gọi
    while (depth && i < s.length) { if (s[i] === '(') depth++; else if (s[i] === ')') depth--; i++; }
    n++;
    if (!/signal:/.test(s.slice(m.index!, i))) bare.push(`${f}:${s.slice(0, m.index!).split('\n').length}`);
  }
}
ok(n >= 12 && !bare.length, `cả ${n} chỗ gọi ra ngoài đều có hạn giờ ${bare.join(', ')}`);

(async () => {
  let calls = 0, fail = false;
  (globalThis as any).fetch = async () => { calls++; await new Promise((r) => setTimeout(r, 20)); if (fail) throw new Error('mất mạng'); return new Response(JSON.stringify([{ ts: 1, spreadProfilePrices: [{ bid: 4000, ask: 4000.3 }] }])); };
  const m = new MarketService(), q = await Promise.all([m.quote('XAUUSD'), m.quote('XAUUSD'), m.quote('xauusd')]);
  ok(calls === 1 && q.every((x) => x.price === 4000.15), 'ba nơi cùng hỏi giá một lúc chỉ gọi nguồn một lần');
  await m.quote('XAUUSD');
  ok(calls === 1, 'hỏi lại trong 10 giây thì dùng số đã có');
  fail = true;
  const bad = await Promise.allSettled([m.quote('EURUSD'), m.quote('EURUSD')]);
  fail = false;
  const good = await m.quote('EURUSD').catch(() => null);
  ok(bad.every((x) => x.status === 'rejected') && good?.price === 4000.15, 'nguồn lỗi thì cả hai cùng biết, lần sau hỏi lại được ngay');
})();
