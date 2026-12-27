import type { Analysis, FindingId, Lean, Level } from '../analysis/types';
import { DAY } from '../data/calendar';
import { eventName } from '../market/event-names';
import type { MacroSnapshot } from '../market/macro.service';
import { makeBrief, OWN, reversed } from './brief';
import { wrongMoves } from './check-moves';
import { wrongStates } from './check-states';
import { adviceIn, forecastIn, junkIn, strangeNames, strangeNumbers, strangePairs } from './check-text';
import { newsLine, PartId } from './prompts';
import type { Point, Research } from './research.agent';

export type Part = { id: PartId; name: string; text: string };
export type Report = {
  /** Giây UTC, số liệu tính tới lúc này */
  at: number; price: number; lean: Lean; level: Level;
  /** Kết luận và lý do, luôn lấy thẳng từ phần phân tích, AI không được đụng vào */
  title: string; why: string;
  /** Câu nhắc khi nhận định ngược với phía mà luật phiên Mỹ cho phép, để người đọc không lẫn hai phần */
  clash: string | null;
  by: 'AI' | 'CODE'; model: string | null;
  /** Vì sao code phải viết thay AI */
  reason: string | null;
  parts: Part[]; points: Point[];
  /** Mức giá và tin sắp ra đáng để ý */
  watch: string[];
  /** Điều gì làm nhận định này sai. Báo cáo nào cũng phải có. */
  wrong: string[];
  missing: string[];
  findings: { id: FindingId; name: string; lean: Lean; text: string }[];
};
export type ReportIn = { analysis: Analysis; research: Research | null; macro: MacroSnapshot | null };
type Found = { id: string; name: string; result: 'DAT' | 'CHAN'; text: string };

const NAMES: Record<PartId, string> = { 'tom-tat': 'Tóm tắt', gia: 'Giá', 'boi-canh': 'Bối cảnh' }, px = (v: number) => v.toFixed(2), SOON = 3 * DAY;
const vn = (t: number) => { const d = new Date((t + 7 * 3600) * 1000).toISOString(); return `${d.slice(11, 16)} ngày ${+d.slice(8, 10)}/${+d.slice(5, 7)}`; };

const COUNT = ['không', 'một', 'hai', 'ba', 'bốn'];
/** App nói nghiêng khi một bên hơn bên kia ít nhất hai trong bốn nhận định. Nói rõ còn dư mấy cái trước khi hết nghiêng. */
function balance(a: Analysis): string {
  if (!a.lean) return 'Khi một bên hơn bên kia từ hai nhận định trở lên thì app mới nói là nghiêng.';
  const votes = a.findings.filter((f) => f.id !== 'volatility' && f.lean), same = votes.filter((f) => f.lean === a.lean).length, lose = same - (votes.length - same) - 1;
  return `${lose === 1 ? 'Chỉ cần một' : `Khi ${COUNT[lose]}`} trong ${COUNT[same]} nhận định đang nghiêng ${a.lean > 0 ? 'tăng' : 'giảm'} không còn nghiêng nữa thì app thôi nói là nghiêng.`;
}

