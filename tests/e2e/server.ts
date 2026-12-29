/**
 * Máy chủ API thật (bản đã build), chỉ có thế giới bên ngoài là giả: giá, vĩ mô, tin tức, AI, Telegram. Nhờ vậy chạy ở đâu cũng ra
 * một kết quả, không tốn hạn mức và không cần khoá nào. Mỗi lần chạy XOÁ SẠCH database nên chỉ nhận database có tên kết thúc bằng _test.
 */
import { createHash } from 'crypto';
import { createRequire } from 'module';
import { join } from 'path';
import { gzipSync } from 'zlib';
import { m15File, tickFile } from '../files';
import { Candle, walk } from '../walk';
import { goodAnswer } from '../writer';
import { API, NOW, WEB } from './env';

const api = join(__dirname, '../../apps/api'), need = createRequire(join(api, 'package.json'));
if (!/_test(\?|$)/.test(process.env.DATABASE_URL ?? '')) { console.error('DATABASE_URL phải trỏ tới database có tên kết thúc bằng _test, vì dữ liệu sẽ bị xoá sạch'); process.exit(1); }

// ---------- Đồng hồ ----------
const Real = Date, shift = Date.parse(NOW) - Real.now();
globalThis.Date = class extends Real {
  constructor(...a: any[]) { super(...((a.length ? a : [Real.now() + shift]) as [number])); }
  static now() { return Real.now() + shift; }
  static [Symbol.hasInstance](x: unknown) { return x instanceof Real; }
} as DateConstructor;

Object.assign(process.env, {
  PORT: new URL(API).port, CORS_ORIGIN: WEB, JWT_SECRET: 'chi-dung-de-kiem-thu-khong-phai-khoa-that', CRON_SECRET: 'ma-cron-de-thu',
  TWELVEDATA_API_KEY: 'gia', FRED_API_KEY: 'gia', AI_BASE_URL: 'https://ai.gia/v1', AI_API_KEY: 'gia', AI_MODEL: 'openai/gpt-oss-120b',
});

// ---------- Giá ----------
const end = Date.parse(NOW) / 1000;
const gold = walk(Infinity, 300, 13, { start: end - 900 * 86400, end: end + 6 * 3600, price: 3900, vol: 5, trend: 0.05 });
const BASE: Record<string, number> = { 'XAU/USD': 0, 'XAG/USD': 48, 'EUR/USD': 1.16, 'GBP/USD': 1.33, 'USD/JPY': 155, 'USD/CAD': 1.39, 'USD/SEK': 9.4, 'USD/CHF': 0.8, 'AUD/USD': 0.66 };
const conv = (pair: string, x: number) => (pair === 'XAU/USD' ? x : +((BASE[pair] ?? 1) * (1 + (x / 3900 - 1) * 0.2)).toFixed(5));
const STEP: Record<string, number> = { '5min': 300, '15min': 900, '30min': 1800, '1h': 3600, '4h': 14400, '1day': 86400 };
const frames = new Map<number, { at: number; bars: Candle[] }>();
/** Gộp nến tới đúng lúc này, nến cuối còn đang chạy dở như dữ liệu thật */
function frame(step: number): Candle[] {
  const now = Date.now() / 1000, old = frames.get(step);
  if (old && now - old.at < 30) return old.bars;
  const bars: Candle[] = [];
  for (const b of gold) {
    if (b.time > now) break;
    const time = Math.floor(b.time / step) * step, x = bars[bars.length - 1];
    if (x?.time === time) { x.high = Math.max(x.high, b.high); x.low = Math.min(x.low, b.low); x.close = b.close; } else bars.push({ ...b, time });
  }
  frames.set(step, { at: now, bars });
  return bars;
}
const spot = () => { const t = Date.now() / 1000; let p = gold[0].close; for (let i = gold.length - 1; i >= 0; i--) if (gold[i].time <= t) { p = gold[i].close; break; } return p; };

