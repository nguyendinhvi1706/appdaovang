import { analyze, enough } from '../analysis/analyze';
import type { Analysis, Lean } from '../analysis/types';
import { checkSide } from '../ai/chat-context';
import { DAY, dayOf, session } from '../data/calendar';
import { endOf, Frames, READ } from '../data/frames';
import type { Agent, AgentResult, Issue } from './agent';
import type { DataOut } from './data.agent';

export type Verdict = 'DAT' | 'CANH_BAO' | 'CHAN';
export type Check = { id: string; name: string; result: Verdict; text: string };
/** held: phần giá của nhận định đã giữ nguyên chiều được bao nhiêu phiên liền trước, null nếu không có chiều. more: có thể còn lâu hơn. */
export type ValidationOut = { verdict: Verdict; checks: Check[]; held: { sessions: number; more: boolean } | null };
export type ValidationIn = { data: DataOut; analysis: Analysis };

const LOOK_BACK = 10, near = (a: number, b: number, tol = 0.0051) => Math.abs(a - b) <= tol;
type Found = { result: Verdict; text: string };
const good = (text: string): Found => ({ result: 'DAT', text }), warn = (text: string): Found => ({ result: 'CANH_BAO', text }), stop = (text: string): Found => ({ result: 'CHAN', text });

/** Mọi câu chữ người dùng sẽ đọc, trừ phần thống kê cũ viết sẵn trong code */
const words = (a: Analysis) => [a.text, a.why, a.flip?.text ?? '', ...a.notes, ...a.conflicts.map((c) => c.text), ...a.findings.flatMap((f) => [f.text, f.why, ...f.reasons.map((r) => r.text)])];

/** Không có nến nào đóng sau thời điểm phân tích */
export function noFuture(frames: Frames, at: number): Found {
  const bad = READ.filter((tf) => frames[tf].some((c) => endOf(c.time, tf) > at));
  return bad.length ? stop(`Khung ${bad.join(', ')} có nến đóng sau lúc phân tích.`) : good('Mọi nến đều đã đóng trước lúc phân tích.');
}

/** Các mức giá được nhắc tới phải là đỉnh, đáy hoặc giá đóng có thật trong nến */
export function realPrices(frames: Frames, a: Analysis): Found {
  const has = (v: number) => READ.some((tf) => frames[tf].some((c) => near(c.high, v) || near(c.low, v))), last = frames['15m'][frames['15m'].length - 1].close;
  const levels = [...a.levels.up, ...a.levels.down, ...(a.flip ? [a.flip.price] : []), ...['d1Break', 'h4Break', 'h1Break'].map((k) => a.nums[k]).filter((x) => x != null)], ghost = levels.filter((v) => !has(v));
  if (!near(a.price, last)) return stop(`Giá dùng để phân tích (${a.price.toFixed(2)}) khác giá đóng của nến cuối (${last.toFixed(2)}).`);
  return ghost.length ? stop(`Mức giá không có trong nến: ${ghost.map((v) => v.toFixed(2)).join(', ')}.`) : good(`Cả ${levels.length} mức giá được nhắc tới đều có thật trong nến.`);
}

/** Mọi con số lẻ trong lời văn phải nằm trong bảng số gốc */
export function numbersMatch(a: Analysis): Found {
  const have = Object.values(a.nums).map(Math.abs), found = words(a).flatMap((t) => t.match(/\d+\.\d+/g) ?? []);
  const wrong = found.filter((s) => !have.some((v) => near(v, Number(s), 0.5 * 10 ** -(s.length - s.indexOf('.') - 1) + 1e-9)));
  return wrong.length ? stop(`Con số không khớp với số gốc: ${[...new Set(wrong)].slice(0, 5).join(', ')}.`) : good(`${found.length} con số trong lời văn đều khớp với số gốc.`);
}

/** Số nào cũng nằm trong khoảng có thể xảy ra, mức nào cũng nằm đúng phía so với giá */
export function sane({ price, levels, flip, nums, findings }: Analysis): Found {
  const bad: string[] = [], structure = findings.find((f) => f.id === 'structure')!.lean;
  if (!(nums.rsiD1 >= 0 && nums.rsiD1 <= 100)) bad.push('RSI');
  if (['atrD1', 'atrH1'].some((k) => k in nums && !(nums[k] > 0 && nums[k] < price * 0.2))) bad.push('ATR');
  if (Object.values(nums).some((v) => !Number.isFinite(v))) bad.push('số rỗng');
  if (levels.up.some((v) => v <= price) || levels.down.some((v) => v >= price)) bad.push('đỉnh đáy sai phía');
  if (flip && (structure > 0 ? flip.price >= price : flip.price <= price)) bad.push('mức đổi chiều sai phía');
  return bad.length ? stop(`Số ngoài khoảng cho phép: ${bad.join(', ')}.`) : good('RSI, ATR và các mức giá đều nằm trong khoảng hợp lý.');
}

