import type { Analysis, Finding, Lean } from '../analysis/types';
import { wrongEffects } from './check-effects';
import { wrongMoves } from './check-moves';
import { wrongStates } from './check-states';
import { adviceIn, forecastIn, junkIn, strangeNames, strangePairs, word } from './check-text';

/**
 * Tài liệu giao cho AI viết báo cáo, và phần soát bài nó nộp.
 *
 * Mọi con số của app được thay bằng mã như {rsiD1}. AI muốn nhắc số nào thì chép mã, app tự điền số thật vào sau, nên AI không có
 * cách nào viết sai một con số. Việc còn lại là soát xem nó gắn mã đúng chỗ chưa, có nói ngược chiều số liệu không, và có thêm thắt gì không.
 */
type Kind = 'GIA' | 'EMA20' | 'EMA50' | 'EMA200' | 'RSI' | 'DINH' | 'DAY' | 'BIEN_DO' | 'LOI_SUAT' | 'DO_LA';
type Frame = 'ngày' | '4 giờ' | '1 giờ';
/** text: chữ sẽ hiện ra. sign: chiều thay đổi của số đó, 0 nếu nó không phải là một thay đổi. also: chữ bắt buộc phải có trong cùng câu. */
export type Code = { text: string; kind: Kind; frame: Frame | null; sign: Lean; also?: RegExp };
/** firm: app đã chốt chiều của thứ này, nên khi chiều là 0 thì nói tăng hay giảm đều sai */
type Way = { name: string; re: RegExp; lean: Lean; firm?: boolean };
export type Brief = { facts: string; codes: Map<string, Code>; ways: Way[]; lean: Lean; level: string; macro: Lean; news: string; a: Analysis };
/** Chiều của những thứ này app có số riêng để soát, không lấy theo tin */
export const OWN = ['vàng', 'đồng đô la', 'lợi suất'];

const LEVEL = { THAP: 'thấp', VUA: 'vừa', CAO: 'cao' }, sign = (x: number): Lean => (x > 0 ? 1 : x < 0 ? -1 : 0), told = (l: Lean) => (l > 0 ? 'nghiêng tăng' : l < 0 ? 'nghiêng giảm' : 'chưa nghiêng');
/** Hai phiếu ngược nhau thì coi như không có chiều, để khỏi bắt lỗi oan */
const agree = (...l: Lean[]): Lean => (l.includes(1) && l.includes(-1) ? 0 : l.find((x) => x) ?? 0);

