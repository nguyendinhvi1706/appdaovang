import { createHash } from 'crypto';
import { AnalysisInput, NEED } from '../analysis/analyze';
import { DAY, lastClosed, session } from '../data/calendar';
import { endOf, Frames, group, READ } from '../data/frames';
import { inspect } from '../data/quality';
import type { MacroSnapshot } from '../market/macro.service';
import type { Candle } from '../market/market.service';
import type { Agent, AgentResult, Issue, RunContext } from './agent';

/** until: muốn số liệu tới lúc nào (giây UTC). Để trong quá khứ thì chạy lại đúng như lúc đó. */
export type DataIn = { until: number };
export type DataOut = AnalysisInput & { doubts: string[]; score: number | null; late: number; stored: boolean };
export type Closed = { at: number; late: number; stored: boolean; frames: Frames };
/** Nơi lấy số liệu: DataService và MacroService trên máy chủ, hoặc bản giả khi kiểm thử */
export type DataSource = {
  closed(until: number, n: number): Promise<Closed>;
  cross(): Promise<{ pct: number; far: boolean } | null>;
  macro(): Promise<MacroSnapshot>;
};

const BARS = 1200, SESSIONS = 5, LATE = 15 * 60, TOO_LATE = 2 * 3600, MACRO_WAIT = 15_000, REPLAY = 2 * 3600;
const age = (date: string, at: number) => at / DAY - Date.parse(`${date.slice(0, 10)}T00:00:00Z`) / 1000 / DAY;

/** Lấy nến và số liệu vĩ mô, soát trước khi giao cho bước sau */
export class DataAgent implements Agent<DataIn, DataOut> {
  readonly id = 'data' as const;
  readonly version = '1';
  readonly name = 'Dữ liệu';
  readonly task = 'Lấy nến bốn khung và số liệu vĩ mô, rồi soát xem có thiếu, trễ hay lệch nhau không.';
  readonly limits = { timeoutMs: 30_000, maxCalls: 0, maxTokens: 0, retries: 1 };
  constructor(private source: DataSource) {}

  async run({ until }: DataIn, ctx: RunContext): Promise<AgentResult<DataOut>> {
    // Chạy lại một ngày cũ thì bỏ trống vĩ mô và nguồn giá thứ hai, vì hai thứ đó chỉ có số của lúc này
    const live = ctx.now() / 1000 - until < REPLAY;
    const [c, macro, cross] = await Promise.all([this.source.closed(until, BARS), live ? this.macro() : null, live ? this.source.cross().catch(() => null) : null]);
    const { at, frames, stored, late } = c, issues: Issue[] = [], doubts: string[] = [];
    const say = (level: Issue['level'], code: string, text: string, doubt?: string) => { issues.push({ level, code, text }); if (doubt) doubts.push(doubt); };

    const short = READ.filter((tf) => frames[tf].length < NEED[tf]);
    if (short.length) say('CHAN', 'IT_NEN', `Không đủ nến để phân tích: ${short.map((tf) => `khung ${tf} có ${frames[tf].length}, cần ${NEED[tf]}`).join('; ')}.`);
    if (late > TOO_LATE) say('CHAN', 'QUA_CU', `Nến mới nhất trễ ${Math.round(late / 60)} phút, quá cũ để phân tích.`);
    else if (late > LATE) say('CANH_BAO', 'TRE', `Nến mới nhất trễ ${Math.round(late / 60)} phút.`, 'nến tới trễ');
    if (issues.some((i) => i.level === 'CHAN')) return { status: 'LOI', data: null, issues };
    if (!stored) say('CANH_BAO', 'NGOAI_KHO', 'Không dùng được kho nến, phải lấy 500 nến thẳng từ nguồn giá.', 'không có kho nến');

    const q = inspect(frames['15m'], '15m', sessionsBack(at, SESSIONS), at), odd = q.flaws.filter((f) => f.code !== 'THIEU').reduce((a, f) => a + f.n, 0);
    if (q.score != null && q.score < 100) {
      const what = [q.missing && `thiếu ${q.missing} nến`, odd && `nghi sai ${odd} nến`].filter(Boolean).join(', '), bad = q.score < 98;
      say(bad ? 'CANH_BAO' : 'INFO', 'NEN_LOI', `Nến 15 phút của ${SESSIONS} phiên gần nhất đạt ${q.score}%: ${what}.`, bad ? 'nến gần đây bị thiếu hoặc sai' : undefined);
    }
    const off = stored ? mismatched(frames) : 0;
    if (off) say('CANH_BAO', 'LECH_KHUNG', `${off} nến khung lớn không khớp với nến 15 phút gộp lại.`, 'các khung nến không khớp nhau');
    if (cross?.far) say('CANH_BAO', 'LECH_NGUON', `Giá nến lệch nguồn thứ hai ${cross.pct.toFixed(2)}%.`, 'hai nguồn giá lệch nhau');

    if (live) this.checkMacro(macro, at, say);
    return { status: issues.some((i) => i.level === 'CANH_BAO') ? 'THIEU' : 'OK', issues, data: { at, frames, macro, doubts, score: q.score, late, stored } };
  }