// ---------- Hai kho nến công khai ----------
// Cắt từ chính dãy giá trên, đúng định dạng file thật. App chỉ nhận file đúng mã băm nên phải sửa cả danh sách nguồn trong bản đã build.
const at = (iso: string) => Date.parse(`${iso}Z`) / 1000, DENSE = at('2025-06-01T22:00:00'), SEAM = at('2026-11-05T00:15:00'), LAST = at('2026-12-03T22:00:00');
const cut = (from: number, to: number) => gold.filter((c) => c.time >= from && c.time < to);
const history: Record<string, { from: number; to: number; file: Uint8Array }> = {
  2012: { from: 0, to: DENSE, file: Buffer.from(m15File(need('./dist/data/frames.js').group(cut(0, DENSE), '15m'))) },
  2020: { from: DENSE - 60 * 86400, to: DENSE, file: gzipSync(tickFile(cut(DENSE - 60 * 86400, DENSE))) },
  2021: { from: DENSE, to: SEAM, file: gzipSync(tickFile(cut(DENSE, SEAM))) },
  2026: { from: SEAM, to: LAST, file: gzipSync(tickFile(cut(SEAM, LAST))) },
};
const parts: any[] = need('./dist/data/sources.js').PARTS;
for (const p of parts) { const { file, ...x } = history[p.id]; Object.assign(p, x, { bytes: file.length, sha256: createHash('sha256').update(file).digest('hex') }); }

// ---------- Trang ngoài ----------
const iso = (h: number) => new Date(Date.now() + h * 3600_000), day = (n: number) => new Real(Date.now() - n * 86400_000).toISOString().slice(0, 10);
const json = (b: unknown, o: ResponseInit = {}) => new Response(JSON.stringify(b), o);
const rss = (name: string) => `<rss><channel>${Array.from({ length: 6 }, (_, i) => `<item><title>${name}: vàng đi ngang trước giờ công bố CPI, bản tin số ${i + 1}</title><link>https://tin.gia/${i}</link><pubDate>${iso(-i - 1).toUTCString()}</pubDate><description>Giá vàng dao động trong biên độ hẹp khi nhà đầu tư chờ số liệu lạm phát của Mỹ.</description></item>`).join('')}</channel></rss>`;
const outside: Record<string, (u: URL, o?: RequestInit) => Response> = {
  'raw.githubusercontent.com': (u) => new Response(history[parts.find((p) => p.url === u.href)?.id]?.file as any),
  'api.twelvedata.com': (u) => {
    const q = u.searchParams, pair = q.get('symbol')!, till = q.get('end_date'), step = STEP[q.get('interval')!];
    const last = Math.min(Date.now() / 1000, till ? Date.parse(`${till.replace(' ', 'T')}Z`) / 1000 : Infinity);
    const values = frame(step).filter((c) => c.time <= last).slice(-Number(q.get('outputsize') ?? 30)).reverse()
      .map((c) => ({ datetime: new Real(c.time * 1000).toISOString().slice(0, 19).replace('T', ' '), ...Object.fromEntries((['open', 'high', 'low', 'close'] as const).map((k) => [k, String(conv(pair, c[k]))])) }));
    return pair in BASE ? json({ status: 'ok', values }) : json({ status: 'error', message: 'symbol not found' });
  },
  'forex-data-feed.swissquote.com': (u) => {
    const pair = u.pathname.split('/').slice(-2).join('/'), p = conv(pair, spot()), half = pair === 'XAU/USD' ? 0.15 : p * 0.00004;
    return pair in BASE ? json([{ ts: Date.now(), spreadProfilePrices: [{ bid: +(p - half).toFixed(5), ask: +(p + half).toFixed(5) }] }]) : json([], { status: 404 });
  },
  'api.stlouisfed.org': (u) => {
    if (u.pathname.endsWith('/series')) return json({ seriess: [{ last_updated: `${day(1)} 07:36:02-06` }] });
    const id = u.searchParams.get('series_id')!, monthly = /CPI|PCE|PAYEMS|UNRATE|A191/.test(id), n = Number(u.searchParams.get('limit') ?? 100);
    const level = id === 'PAYEMS' ? 159000 : id === 'UNRATE' ? 4.3 : monthly ? 320 : id === 'DGS2' ? 3.6 : id === 'DFII10' ? 1.8 : id === 'T10YIE' ? 2.3 : 4.1;
    return json({ observations: Array.from({ length: Math.min(n, 400) }, (_, i) => ({ date: day((monthly ? 30 : 1) * (i + 2)), value: (level * (monthly ? 1 - i * 0.002 : 1 + Math.sin(i / 9) * 0.05)).toFixed(2) })) });
  },
  'nfs.faireconomy.media': () => json([[-28, 'ISM Services PMI', '52.1'], [21.5, 'CPI m/m', '0.3%'], [21.5, 'Core CPI m/m', '0.2%'], [45, 'FOMC Statement', '']].map(([h, title, forecast]) => ({ title, country: 'USD', date: iso(h as number).toISOString(), impact: 'High', forecast, previous: '0.2%' }))),
  'www.fxstreet.com': () => new Response('Forbidden', { status: 403 }), // ngoài đời nguồn này cũng đang chặn
  'vietstock.vn': () => new Response(rss('Vietstock')), 'investinglive.com': () => new Response(rss('investingLive')),
  'www.actionforex.com': () => new Response(rss('ActionForex')), 'www.federalreserve.gov': () => new Response(rss('Fed')),
  'api.telegram.org': (u) => (u.pathname.endsWith('/getUpdates') ? json({ ok: true, result: [] }) : json({ ok: true, result: { username: 'bot_thu' } })),
  // Agent hỏi thì viết báo cáo hợp lệ từ đúng tài liệu được đưa, người dùng hỏi thì trả lời một câu mẫu
  'ai.gia': (u, o) => {
    if (u.pathname.endsWith('/models')) return json({ data: [{ id: 'openai/gpt-oss-120b' }] });
    const messages = JSON.parse(String(o?.body ?? '{}')).messages ?? [], ask = messages.find((m: any) => m.role === 'user')?.content, agent = typeof ask === 'string' && /^Danh sách tin|^KẾT LUẬN CỦA APP:/m.test(ask);
    const content = agent ? goodAnswer(messages) : 'Làm theo đúng lệnh app đã tính ở trang Hôm nay. Chưa đủ dữ liệu thì đứng ngoài.';
    return json({ choices: [{ message: { content } }], usage: { prompt_tokens: 2900, completion_tokens: 320, total_tokens: 3220 } }, { headers: { 'x-ratelimit-limit-requests': '100', 'x-ratelimit-remaining-requests': '88' } });
  },
};
const real = globalThis.fetch;
globalThis.fetch = (async (input: any, o?: RequestInit) => {
  const u = new URL(String(input?.url ?? input));
  if (u.hostname === 'localhost') return real(input, o);
  return outside[u.hostname]?.(u, o) ?? new Response('Bộ kiểm thử không cho gọi ra ngoài', { status: 503 });
}) as typeof fetch;