// ---------- Che số ----------
const FRAME: Record<string, Frame> = { d1: 'ngày', h4: '4 giờ', h1: '1 giờ' };
function describe(key: string, text: string, value: number, line: string): Code {
  const frame = FRAME[key.slice(0, 2)] ?? (/D1$/.test(key) ? 'ngày' : /H4$/.test(key) ? '4 giờ' : null), base = { text, frame, sign: 0 as Lean };
  if (/Ema\d+$/.test(key)) return { ...base, kind: key.match(/Ema\d+$/)![0].toUpperCase() as Kind };
  if (/^rsi/.test(key)) return { ...base, kind: 'RSI' };
  if (/Break$/.test(key)) return { ...base, kind: /trên đỉnh/.test(line) ? 'DINH' : 'DAY' };
  if (/^(?:atr|adr|today|volRatio)/.test(key)) return { ...base, frame: null, kind: 'BIEN_DO' };
  if (/^(?:real10|y2)/.test(key)) return { ...base, kind: 'LOI_SUAT', sign: /Bp$/.test(key) ? sign(value) : 0, also: /^y2/.test(key) ? /2 năm|hai năm/i : /lợi suất thực/i };
  if (/^dxy/.test(key)) return { ...base, kind: 'DO_LA', sign: /Pct$/.test(key) ? sign(value) : 0 };
  if (/^ret\d+$/.test(key)) return { ...base, kind: 'GIA', sign: sign(value), also: new RegExp(`${key.slice(3)} phiên`) };
  return { ...base, kind: 'GIA', also: key === 'ruleRef' ? /100 phiên/ : undefined };
}
/** Loại số nào đứng được ở chỗ này, tuỳ chữ đứng trước và đơn vị. Nhờ vậy hai số tình cờ bằng nhau không bị lẫn mã. */
function slot(before: string, unit: string): RegExp {
  const ema = before.match(/EMA(\d+) $/)?.[1];
  if (ema) return new RegExp(`Ema${ema}$`);
  if (/RSI[^,;]*$/.test(before)) return /^rsi/;
  if (unit === '$') return /^(?:atr[DH]1|adr14|todayRange)$/;
  if (unit === 'bp') return /Bp$/;
  if (/đô la/i.test(before)) return unit ? /^dxyPct$/ : /^dxy$/;
  if (unit === '%') return /lợi suất/i.test(before) ? /^(?:real10|y2)$/ : /^(?:ret\d+|atrRank|todayPct)$/;
  return /(?:bằng|gấp) $/.test(before) ? /^volRatio$/ : /^(?:price|flip|(?:d1|h4|h1)Break|rule\w+|up\d|down\d)$/;
}
/** Thay từng con số trong một câu bằng mã của nó */
export function mask(line: string, nums: Record<string, number>, codes: Map<string, Code>): string {
  const own = /^Khung ngày/.test(line) ? 'd1' : /^Khung 4 giờ/.test(line) ? 'h4' : /^Khung 1 giờ/.test(line) ? 'h1' : '-', used = new Set<string>();
  const rank = (k: string) => (k.startsWith(own) ? 0 : 1) + (used.has(k) ? 2 : 0); // cùng khung thì xét trước, đã dùng trong câu thì xét sau
  const take = (shown: string, digits: string, unit: string, before: string) => {
    const v = Number(digits), tol = 0.5 * 10 ** -(digits.split('.')[1]?.length ?? 0) + 1e-9, fit = slot(before, unit);
    const key = Object.keys(nums).filter((k) => fit.test(k) && Math.abs(Math.abs(nums[k]) - v) <= tol).sort((x, y) => rank(x) - rank(y))[0];
    if (!key) return shown;
    used.add(key);
    codes.set(key, describe(key, shown, nums[key], line));
    return `{${key}}`;
  };
  return line.replace(/ Luật phiên Mỹ cũng so hai giá này\./, '').replace(/ \(tương quan [^)]*\)/g, '')
    .replace(/cột MACD ([+−])\d+\.\d+/g, (_, s) => `cột MACD ${s === '+' ? 'dương' : 'âm'}`)
    .replace(/([+−])(\d+\.\d+)%/g, (_, s, d, i, all) => `${s === '+' ? 'tăng' : 'giảm'} ${take(`${d}%`, d, '%', all.slice(0, i))}`)
    .replace(/(\d+\.\d+)([%$]?)/g, (shown, d, u, i, all) => take(shown, d, u, all.slice(0, i)))
    .replace(/(\d+) điểm cơ bản/g, (shown, d, i, all) => take(shown, d, 'bp', all.slice(0, i)))
    .replace(/(?<=rộng hơn |bằng )(\d+)%/g, (shown, d, i, all) => take(shown, d, '%', all.slice(0, i)));
}

// ---------- Soạn tài liệu ----------
/** Viết lại các câu nhiều ký hiệu thành lời. AI thấy bảng số thì sẽ chép lại bảng số, thấy lời thì mới kể bằng lời. */
const plain = (s: string) => s
  .replace(/EMA\d+ [\d.]+ nằm (trên|dưới) EMA\d+ [\d.]+, giá (trên|dưới|ở giữa)(?: cả hai)?/, (_, short, side) => (side === 'ở giữa' ? 'giá nằm giữa hai đường trung bình' : `giá nằm ${side} các đường trung bình${short === side ? '' : `, nhưng các đường này chưa xếp theo chiều ${side === 'trên' ? 'tăng' : 'giảm'}`}`))
  .replace(/cột MACD [+−]\d+\.\d+, gần như bằng không/, 'lực hai bên gần như bằng nhau').replace(/cột MACD [+−]\d+\.\d+, /, '')
  .replace(/(tăng|giảm) tiếp diễn \(BOS\)/, (_, w) => `đi tiếp ${w === 'tăng' ? 'lên' : 'xuống'}`).replace(/ \((?:CHoCH|ATR 14)\)/g, '')
  .replace(/^(.*): chưa đủ để tác động tới vàng/, (_, told) => `${told}: ${slight(told)}`);