/** Đếm phiếu lại từ đầu bằng cách khác, để kết luận không thể lệch với các lý do của chính nó */
export function recount(a: Analysis): Found {
  const votes = a.findings.filter((f) => f.id !== 'volatility').reduce((s, f) => s + f.lean, 0), lean = Math.abs(votes) < 2 ? 0 : Math.sign(votes);
  const marks = a.findings.filter((f) => ['trend', 'momentum', 'structure'].includes(f.id)).flatMap((f) => f.reasons), up = marks.filter((r) => r.lean > 0).length, down = marks.filter((r) => r.lean < 0).length, net = lean * (up - down);
  const most = !lean || net < 4 ? 'THAP' : net < 8 ? 'VUA' : 'CAO', rank = { THAP: 0, VUA: 1, CAO: 2 };
  if (a.lean !== lean || a.tally.up !== up || a.tally.down !== down) return stop('Kết luận không khớp với các lý do đi kèm.');
  return rank[a.level] > rank[most] || (a.doubts.length && a.level === 'CAO') ? stop('Mức chắc chắn cao hơn mức số liệu cho phép.') : good('Đếm lại từ các lý do thì ra đúng kết luận và mức chắc chắn.');
}

/** Không khuyên vào lệnh, không hứa giá sẽ đi đâu */
export function onlyDescribes(a: Analysis): Found {
  const text = words(a).join('\n'), claim = text.match(/(?:chắc chắn|nhất định|đảm bảo|cam kết)[^.\n]{0,20}(?:tăng|giảm|lãi|thắng)|(?:sẽ|sắp) (?:tăng|giảm|lên|xuống|bật|rơi)/i);
  if (checkSide(text, 0).length) return stop('Lời văn có câu khuyên vào lệnh.');
  return claim ? stop(`Lời văn nói như dự báo chắc chắn: "${claim[0]}".`) : good('Lời văn chỉ mô tả, không khuyên vào lệnh và không hứa giá đi đâu.');
}

/** Đọc lại phần giá ở cùng giờ của các phiên trước, xem nhận định đã giữ được bao lâu. Hết nến để đọc thì dừng ở đó. */
export function heldFor({ at, frames }: DataOut): { lean: Lean; before: Lean; held: ValidationOut['held'] } {
  const read = (t: number) => analyze({ at: t, frames, macro: null }).lean, lean = read(at);
  let before = lean, sessions = 0;
  for (let d = dayOf(at) - 1, t = at - DAY; before === lean && sessions < LOOK_BACK && enough(frames, t); d--, t -= DAY) {
    if (!session(d)) continue;
    before = read(t);
    if (before === lean) sessions++;
  }
  return { lean, before, held: lean ? { sessions, more: before === lean } : null };
}
function steady({ lean, before, held }: ReturnType<typeof heldFor>): Found {
  if (held && !held.sessions && before === -lean) return warn('Nhận định vừa đảo ngược so với phiên trước, chưa đủ lâu để tin.');
  if (!held) return good('Phần giá chưa nghiêng về bên nào.');
  return good(held.sessions ? `Phần giá đã giữ nguyên chiều ${held.more ? 'ít nhất ' : ''}${held.sessions} phiên.` : 'Phần giá vừa nghiêng về phía này trong phiên gần nhất.');
}

/** Soát kết quả trước khi cho hiện. Sai số hoặc sai lời thì chặn, dữ liệu kém hoặc mâu thuẫn lớn thì cảnh báo. */
export class ValidationAgent implements Agent<ValidationIn, ValidationOut> {
  readonly id = 'validation' as const;
  readonly version = '1';
  readonly name = 'Kiểm tra';
  readonly task = 'Soát lại từng con số, từng mức giá và lời văn. Sai thì chặn, đáng ngờ thì cảnh báo.';
  readonly limits = { timeoutMs: 5000, maxCalls: 0, maxTokens: 0, retries: 1 };

  async run({ data, analysis: a }: ValidationIn): Promise<AgentResult<ValidationOut>> {
    const past = heldFor(data), heavy = a.conflicts.filter((c) => c.heavy).length;
    const checks: Check[] = ([
      ['tuong-lai', 'Không nhìn trước tương lai', noFuture(data.frames, a.at)],
      ['muc-gia', 'Mức giá có thật', realPrices(data.frames, a)],
      ['con-so', 'Con số khớp', numbersMatch(a)],
      ['khoang', 'Số trong khoảng hợp lý', sane(a)],
      ['dem-lai', 'Kết luận khớp lý do', recount(a)],
      ['loi-van', 'Chỉ mô tả', onlyDescribes(a)],
      ['du-lieu', 'Dữ liệu', data.doubts.length ? warn(`Dữ liệu có chỗ chưa ổn: ${data.doubts.join(', ')}.`) : good('Dữ liệu đủ và khớp nhau.')],
      ['mau-thuan', 'Mâu thuẫn', heavy ? warn(`Có ${heavy} mâu thuẫn lớn giữa các số đo.`) : good('Không có mâu thuẫn lớn.')],
      ['do-ben', 'Độ bền', steady(past)],
    ] as [string, string, Found][]).map(([id, name, f]) => ({ id, name, ...f }));
    const verdict: Verdict = checks.some((c) => c.result === 'CHAN') ? 'CHAN' : checks.some((c) => c.result === 'CANH_BAO') ? 'CANH_BAO' : 'DAT';
    const issues: Issue[] = checks.filter((c) => c.result !== 'DAT').map((c) => ({ level: c.result as 'CANH_BAO' | 'CHAN', code: c.id, text: c.text }));
    return { status: 'OK', data: { verdict, checks, held: past.lean === a.lean ? past.held : null }, issues };
  }
  log({ data, analysis }: ValidationIn, out: ValidationOut | null) { return { input: { at: data.at, lean: analysis.lean, level: analysis.level }, output: out }; }
}
