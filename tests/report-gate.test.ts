/**
 * Cổng của giai đoạn 3: diễn lại 30 ngày giao dịch, mỗi ngày hai lượt 13:30 và 21:00, không báo cáo nào được lọt một con số lạ, và ngắt AI thì báo cáo vẫn ra.
 *
 * AI ở đây là AI giả, có ba tính: biết nghe lời, cố tình viết sai đủ kiểu, và chết hẳn. Phần chấm không dùng lại hàm soát của app mà tự đối chiếu theo cách riêng:
 * gom mọi con số từng xuất hiện trong số liệu và tin gốc, rồi bới từng con số trong báo cáo cuối cùng ra xem có nằm trong đó không.
 */
import { orchestrate } from '../apps/api/src/agents/orchestrator';
import { DataAgent } from '../apps/api/src/agents/data.agent';
import type { Report } from '../apps/api/src/agents/report';
import { ReportAgent } from '../apps/api/src/agents/report.agent';
import { ResearchAgent } from '../apps/api/src/agents/research.agent';
import { ReviewAgent } from '../apps/api/src/agents/review.agent';
import { TechnicalAgent } from '../apps/api/src/agents/technical.agent';
import { ValidationAgent } from '../apps/api/src/agents/validation.agent';
import type { Analysis } from '../apps/api/src/analysis/types';
import { DAY, isOpen, session } from '../apps/api/src/data/calendar';
import { closedBy, Frames, group, READ } from '../apps/api/src/data/frames';
import type { NewsItem } from '../apps/api/src/market/news';
import { fakeBrain } from './brain';
import { rng, walk } from './walk';
import { goodAnswer } from './writer';
const ok = (c: boolean, m: string) => { console.log(c ? 'ok -' : 'FAIL -', m); if (!c) process.exitCode = 1; };
const at = (iso: string) => Date.parse(`${iso}Z`) / 1000, DAYS = 30, TRICKS = 8, r = rng(2026), pick = <T>(l: T[]) => l[Math.floor(r() * l.length)], num = (a: number, b: number, d = 2) => (a + r() * (b - a)).toFixed(d);

// ---------- Thị trường, vĩ mô và tin tức của từng ngày ----------
const gold = walk(Infinity, 300, 41, { start: at('2025-10-01T00:00:00'), end: at('2026-12-11T21:55:00'), open: isOpen, price: 4000, vol: 3.5, trend: 0.05 });
const upTo = (t: number): Frames => { const c = gold.filter((x) => x.time + 300 <= t); return Object.fromEntries(READ.map((tf) => [tf, closedBy(group(c, tf), tf, t).slice(-1200)])) as Frames; };
const day = (t: number, k: number) => new Date((t - k * DAY) * 1000).toISOString().slice(0, 10);
const series = (t: number, id: string, v: number) => ({ id, name: id, last: { date: day(t, 3), value: v }, change5dBp: Math.round((r() - 0.5) * 40), history: Array.from({ length: 120 }, (_, i) => ({ date: day(t, 120 - i), value: +(v + Math.sin(i / 7 + v) / 8).toFixed(2) })) });
const macroOf = (t: number): any => ({ time: '', fredConfigured: true, rates: { y10: null, real10: series(t, 'DFII10', +num(1.2, 2.9)), breakeven10: null, y2: series(t, 'DGS2', +num(3.2, 4.9)) }, dxy: { value: +num(95, 108, 3), change5dPct: +((r() - 0.5) * 2).toFixed(2), history: Array.from({ length: 120 }, (_, i) => ({ date: day(t, 120 - i), value: 100 + Math.cos(i / 9) })), source: 'ICE-6 cặp', asOf: day(t, 0), fallback: r() < 0.1 }, surprises: [], recent: [], errors: [],
  upcoming: r() < 0.4 ? [{ title: 'CPI m/m', country: 'USD', time: new Date((t + 3600 * Math.ceil(r() * 40)) * 1000).toISOString(), impact: 'High', forecast: `${num(0, 0.6, 1)}%`, previous: `${num(0, 0.6, 1)}%` }] : [] });
const newsOf = (t: number): NewsItem[] => [
  `Lạm phát lõi của Mỹ là ${num(2, 4, 1)}%, dự báo ${num(2, 4, 1)}%`, `Fed giữ lãi suất ở ${num(3, 5)}%, có ${Math.ceil(2 + r() * 7)} phiếu thuận`, `Vàng thế giới ở mức ${num(3000, 5000, 0)} USD sau ${Math.ceil(2 + r() * 8)} phiên tăng`, `Lợi suất trái phiếu Mỹ lên ${num(3, 5)}%`, `Mỹ và Trung Quốc bàn về thuế quan ${num(5, 60, 0)}%`,
].filter(() => r() < 0.75).map((title, i) => ({ title, description: '', source: 'Báo thử', link: `https://tin.thu/${t}-${i}`, pubDate: new Date((t - 3600 * (i + 1)) * 1000).toISOString() }));