/** "Chưa đủ để tác động tới vàng" mà không nói tác động về phía nào thì AI tự đoán, và hay đoán ngược */
const slight = (told: string) => {
  const up = /(?<!\p{L})tăng(?!\p{L})/u.test(told), down = /(?<!\p{L})giảm(?!\p{L})/u.test(told);
  return up === down ? 'chưa tác động gì tới vàng' : up ? 'đi lên là bất lợi cho vàng, nhưng mức này quá nhỏ nên chưa gây áp lực rõ' : 'đi xuống là có lợi cho vàng, nhưng mức này quá nhỏ nên chưa đủ hỗ trợ giá';
};
export function makeBrief(a: Analysis, news: string[]): Brief {
  const codes = new Map<string, Code>(), hide = (s: string) => mask(s, a.nums, codes), by = (id: Finding['id']) => a.findings.find((f) => f.id === id)!;
  codes.set('price', { text: a.price.toFixed(2), kind: 'GIA', frame: null, sign: 0 });
  // Phần vĩ mô đã nói rõ thuận hay bất lợi cho vàng ở cuối câu, ghi thêm "(giảm)" cạnh "lợi suất tăng" chỉ làm AI rối
  const mark = (id: Finding['id'], l: Lean) => (id === 'volatility' || id === 'macro' ? '' : l > 0 ? '(tăng) ' : l < 0 ? '(giảm) ' : '(không nghiêng) ');
  const head = (f: Finding) => (f.id === 'macro' ? 'VĨ MÔ (lợi suất trái phiếu Mỹ và chỉ số đô la)' : f.name.toUpperCase());
  const facts = [
    `KẾT LUẬN CỦA APP: ${a.text}. Mức chắc chắn ${LEVEL[a.level]}: ${hide(a.why)}.`, 'Giá lúc phân tích: {price}',
    ...a.findings.map((f) => `\n${head(f)}${f.id === 'volatility' ? '' : `, ${told(f.lean)}`}: ${f.text}.\n${f.reasons.map((r) => `- ${mark(f.id, r.lean)}${hide(plain(r.text))}`).join('\n')}`),
    `\nCHỖ NGƯỢC NHAU:\n${a.conflicts.map((c) => `- ${hide(c.text)}`).join('\n') || '- Không có'}`,
    ...(a.notes.length ? [`\nLƯU Ý CỦA APP:\n${a.notes.map((n) => `- ${hide(n.replace(/, nên khoảng cắt lỗ[^.]*/, ''))}`).join('\n')}`] : []),
    `\nTIN ĐÃ SOÁT:\n${news.map((n) => `- ${n}`).join('\n') || '- Lượt này không có tin'}`,
  ].join('\n');
  const trend = by('trend'), momentum = by('momentum'), structure = by('structure'), bp = (k: string): Lean => sign(a.nums[k] ?? 0), pct = Number((a.nums.dxyPct ?? 0).toFixed(1));
  // Khung nào cũng có vài số đo. Ngược nhau thì nói bên nào cũng có lý, còn không số đo nào nghiêng thì nói tăng hay giảm đều sai.
  const frame = (name: string, find: RegExp, ...l: Lean[]): Way => ({ name, re: find, lean: agree(...l), firm: l.every((x) => !x) });
  const ways: Way[] = [
    { name: 'xu hướng lớn', re: word('xu hướng(?! (?:khung|ngắn|nhỏ|trong ngày|4|1|bốn|một))|bức tranh lớn'), lean: trend.lean, firm: true },
    frame('khung ngày', word('khung ngày'), trend.lean, trend.reasons[0].lean, trend.reasons[1].lean, structure.reasons[0].lean),
    frame('khung 4 giờ', word('(?:khung )?(?:4|bốn) giờ|H4'), trend.reasons[2].lean, structure.reasons[1].lean, momentum.reasons[3].lean),
    frame('khung 1 giờ', word('(?:khung )?(?:1|một) giờ|H1'), trend.reasons[3].lean, structure.reasons[2].lean),
    { name: 'đà', re: word('động lượng|đà(?! (?:tăng|giảm|hồi|bán|mua|phục hồi))'), lean: momentum.lean, firm: true },
    { name: 'lợi suất thực', re: word('lợi suất thực'), lean: bp('real10Bp') }, { name: 'lợi suất 2 năm', re: word('lợi suất (?:kỳ hạn )?(?:2|hai) năm'), lean: bp('y2Bp') },
    { name: 'lợi suất', re: word('lợi suất(?! (?:thực|kỳ hạn|2|hai))'), lean: agree(bp('real10Bp'), bp('y2Bp')) }, { name: 'đồng đô la', re: word('đô la|USD|DXY|bạc xanh'), lean: sign(pct) },
  ];
  return { facts, codes, ways, lean: a.lean, level: LEVEL[a.level], macro: by('macro').lean, news: news.join('\n'), a };
}

