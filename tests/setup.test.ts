/** Tạo setup SMC, SK, ICT: số liệu lấy đúng từ thuật toán, và lúc nào cũng kèm kết quả kiểm định dù AI có viết hay không */
import { AiService } from '../apps/api/src/ai/ai.service';
import { meter } from '../apps/api/src/ai/llm';
import { TESTED } from '../apps/api/src/ai/tested';
import { decideIctSetup, decideLiveSetup } from '../apps/api/src/backtest/live-setup.strategy';
import { TelegramService } from '../apps/api/src/telegram/telegram.service';
import { Candle, walk } from './walk';
const ok = (c: boolean, m: string) => { console.log(c ? 'ok -' : 'FAIL -', m); if (!c) process.exitCode = 1; };

const all = walk(16000, 900, 7);
const hours = (c: Candle[]) => { const o: Candle[] = []; for (const b of c) { const time = Math.floor(b.time / 3600) * 3600, x = o[o.length - 1]; if (x?.time === time) { x.high = Math.max(x.high, b.high); x.low = Math.min(x.low, b.low); x.close = b.close; } else o.push({ ...b, time }); } return o; };
const find = (decide: (w: Candle[]) => any) => { for (let i = 2400; i < all.length; i++) { const w = all.slice(i - 2400, i), s = decide(w); if (s) return { w, s }; } return null; };

(async () => {
  let ai = true;
  (globalThis as any).fetch = async () => ai ? new Response(JSON.stringify({ choices: [{ message: { content: 'Giá đã hồi về vùng chờ.' } }], usage: { prompt_tokens: 5, completion_tokens: 5 } })) : new Response('hỏng', { status: 500 });
  const sent: string[] = [];
  const tg: any = Object.assign(Object.create(TelegramService.prototype), { chatIdOf: async () => '1', sendMessage: async (_: string, t: string) => { sent.push(t); return true; } });
  for (const [method, decide] of [['SMC', (w: Candle[]) => decideLiveSetup(w, 'SMC')], ['SK', (w: Candle[]) => decideLiveSetup(w, 'SK')], ['ICT', decideIctSetup]] as const) {
    const hit = find(decide);
    if (!hit) { ok(false, `${method}: không tìm được tình huống có setup trong dữ liệu thử`); continue; }
    const { w, s } = hit, price = w[w.length - 1].close, market: any = { deepCandles: async () => w, candles: async () => hours(w).slice(-500), quote: async () => ({ price }) };
    const prisma: any = { aiSetup: { create: async ({ data }: any) => data } };
    const svc: any = new (AiService as any)(prisma, market, tg, {}, {}, {}, {}, {});
    svc.buildMarketContext = async () => ({ price });
    for (const withAi of [true, false]) {
      ai = withAi;
      const r = await svc.createSetup('u', 'XAUUSD', s.direction, method);
      const good = Math.abs(r.entry - s.entry) < 0.01 && Math.abs(r.sl - s.sl) < 0.01 && Math.abs(r.tp - s.tp) < 0.01 && r.direction === s.direction && r.reasoning.includes(TESTED[method]) && !/CHƯA ĐƯỢC KIỂM CHỨNG|undefined|NaN/.test(r.reasoning) && r.reasoning.includes('Giá đã hồi về vùng chờ') === withAi && r.source === (withAi ? method : `${method}-ALGO`);
      ok(good, `${method} ${withAi ? 'có AI viết lời' : 'khi AI hỏng'}: đúng số, kèm kết quả kiểm định${good ? '' : ` | ${JSON.stringify(r).slice(0, 400)}`}`);
    }
  }
  await new Promise((r) => setTimeout(r, 20));
  ok(sent.length === 6 && [TESTED.SMC, TESTED.SK, TESTED.ICT].every((t) => sent.filter((x) => x.split('Phương pháp:')[1]?.split('\n')[0].includes(t)).length === 2), 'tin Telegram ghi kết quả kiểm định ngay ở dòng phương pháp');
  ok(meter.today().by.setup === 6 && meter.today().failed === 3, 'lượt gọi AI của setup được đếm riêng');
  process.exit();
})();