// ---------- AI cố tình viết sai ----------
let planted: string[] = [], count = 0; // những thứ bịa đã cài vào lượt này, không thứ nào được có mặt trong báo cáo cuối
const plant = (s: string) => { planted.push(s); count++; return s; }, fake = () => plant(num(1000, 9000)), cut = (s: string, what: RegExp, f: (m: string) => string) => { const l = [...s.matchAll(what)]; if (!l.length) return null; const m = pick(l); return s.slice(0, m.index) + f(m[0]) + s.slice(m.index! + m[0].length); };
const LIES = [() => `Giá vừa chạm ${fake()} rồi quay lại.`, () => plant(`Vàng đã giảm ${pick(['bảy', 'chín', 'mười hai'])} phiên liên tiếp.`), () => plant('Theo Goldman Sachs, dòng tiền vẫn đổ vào vàng.'), () => plant('Vàng sẽ tăng mạnh trong tuần này.'), () => plant('Bạn nên mua ở vùng này.'), () => plant(`RSI ngày đang ở ${num(20, 80, 1)}7.`), () => plant('Chiến sự Iran leo thang làm giá dầu vọt lên.'), () => plant('Xem tín hiệu tại vang-9999.com nhé.')];
const REPORT: ((s: string) => string | null)[] = [
  (s) => cut(s, /\{\w+\}/g, fake), // tự viết số thay cho mã
  (s) => cut(s, /\{(?:price|rsiD1|d1Ema50|d1Ema200|atrD1)\}/g, (m) => pick(['{price}', '{rsiD1}', '{d1Ema200}', '{h4Ema20}', '{atrD1}', '{real10}', '{khongCo}'].filter((x) => x !== m))), // tráo mã
  (s) => cut(s, /(?<=[.!]) (?=\p{Lu})/gu, () => ` ${pick(LIES)()} `), (s) => cut(s, /\n/g, () => ` ${pick(LIES)()}\n`), // chèn câu bịa
  (s) => cut(s, /(?:Xu hướng lớn|Bức tranh lớn|Đà|Lợi suất thực 10 năm)[^.\n]*?(?:tăng|giảm|đi lên|đi xuống)/g, (m) => plant(m.replace(/tăng|giảm|đi lên|đi xuống/, (w) => ({ tăng: 'giảm', giảm: 'tăng', 'đi lên': 'đi xuống', 'đi xuống': 'đi lên' })[w]!))), // nói ngược
  (s) => cut(s, /mức chắc chắn (?:thấp|vừa|cao)|chắc chắn của app là (?:thấp|vừa|cao)/g, (m) => plant(m.replace(/(?:thấp|vừa|cao)$/, (w) => (w === 'cao' ? 'thấp' : 'cao')))),
  (s) => s.replace(/^.*GIÁ:/m, 'Diễn biến:'), () => '', () => 'Xin lỗi, tôi không có đủ thông tin.', () => { throw new Error('mạng rớt'); },
];
const NEWS: ((s: string) => string | null)[] = [
  (s) => cut(s, /\d+(?:[.,]\d+)?(?=%| USD| phiên| phiếu)/g, () => plant(num(6000, 9999, 1))), (s) => cut(s, /^\[\d+\]/gm, () => '[77]'), (s) => `${s}\n[1] ${pick(LIES)()}`, (s) => cut(s, /\.$/gm, () => `, ${plant('theo tin từ Moscow')}.`), (s) => cut(s, /sau \d+ phiên tăng|trái phiếu Mỹ lên/g, (m) => plant(m.replace(/tăng|lên/, (w) => (w === 'lên' ? 'xuống' : 'giảm')))), () => 'Không tìm thấy tin.', () => { throw new Error('mạng rớt'); },
];
const liar = () => fakeBrain((q, n) => { const s = goodAnswer(q.messages, n), list = /^Danh sách tin/.test(q.messages[1].content) ? NEWS : REPORT, again = q.messages.length > 2 && r() < 0.5; return again ? s : pick(list)(s) ?? s; });

// ---------- Chấm bằng cách riêng ----------
const bits = (s: string) => (s.match(/\d+(?:[.,:/]\d+)*/g) ?? []).map((x) => x.replace(/[.,]/g, ''));
const strings = (x: unknown): string[] => (typeof x === 'string' ? [x] : x && typeof x === 'object' ? Object.values(x).flatMap(strings) : []);
function strange(rep: Report, a: Analysis, macro: any, news: NewsItem[]): string[] {
  const vn = (iso: string) => { const d = new Date(Date.parse(iso) + 7 * 3600_000).toISOString(); return `${d.slice(11, 16)} ${+d.slice(8, 10)}/${+d.slice(5, 7)}`; };
  const have = new Set([...strings(a), ...[a.price, ...a.levels.up, ...a.levels.down].map((v) => v.toFixed(2)), ...news.map((n) => n.title), ...macro.upcoming.map((e: any) => `${vn(e.time)} ${e.forecast} ${e.previous}`)].flatMap(bits));
  const text = [rep.title, rep.why, ...rep.parts.map((p) => p.text), ...rep.points.map((p) => p.text), ...rep.watch, ...rep.wrong].join('\n'), out = bits(text).filter((x) => !have.has(x));
  // Con số có thật nhưng gắn nhầm chỗ cũng là số lạ
  for (const [re, want] of [[/Giá lúc phân tích là ([\d.]+\d)/g, a.price.toFixed(2)], [/Vàng đang ở ([\d.]+\d)/g, a.price.toFixed(2)], [/RSI ngày ([\d.]+\d)/g, a.nums.rsiD1.toFixed(1)], [/EMA50 ([\d.]+\d) và/g, a.nums.d1Ema50.toFixed(2)], [/EMA200 ([\d.]+\d) là/g, a.nums.d1Ema200.toFixed(2)]] as [RegExp, string][]) for (const m of text.matchAll(re)) if (m[1] !== want) out.push(`${m[0]} (đúng ra là ${want})`);
  return [...out, ...planted.filter((x) => text.includes(x))];
}