(async () => {
  const { PrismaClient } = need('@prisma/client'), db = new PrismaClient();
  for (const t of ['analysisReport', 'evalRun', 'modelVersion', 'agentRun', 'storedFile', 'marketItem', 'sharedItem', 'journalEntry', 'aiSetup', 'thesisLog', 'candleBlock', 'healthEvent', 'appSetting', 'user']) await db[t].deleteMany();
  await db.$disconnect();
  // Kho nến đợi 45 giây rồi mới làm việc để nhường lúc máy chủ khởi động. Ở đây thì làm ngay.
  need('./dist/data/data.service.js').DataService.prototype.onApplicationBootstrap = function () { const run = () => this.tick().catch(console.error); this.timers = [setTimeout(run, 300), setInterval(run, 1000)]; };
  need('./dist/agents/agents.service.js').AgentsService.prototype.onApplicationBootstrap = function () { this.timers = [setInterval(() => this.tick().catch(console.error), 1000)]; };
  // Kho nến ở đây chỉ dài hơn hai năm nên ba tập học, xác thực, kiểm thử cũng phải ngắn lại
  need('./dist/evaluation/split.js').SPLITS.splice(0, 3, { id: 'hoc', name: 'Học', from: '2024-06-24', to: '2025-10-31' }, { id: 'xac-thuc', name: 'Xác thực', from: '2025-11-03', to: '2026-03-31' }, { id: 'kiem-thu', name: 'Kiểm thử', from: '2026-04-01', to: '2026-12-03' });
  need('./dist/evaluation/evaluation.service.js').EvaluationService.prototype.onApplicationBootstrap = function () { this.timers = [setInterval(() => { this.wait = 0; this.tick().catch(console.error); }, 1000)]; }; // kho chưa nạp xong thì hỏi lại ngay, đừng đợi 5 phút
  for (const [file, name] of [['agents/history.service.js', 'HistoryService'], ['monitor/monitor.service.js', 'MonitorService']]) need(`./dist/${file}`)[name].prototype.onApplicationBootstrap = function () { this.timers = [setInterval(() => this.tick().catch(console.error), 1000)]; };
  need('./dist/main.js');
})().catch((e) => { console.error(e); process.exit(1); });