/** Ghép báo cáo. parts là phần văn xuôi, do AI hoặc code viết. Mọi phần còn lại do code lo, nên hai bản luôn giống nhau ở kết luận, nguồn và cảnh báo. */
function assemble({ analysis: a, research, macro }: ReportIn, texts: Record<PartId, string>, who: Pick<Report, 'by' | 'model' | 'reason'>): Report {
  const note = (head: string) => a.notes.filter((n) => n.startsWith(head)), big = note('Trong 24 giờ tới'), clash = note('Luật phiên Mỹ')[0] ?? null, loud = a.notes.filter((n) => !big.includes(n) && n !== clash);
  // Tin trong 24 giờ tới đã nằm ở phần "nhận định sai khi", ở đây chỉ nhắc những tin xa hơn
  const later = new Map<number, Set<string>>();
  for (const e of macro?.upcoming ?? []) { const t = Date.parse(e.time) / 1000; if (t >= a.at + (big.length ? DAY : 0) && t < a.at + SOON) later.set(t, (later.get(t) ?? new Set()).add(eventName(e.title, false))); }
  return {
    at: a.at, price: a.price, lean: a.lean, level: a.level, title: a.text, why: a.why, clash, ...who,
    parts: (Object.keys(NAMES) as PartId[]).map((id) => ({ id, name: NAMES[id], text: texts[id] })),
    points: research?.points ?? [], missing: research?.missing ?? ['tin tức'],
    watch: [
      ...(a.levels.up.length ? [`Phía trên: ${px(a.levels.up[0])}, đỉnh 4 giờ gần nhất chưa bị phá.`] : []), ...(a.levels.down.length ? [`Phía dưới: ${px(a.levels.down[0])}, đáy 4 giờ gần nhất chưa bị phá.`] : []),
      ...[...later].sort(([x], [y]) => x - y).slice(0, 2).map(([t, names]) => `Tin lớn lúc ${vn(t)}: ${[...names].slice(0, 3).join(', ')}.`), ...loud,
    ],
    wrong: [
      ...(a.flip ? [a.flip.text] : []), ...big,
      balance(a),
    ],
    findings: a.findings.map(({ id, name, lean, text }) => ({ id, name, lean, text })),
  };
}

/** Bản do code viết: ghép các câu có sẵn của phần phân tích. Lời khô hơn nhưng không bao giờ phụ thuộc vào AI. */
export function byCode(input: ReportIn, reason: string | null): Report {
  const { analysis: a, research } = input, of = (id: FindingId) => a.findings.find((f) => f.id === id)!.text, clash = a.conflicts.find((c) => c.heavy) ?? a.conflicts[0];
  const news = !research || research.missing.includes('tin tức') ? 'Lượt này chưa có phần tin tức.' : research.quiet ? 'Không có tin nào đáng kể với vàng từ phiên trước tới giờ.' : research.by === 'CODE' ? 'Các tin bên dưới là tiêu đề gốc, chưa được tóm tắt.' : 'Tin đáng chú ý nằm ở bên dưới.';
  return assemble(input, {
    'tom-tat': `${a.why}.${clash ? ` ${clash.text}` : ''}`,
    gia: `${of('trend')}. ${of('momentum')}. ${of('structure')}. ${of('volatility')}.`,
    'boi-canh': `${of('macro')}. ${news}`,
  }, { by: 'CODE', model: null, reason });
}
export const byAi = (input: ReportIn, texts: Record<PartId, string>, model: string) => assemble(input, texts, { by: 'AI', model, reason: null });