/** Điền số thật vào chỗ của mã. Bỏ đơn vị bị lặp khi AI tự thêm. */
export const fill = (text: string, codes: Map<string, Code>) => text.replace(/\{(\w+)\}/g, (all, k) => codes.get(k)?.text ?? all).replace(/%\s?%/g, '%').replace(/%\s?phần trăm/g, '%').replace(/\$\s?(?:\$|USD|đô la|đô)/g, '$').replace(/(điểm cơ bản)\s+điểm cơ bản/g, '$1');

// ---------- Soát bài ----------
const MENTION: Record<Exclude<Kind, 'GIA'>, RegExp> = { EMA20: /EMA ?20(?!\d)/gi, EMA50: /EMA ?50(?!\d)/gi, EMA200: /EMA ?200(?!\d)/gi, RSI: /RSI/gi, DINH: word('đỉnh|kháng cự', 'giu'), DAY: word('đáy|hỗ trợ', 'giu'), BIEN_DO: word('biên độ|dao động|mỗi giờ|mỗi ngày|đã đi|ATR', 'giu'), LOI_SUAT: word('lợi suất', 'giu'), DO_LA: word('đô la|USD|DXY', 'giu') };
const PRICE = word('giá|vàng', 'giu');
const NAME: Record<Kind, string> = { GIA: 'giá', EMA20: 'EMA20', EMA50: 'EMA50', EMA200: 'EMA200', RSI: 'RSI', DINH: 'đỉnh', DAY: 'đáy', BIEN_DO: 'biên độ', LOI_SUAT: 'lợi suất', DO_LA: 'chỉ số đô la' };
const TIME: [Frame, RegExp][] = [['ngày', word('khung ngày|RSI ngày|D1', 'giu')], ['4 giờ', word('(?:4|bốn) giờ|H4', 'giu')], ['1 giờ', word('(?:1|một) giờ|H1', 'giu')]];
const lastAt = (re: RegExp, s: string) => { let at = -1; for (const m of s.matchAll(re)) at = m.index!; return at; };
const nearest = <T>(list: [T, RegExp][], s: string): T | null => list.map(([k, re]) => [k, lastAt(re, s)] as [T, number]).filter(([, at]) => at >= 0).sort((x, y) => y[1] - x[1])[0]?.[0] ?? null;