  /** Vĩ mô chỉ là phần thêm: chờ quá 15 giây hoặc lỗi thì đi tiếp không có nó */
  private async macro(): Promise<MacroSnapshot | null> {
    let timer: NodeJS.Timeout | undefined;
    return Promise.race([this.source.macro().catch(() => null), new Promise<null>((r) => { timer = setTimeout(() => r(null), MACRO_WAIT); })]).finally(() => clearTimeout(timer));
  }
  private checkMacro(m: MacroSnapshot | null, at: number, say: (level: Issue['level'], code: string, text: string) => void) {
    const real = m?.rates.real10?.last, dx = m?.dxy;
    if (!real && !dx) return say('CANH_BAO', 'KHONG_VI_MO', 'Không lấy được lợi suất và chỉ số đô la, nhận định lượt này chỉ dựa vào giá.');
    if (!real) say('CANH_BAO', 'THIEU_LOI_SUAT', 'Không lấy được lợi suất từ FRED.');
    else if (age(real.date, at) > 7) say('CANH_BAO', 'LOI_SUAT_CU', `Lợi suất mới nhất là của ngày ${real.date.slice(8, 10)}/${real.date.slice(5, 7)}, đã quá một tuần.`);
    if (!dx) say('CANH_BAO', 'THIEU_DO_LA', 'Không tính được chỉ số đô la.');
    else if (dx.fallback) say('INFO', 'DO_LA_DU_PHONG', 'Chỉ số đô la đang dùng số dự phòng của Fed, chậm vài ngày.');
  }

  log({ until }: DataIn, out: DataOut | null) {
    if (!out) return { input: { until }, output: null };
    const { frames, macro: m, ...rest } = out, point = (s?: { last: { date: string; value: number } | null; change5dBp: number | null } | null) => (s?.last ? { ...s.last, bp: s.change5dBp } : null);
    return {
      input: { until },
      output: {
        ...rest, print: fingerprint(frames), bars: Object.fromEntries(READ.map((tf) => [tf, { n: frames[tf].length, from: frames[tf][0].time, to: frames[tf][frames[tf].length - 1].time }])),
        macro: m && { real10: point(m.rates.real10), y2: point(m.rates.y2), dxy: m.dxy && { value: m.dxy.value, pct: m.dxy.change5dPct, date: m.dxy.asOf, fallback: m.dxy.fallback }, surprises: m.surprises.length, upcoming: m.upcoming.length, errors: m.errors },
      },
    };
  }
}

/** Dấu vân tay của toàn bộ nến đã dùng. Chạy lại mà ra dấu khác thì tức là số liệu trong kho đã đổi. */
export function fingerprint(frames: Frames): string {
  const h = createHash('sha256');
  for (const tf of READ) h.update(new Float64Array(frames[tf].flatMap((c) => [c.time, c.open, c.high, c.low, c.close])));
  return h.digest('hex').slice(0, 12);
}

/** Giờ mở của phiên thứ n tính lùi từ `at` */
function sessionsBack(at: number, n: number): number {
  let s = lastClosed(at);
  for (let d = s.day - 1, k = 1; k < n; d--) { const x = session(d); if (x) { s = x; k++; } }
  return s.open;
}

/** Gộp nến 15 phút lại rồi so với nến lớn đang có. Bỏ nến đầu của mỗi khung vì nến 15 phút có thể chỉ phủ một phần. */
function mismatched(frames: Frames): number {
  const m15 = frames['15m'], differ = (a: number, b: number) => Math.abs(a - b) > 0.0051;
  let off = 0;
  for (const tf of ['1h', '4h', '1d'] as const) {
    const big = new Map(frames[tf].map((c) => [c.time, c]));
    const last = frames[tf][frames[tf].length - 1].time;
    for (const g of group(m15, tf).slice(1)) {
      if (g.time > last || endOf(g.time, tf) <= m15[0].time) continue;
      const c: Candle | undefined = big.get(g.time);
      if (!c || differ(c.open, g.open) || differ(c.high, g.high) || differ(c.low, g.low) || differ(c.close, g.close)) off++;
    }
  }
  return off;
}