// ---------- Soát lần cuối ----------
/** Mọi chữ có con số thật mà báo cáo được phép dùng: lời của phần phân tích, các ý tin đã soát và lịch tin */
function corpus({ analysis: a, research, macro }: ReportIn): string {
  return [
    a.text, a.why, a.flip?.text ?? '', ...a.notes, ...a.conflicts.map((c) => c.text), ...a.findings.flatMap((f) => [f.text, f.why, ...f.reasons.map((r) => r.text)]), `Giá ${px(a.price)}`,
    ...[...a.levels.up, ...a.levels.down].map((v) => `Mức ${px(v)}, khung 4 giờ`), ...(research?.points.map((p) => p.text) ?? []), ...(macro?.upcoming ?? []).map((e) => `${e.title} ${eventName(e.title)} ${vn(Date.parse(e.time) / 1000)} ${e.forecast} ${e.previous}`),
  ].join('\n');
}
/** Soát lại cả báo cáo như một người chưa thấy nó bao giờ: từ số liệu gốc và tin gốc, không tin vào những gì agent Báo cáo tự khai */
export function reviewReport(r: Report, input: ReportIn): Found[] {
  const { analysis: a, research } = input, source = corpus(input), prose = r.parts.map((p) => p.text).join('\n'), all = [r.title, r.why, r.clash ?? '', prose, ...r.watch, ...r.wrong].join('\n');
  const found = (id: string, name: string, bad: string | null | false, good: string): Found => ({ id, name, result: bad ? 'CHAN' : 'DAT', text: bad || good });
  const odd = strangePairs(all, source), count = (all.match(/\d+(?:[.,:/]\d+)*/g) ?? []).length + r.points.reduce((s, p) => s + (p.text.match(/\d+(?:[.,:/]\d+)*/g) ?? []).length, 0);
  const links = new Map((research?.read ?? []).map((n) => [n.link, n])), news = r.points.filter((p) => p.kind === 'TIN'), macroText = a.findings.find((f) => f.id === 'macro')!.reasons.map((x) => x.text).join('\n');
  const orphan = r.points.find((p) => !p.sources.length || p.sources.some((s) => !/^https?:\/\/\S+$/.test(s.url)) || (p.kind === 'TIN' && p.sources.some((s) => !links.has(s.url))));
  const loose = r.points.flatMap((p) => { const text = p.kind === 'TIN' ? p.sources.map((s) => links.get(s.url)).filter((n) => !!n).map((n) => newsLine(n!)).join('\n') : macroText; return [...strangeNumbers(p.text, text), ...(r.by === 'AI' && p.kind === 'TIN' ? [...strangeNames(p.text, text), ...wrongMoves(p.text, text)] : [])]; });
  const against = r.by === 'AI' ? [...reversed(prose, makeBrief(a, [])), ...wrongStates(prose, a), ...wrongMoves(prose, news.map((p) => p.text).join('\n'), OWN)] : [], names = r.by === 'AI' ? strangeNames(prose, `${source}\n${NAMES['boi-canh']}`) : [], junk = r.by === 'AI' ? r.parts.map((p) => junkIn(p.text)).find((x) => x) : null, talk = [prose, ...news.map((p) => p.text)].join('\n');
  const guess = forecastIn(talk), tip = adviceIn(talk), hole = r.parts.find((p) => !p.text.trim());
  return [
    found('so-bao-cao', 'Con số có thật', odd.length > 0 && `Con số không có trong số liệu: ${odd.slice(0, 5).join(', ')}.`, `Cả ${count} con số trong báo cáo đều có trong số liệu.`),
    found('nguon', 'Ý nào cũng có nguồn', (orphan && `Ý không có nguồn đọc được: "${orphan.text.slice(0, 80)}".`) || (loose.length > 0 && `Ý không khớp với tin gốc: ${loose.slice(0, 5).join(', ')}.`), r.points.length ? `${r.points.length} ý đều kèm nguồn và khớp với nguồn.` : 'Lượt này không có ý nào cần dẫn nguồn.'),
    found('khop', 'Khớp kết luận', r.lean !== a.lean || r.level !== a.level || r.title !== a.text ? 'Kết luận của báo cáo khác với phần phân tích.' : against.length > 0 && `Báo cáo nói ngược số liệu: ${against[0]}.`, 'Báo cáo không nói khác phần phân tích ở chỗ nào.'),
    found('loi-bao-cao', 'Chỉ mô tả', junk ? `Báo cáo ${junk}.` : names.length ? `Tên không có trong số liệu: ${names.join(', ')}.` : guess ? `Báo cáo đoán giá: "${guess}".` : tip && `Báo cáo khuyên giao dịch: "${tip}".`, 'Báo cáo chỉ mô tả, không khuyên giao dịch và không đoán giá.'),
    found('du-phan', 'Đủ phần', hole ? `Phần ${hole.name} bị trống.` : !r.wrong.length && 'Báo cáo chưa nói điều gì làm nhận định sai.', 'Báo cáo đủ phần, có mức chắc chắn và điều làm nhận định sai.'),
  ];
}