/** Câu đang gọi con số này là gì, nếu gọi sai thì trả lại tên nó đang bị gọi. before: phần câu đứng trước mã. */
function miscalled(kind: Kind, before: string, whole: string): string | null {
  const clause = before.split(/[,;:]/).pop()!, list = Object.entries(MENTION) as [Exclude<Kind, 'GIA'>, RegExp][], near = nearest(list, before), here = nearest(list, clause);
  if (kind === 'GIA') return here && lastAt(MENTION[here], clause) > lastAt(PRICE, clause) ? NAME[here] : null;
  if (kind === 'BIEN_DO') return whole.match(MENTION.BIEN_DO) ? null : 'thứ khác';
  if (kind === 'DINH' || kind === 'DAY') return here && here !== kind ? NAME[here] : null; // "đóng dưới {h4Break}" không nói đáy cũng được, nhưng gọi đáy là đỉnh thì sai
  if (/(?:giá|vàng)(?: \p{L}+)? $/iu.test(before)) return NAME.GIA; // "giá {d1Ema50}" là gọi nhầm một đường trung bình thành giá
  return near ? (near === kind ? null : NAME[near]) : whole.match(MENTION[kind]) ? null : 'thứ khác';
}
/** Mã có được gắn đúng vào thứ nó đo không: "RSI {rsiD1}" thì đúng, "giá {d1Ema50}" thì sai */
function misplaced(text: string, codes: Map<string, Code>): string[] {
  const out: string[] = [];
  for (const line of text.split(/(?<=[.!?;])\s+/)) for (const m of line.matchAll(/\{(\w+)\}/g)) {
    const c = codes.get(m[1]), before = line.slice(0, m.index).replace(/\{\w+\}/g, ''), clause = before.split(/[,;:]/).pop()!;
    if (!c) { out.push(`Mã {${m[1]}} không có trong danh sách`); continue; }
    const time = nearest(TIME, before), whole = line.replace(/\{\w+\}/g, ''), called = miscalled(c.kind, before, whole);
    if (called) out.push(`Mã {${m[1]}} là ${NAME[c.kind]} nhưng câu đang nói về ${called}`);
    else if (c.frame && time && time !== c.frame) out.push(`Mã {${m[1]}} là số của khung ${c.frame} nhưng câu đang nói về khung ${time}`);
    else if (c.also && !c.also.test(whole)) out.push(`Câu có mã {${m[1]}} phải nói rõ ${c.also.source.replace(/\|.*/, '')}`);
    const up = lastAt(UPS, clause), down = lastAt(DOWNS, clause);
    if (c.sign && Math.max(up, down) >= 0 && (up > down ? 1 : -1) !== c.sign) out.push(`Mã {${m[1]}} là mức ${c.sign > 0 ? 'tăng' : 'giảm'}, câu lại viết ${c.sign > 0 ? 'giảm' : 'tăng'}`);
  }
  return out;
}

