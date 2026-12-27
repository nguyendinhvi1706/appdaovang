/**
 * Cổng của giai đoạn 2: cắt bỏ nến tương lai thì kết quả không đổi, thử trên 250 ngày giao dịch.
 *
 * Mỗi ngày chọn một thời điểm bất kỳ rồi chạy cả năm agent hai lần (không có AI, vì AI không viết hai lần giống nhau):
 *  - máy chủ SỐNG ở đúng lúc đó: kho mới ghi tới hết hôm trước, phần hôm nay do nguồn giá gửi, có cả cây nến đang chạy dở;
 *  - CHẠY LẠI về sau: kho đã có mọi nến, kể cả những nến ra sau lúc đó.
 * Hai lần phải giống nhau từng chữ. Lệch một chút cũng tức là có số liệu tương lai lọt vào, và mọi kết quả kiểm định về sau đều không đáng tin.
 */
import { DataAgent } from '../apps/api/src/agents/data.agent';
import { orchestrate } from '../apps/api/src/agents/orchestrator';
import { ReportAgent } from '../apps/api/src/agents/report.agent';
import { ResearchAgent } from '../apps/api/src/agents/research.agent';
import { ReviewAgent } from '../apps/api/src/agents/review.agent';
import { TechnicalAgent } from '../apps/api/src/agents/technical.agent';
import { ValidationAgent } from '../apps/api/src/agents/validation.agent';
import { Block, decode, STORED, toBlocks } from '../apps/api/src/data/block';
import { dayStart, isOpen, session } from '../apps/api/src/data/calendar';
import { DataService } from '../apps/api/src/data/data.service';
import { group } from '../apps/api/src/data/frames';
import { PARTS } from '../apps/api/src/data/sources';
import { CandleStore } from '../apps/api/src/data/store';
import { noBrain } from './brain';
import { fakeDb } from './fake-db';
import { Candle, rng, walk } from './walk';
const ok = (c: boolean, m: string) => { console.log(c ? 'ok -' : 'FAIL -', m); if (!c) process.exitCode = 1; };
const at = (iso: string) => Date.parse(`${iso}Z`) / 1000, DAYS = 250, real = Date.now;

const gold = walk(Infinity, 300, 2026, { start: at('2024-11-04T00:00:00'), end: at('2026-12-11T21:59:00'), open: isOpen, price: 3300, vol: 3.5, trend: 0.05 });
const quiet = (x: any) => { for (const k of ['log', 'warn', 'error']) x.log[k] = () => {}; return x; };
const ready = [['data:load', JSON.stringify({ v: 1, done: Object.fromEntries([...PARTS.map((p) => p.id), 'noi'].map((id) => [id, true])) })]] as const;

const rows = new WeakMap<Block, any>();
/** Một khối nến ở dạng dòng trong database */
function rowOf(tf: string, b: Block) {
  let r = rows.get(b);
  if (!r) { const c = decode(b, tf as any); rows.set(b, (r = { symbol: 'XAUUSD', tf, start: b.start, n: c.length, first: c[0].time, last: c[c.length - 1].time, data: Buffer.from(b.data) })); }
  return r;
}
/** Máy chủ với kho chứa sẵn các khối đã cho và một nguồn giá trực tiếp */
function server(blocks: Map<string, Block[]>, feed: () => Candle[]) {
  const db = fakeDb();
  for (const [k, v] of ready) db.settings.set(k, v);
  for (const [tf, list] of blocks) for (const b of list) db.blocks.set(`${tf}:${b.start}`, rowOf(tf, b));
  const market: any = { spotCandles5m: async () => feed(), tdUsed: () => 0, quote: async () => null, candles: async () => { throw new Error('rơi về nguồn dự phòng'); } };
  const svc: DataService = quiet(new DataService(db.prisma, market, {} as any, quiet(new CandleStore(db.prisma)), {} as any));
  return { data: new DataAgent({ closed: (u, n) => svc.closed(u, n), cross: async () => null, macro: async () => { throw new Error('không có vĩ mô'); } }), technical: new TechnicalAgent(), research: new ResearchAgent({ news: async () => { throw new Error('diễn lại quá khứ mà lại đọc tin'); } }, noBrain()), validation: new ValidationAgent(), report: new ReportAgent(noBrain()), review: new ReviewAgent() };
}

(async () => {
  const big = Object.fromEntries(STORED.map((tf) => [tf, tf === '5m' ? gold : group(gold, tf)])) as Record<string, Candle[]>;
  const all = new Map(STORED.map((tf) => [tf as string, toBlocks(big[tf], tf)]));
  let asked = 0; const later = server(all, () => { asked++; return []; });
  const days: number[] = []; for (let d = Math.floor(gold[gold.length - 1].time / 86400) - 2; days.length < DAYS; d--) if (session(d)) days.push(d);

  const r = rng(77), wrong: string[] = [], seen = { lean: new Set<number>(), verdict: new Set<string>() }; let i5 = 0, early = 0;
  for (const d of days.reverse()) {
    const s = session(d)!, T = Math.floor(s.open + 1200 + r() * (s.must - s.open - 1200)), from = dayStart(d);
    if (T - s.open < 7200) early++;
    const kept = new Map([...all].map(([tf, list]) => { const c = big[tf], n = c.findIndex((x) => x.time >= from), last = toBlocks(c.slice(Math.max(0, n - 3000), n), tf as any).slice(1); return [tf, [...list.filter((b) => !last.length || b.start < last[0].start), ...last]]; }));
    while (i5 < gold.length && gold[i5].time <= T) i5++;
    const feed = gold.slice(i5 - 500, i5).map((c) => ({ ...c })), running = feed[feed.length - 1];
    if (running.time + 300 > T) Object.assign(running, { close: running.open + 0.4, high: running.open + 0.5, low: running.open - 0.3 }); // nến chạy dở, số chưa phải số cuối
    Date.now = () => T * 1000;
    const live = await orchestrate(server(kept, () => feed), T - 60, { deadline: Infinity, now: () => (T + 86400) * 1000, pauseMs: 1 });
    Date.now = real;
    const back = await orchestrate(later, T - 60, { deadline: Infinity, pauseMs: 1 });
    const print = (x: typeof live) => JSON.stringify([x.ok, x.error, x.analysis, x.validation, x.report, x.steps.map((l) => [l.status, l.issues, l.agent === 'data' ? l.output : null])]);
    if (!live.ok || !back.ok || !live.report === (live.validation!.verdict !== 'CHAN') || print(live) !== print(back)) wrong.push(`${new Date(T * 1000).toISOString()} ${live.error ?? ''} ${back.error ?? ''}`);
    if (back.analysis) { seen.lean.add(back.analysis.lean); seen.verdict.add(back.validation!.verdict); }
  }
  ok(!wrong.length, `${DAYS} ngày, mỗi ngày một giờ bất kỳ: chạy lúc đó và chạy lại về sau ra cùng một kết quả${wrong.length ? `. Lệch ${wrong.length}: ${wrong.slice(0, 3).join(' | ')}` : ''}`);
  ok(asked === 0, 'chạy lại quá khứ thì chỉ đọc kho, không hỏi nguồn giá');
  ok(seen.lean.size === 3 && seen.verdict.size >= 2 && early >= 10, 'phép thử có đủ lúc nghiêng tăng, giảm, chưa rõ, và cả những giờ đầu phiên');
})();