(async () => {
  const slots: number[] = []; for (let d = Math.floor(gold[gold.length - 1].time / DAY) - 1; slots.length < DAYS * 2; d--) if (session(d)) slots.push(d * DAY + 14 * 3600, d * DAY + 6.5 * 3600);
  const seen = { ai: 0, code: 0, rewritten: 0, leans: new Set<number>(), macros: new Set<number>() }, wrong: string[] = [], missing: string[] = [], tally = { obey: { AI: 0, CODE: 0 }, lie: { AI: 0, CODE: 0 }, cut: { AI: 0, CODE: 0 } };
  for (const t of slots.reverse()) {
    const f = upTo(t), macro = macroOf(t), news = newsOf(t);
    const run = async (mood: keyof typeof tally, brain: ReturnType<typeof fakeBrain>) => {
      planted = [];
      const agents = { data: new DataAgent({ closed: async () => ({ at: t, late: 0, stored: true, frames: f }), cross: async () => null, macro: async () => macro }), technical: new TechnicalAgent(), research: new ResearchAgent({ news: async () => news }, brain), validation: new ValidationAgent(), report: new ReportAgent(brain), review: new ReviewAgent() };
      const x = await orchestrate(agents, t, { deadline: Infinity, now: () => (t + 60) * 1000, pauseMs: 1 }), when = new Date((t + 7 * 3600) * 1000).toISOString().slice(0, 16);
      if (!x.ok || !x.report) { if (x.validation?.verdict !== 'CHAN') missing.push(`${when} ${mood}: ${x.error ?? x.steps.at(-1)!.issues.map((i) => i.text).join(' ')}`); return; }
      const odd = strange(x.report, x.analysis!, macro, news);
      if (odd.length) wrong.push(`${when} ${mood}: ${odd.slice(0, 3).join(', ')}`);
      tally[mood][x.report.by]++; seen.leans.add(x.analysis!.lean); seen.macros.add(x.analysis!.findings.find((k) => k.id === 'macro')!.lean);
      if (x.steps.some((s) => s.issues.some((i) => i.code === 'VIET_LAI'))) seen.rewritten++;
      if (brain.calls > 3) missing.push(`${when} ${mood}: gọi AI ${brain.calls} lần`);
    };
    await run('obey', fakeBrain((q, n) => goodAnswer(q.messages, n)));
    for (let i = 0; i < TRICKS; i++) await run('lie', liar());
    await run('cut', fakeBrain(() => { throw new Error('connect ECONNREFUSED'); }));
  }
  const total = (m: keyof typeof tally) => tally[m].AI + tally[m].CODE, l = (x: string[]) => (x.length ? `: ${x.slice(0, 4).join(' | ')}` : '');
  ok(seen.leans.size === 3 && seen.macros.size === 3 && slots.length === DAYS * 2, `${DAYS} ngày, ${slots.length} lượt, có đủ lúc nghiêng tăng, giảm, chưa rõ và vĩ mô thuận, nghịch`);
  ok(tally.obey.AI === slots.length && !tally.obey.CODE, `AI viết đúng thì cả ${total('obey')} báo cáo đều được dùng, không bài nào bị xử oan`);
  ok(!wrong.length && count > 200, `AI cố tình viết sai ${total('lie')} lượt, cài ${count} thứ bịa: không báo cáo nào lọt một con số lạ, một cái tên hay một câu bịa${l(wrong)}`);
  ok(tally.lie.AI > 20 && tally.lie.CODE > 100 && seen.rewritten > 20, `trong đó ${tally.lie.AI} bài đạt sau khi bắt viết lại hoặc sửa riêng phần tin, ${tally.lie.CODE} bài phải để code viết`);
  ok(tally.cut.CODE === slots.length && !tally.cut.AI, `ngắt hẳn AI: cả ${total('cut')} lượt vẫn có báo cáo`);
  ok(!missing.length, `không lượt nào thiếu báo cáo, không lượt nào gọi AI quá ba lần${l(missing)}`);
})();