const UP = 'tăng|lên|hồi|đi lên|mạnh lên|leo', DOWN = 'giảm|xuống|yếu đi|suy yếu|lùi|rơi|tụt', UPS = word(UP, 'giu'), DOWNS = word(DOWN, 'giu');
/** Bỏ những chỗ chữ "tăng", "giảm" không nói về chiều của chủ ngữ: "lực tăng đang yếu dần", "chưa giảm" */
const bare = (s: string) => {
  const force = word('(?:đà|lực|sức|áp lực|phe|bên) (?:tăng|giảm|bán|mua)', 'giu'), calm = s.replace(word(`(?:chưa|không|ngừng|hết|thôi|bớt|khỏi) (?:\\p{L}+ )?(?:${UP}|${DOWN})`, 'giu'), ' ');
  return force.test(calm) ? calm.replace(force, ' ').replace(word('mạnh lên|mạnh hơn|tăng lên|yếu đi|yếu dần|suy yếu|giảm đi|giảm dần', 'giu'), ' ') : calm;
};
/** Chữ nói rằng chưa bên nào thắng */
const CALM = /(?<!\p{L})(?:chưa|không|chẳng)(?: \p{L}+){0,2}? (?:nghiêng|ngả|rõ|ngã ngũ|dứt khoát)(?!\p{L})|đi ngang|lẫn lộn|giằng co|cân bằng/iu;
/** Câu nói ngược chiều với số liệu: lợi suất đang tăng mà viết là giảm */
export function reversed(text: string, b: Pick<Brief, 'ways' | 'lean' | 'level' | 'macro'>): string[] {
  const out: string[] = [], say = (l: number) => (l > 0 ? 'tăng' : 'giảm');
  for (const line of text.split(/(?<=[.!?])\s+|\n/)) {
    let small: Way | undefined; // khung nhỏ mà câu này đang nói tới
    for (const raw of line.split(/[.,;:!?()]|(?<!\p{L})(?:nhưng|còn|trong khi|dù|mặc dù|tuy|song|khi|trái lại|ngược lại|và|mà|do|vì|bởi|nhờ|khiến|làm)(?!\p{L})/u)) {
      const s = bare(raw), up = !!s.match(UPS), down = !!s.match(DOWNS), calm = !up && !down && CALM.test(raw);
      small = b.ways.find((w) => /^khung \d/.test(w.name) && w.re.test(s)) ?? small;
      // "Khung 4 giờ vừa phá đỉnh, cho thấy xu hướng tăng": xu hướng ở đây là của khung 4 giờ, không phải xu hướng lớn
      const hit = [...new Set(b.ways.filter((w) => w.re.test(s)).map((w) => (w === b.ways[0] && small && !/lớn|chính|dài hạn|bức tranh/iu.test(s) ? small : w)))], leans = hit.map((w) => w.lean).filter(Boolean), quote = `: "${raw.trim()}"`;
      if (up !== down && leans.length && new Set(leans).size === 1 && leans[0] !== (up ? 1 : -1)) out.push(`${hit.find((w) => w.lean)!.name} đang ${say(leans[0])}, câu lại viết ${up ? 'tăng' : 'giảm'}${quote}`);
      if (up !== down && hit.length === 1 && hit[0].firm && !hit[0].lean) out.push(`App chưa thấy ${hit[0].name} nghiêng về bên nào, câu lại viết ${up ? 'tăng' : 'giảm'}${quote}`);
      if (calm && hit.length === 1 && hit[0].firm && hit[0].lean) out.push(`App thấy ${hit[0].name} đang ${say(hit[0].lean)}, câu lại viết là chưa rõ${quote}`);
      if (calm && !hit.length && b.lean && word('app|số liệu|kết luận|hai bên').test(s)) out.push(`Kết luận của app là ${told(b.lean)}, câu lại viết là chưa nghiêng${quote}`);
      const said = s.match(/nghiêng (?:hẳn |hơi |rõ )?(?:về )?(?:phía |bên )?(tăng|giảm)/iu);
      if (said && !hit.length && !word('động lượng|đà|cấu trúc|vĩ mô|số đo|khung|chỉ có').test(s) && b.lean !== (said[1].toLowerCase() === 'tăng' ? 1 : -1)) out.push(`Kết luận của app là ${told(b.lean)}, câu lại viết "${said[0]}"`);
      if (b.macro && word('vĩ mô|bối cảnh').test(s)) { const good = word('có lợi|thuận(?! chiều)|hỗ trợ|ủng hộ|nâng đỡ').test(s.replace(/bất lợi|không thuận|chưa thuận/giu, '')), bad = word('bất lợi|không thuận|gây áp lực|cản trở|kìm').test(s); if (good !== bad && (good ? 1 : -1) !== b.macro) out.push(`Vĩ mô đang ${b.macro > 0 ? 'thuận' : 'không thuận'} cho vàng, câu lại viết ngược${quote}`); }
    }
  }
  out.push(...wrongEffects(text, (name) => b.ways.find((w) => w.name === name)?.lean ?? 0));
  const sure = text.match(/(?:mức |độ )chắc chắn(?: của \p{L}+(?: \p{L}+)?)? (?:là |ở mức |đang |còn |chỉ |vẫn )*(thấp|vừa|trung bình|cao)/iu)?.[1]?.toLowerCase();
  if (sure && sure.replace('trung bình', 'vừa') !== b.level) out.push(`Mức chắc chắn của app là ${b.level}, bài lại viết ${sure}`);
  return out;
}

/** Mọi lỗi của một đoạn văn AI vừa viết, mỗi lỗi một câu để gửi lại cho nó sửa. Rỗng là đạt. */
export function faults(text: string, b: Brief): string[] {
  const shown = text.replace(/\{\w+\}/g, ' '), junk = junkIn(shown), guess = forecastIn(shown), tip = adviceIn(shown);
  return [
    ...(junk ? [`Đoạn văn ${junk}`] : []), ...misplaced(text, b.codes),
    ...strangePairs(shown, b.facts.replace(/\{\w+\}/g, ' ')).map((x) => `Con số "${x}" không có trong dữ liệu`), ...strangeNames(shown, b.facts).map((x) => `"${x}" không được nhắc tới trong dữ liệu`),
    ...reversed(text.replace(/\{\w+\}/g, ''), b), ...wrongStates(text, b.a, b.news), ...wrongMoves(shown, b.news, OWN).map((x) => x.replace('tin gốc', 'phần tin')), ...(guess ? [`Câu "${guess}" đoán giá sẽ đi đâu`] : []), ...(tip ? [`Câu "${tip}" khuyên giao dịch`] : []),
  ];
}
