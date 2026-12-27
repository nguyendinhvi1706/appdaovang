import type { Analysis } from '../analysis/types';
import { eventName } from '../market/event-names';
import { CALENDAR_PAGE, DXY_PAGE, fredPage } from '../market/links';
import type { MacroSnapshot } from '../market/macro.service';
import type { NewsItem } from '../market/news';
import type { Agent, AgentResult, Issue, RunContext } from './agent';
import { Brain, whyFailed } from './brain';
import { wrongMoves } from './check-moves';
import { adviceIn, forecastIn, junkIn, strangeNames, strangeNumbers } from './check-text';
import type { DataOut } from './data.agent';
import { pickNews } from './news-pick';
import { newsLine, newsMessages, parsePoints, PROMPT_VERSION } from './prompts';

export type Source = { name: string; title: string; url: string; at: string | null };
/** Một ý trong phần bối cảnh, luôn kèm trang gốc để người đọc tự đối chiếu */
export type Point = { kind: 'TIN' | 'VI_MO'; text: string; sources: Source[] };
export type Research = {
  /** Ai viết phần tin. CODE nghĩa là chỉ chép lại tiêu đề. */
  by: 'AI' | 'CODE'; model: string | null; reason: string | null;
  points: Point[];
  /** Các tin đã chọn để đọc */
  read: NewsItem[];
  /** Đọc rồi nhưng không có gì đáng kể với vàng */
  quiet: boolean;
  /** Phần bị thiếu ở lượt này, để báo cáo nói rõ */
  missing: string[];
  dropped: { text: string; why: string }[];
};
export type ResearchIn = { data: DataOut; analysis: Analysis };
export type NewsSource = { news(): Promise<NewsItem[]> };

const NEWS_WAIT = 20_000, REPLAY = 2 * 3600, SHOWN = 3, MAX_TOKENS = 2200;

/** Tin chỉ kể giá vàng hôm đó lên xuống ra sao. Có một tin mới nhất là đủ. */
const ABOUT_PRICE = /vàng thế giới|giá vàng|^(?:spot )?gold (?:price|rise|rose|fall|fell|gain|slip|drop|jump|climb|edge|hit|hold|near|steady|surge|tumble|rebound)/i;

/** Câu tóm tắt có đúng với chính những tin nó dẫn không. Trả lý do bỏ, null nếu đạt. */
export function wrongPoint(text: string, items: NewsItem[]): string | null {
  const source = items.map(newsLine).join('\n'), numbers = strangeNumbers(text, source), names = strangeNames(text, source), moves = wrongMoves(text, source), junk = junkIn(text), guess = forecastIn(text), tip = adviceIn(text);
  if (junk) return junk;
  if (text.length > 260) return 'quá dài';
  if (numbers.length) return `con số ${numbers.join(', ')} không có trong tin gốc`;
  if (names.length) return `${names.join(', ')} không có trong tin gốc`;
  if (moves.length) return moves.join(', ');
  return guess ? `đoán giá: "${guess}"` : tip ? `khuyên giao dịch: "${tip}"` : null;
}
const sourceOf = (n: NewsItem): Source => ({ name: n.source, title: n.title, url: n.link, at: n.pubDate });

/** Ý về vĩ mô lấy thẳng câu của phần phân tích, chỉ gắn thêm trang gốc của từng số liệu */
export function macroPoints(a: Analysis, m: MacroSnapshot | null): Point[] {
  if (!m) return [];
  const rates = ([[m.rates.real10, 'lợi suất thực 10 năm'], [m.rates.y2, 'lợi suất 2 năm']] as const).flatMap(([r, title]): Source[] => (r?.last ? [{ name: 'FRED', title, url: fredPage(r.id), at: r.last.date }] : []));
  const dxy: Source[] = m.dxy ? [m.dxy.fallback ? { name: 'FRED', title: 'chỉ số đô la rộng của Fed', url: fredPage('DTWEXBGS'), at: m.dxy.asOf } : { name: 'TradingView', title: 'biểu đồ DXY để đối chiếu', url: DXY_PAGE, at: m.dxy.asOf }] : [];
  const news: Source[] = m.surprises.slice(0, 2).map((s) => ({ name: 'FRED', title: eventName(s.title), url: fredPage(s.fredSeries), at: s.time }));
  return a.findings.find((f) => f.id === 'macro')!.reasons.flatMap((r): Point[] => {
    const sources = /^Chỉ số đô la/.test(r.text) ? dxy : /^Số liệu kinh tế/.test(r.text) ? [...news, { name: 'Forex Factory', title: 'lịch kinh tế', url: CALENDAR_PAGE, at: null }] : /lợi suất/i.test(r.text) ? rates : [];
    return sources.length ? [{ kind: 'VI_MO', text: r.text.replace(/\. Gần đây.*$/, '.'), sources }] : [];
  });
}

/** Đọc tin và vĩ mô, viết lại thành vài ý ngắn, ý nào cũng kèm nguồn. AI hỏng thì vẫn trả về tiêu đề gốc của các tin đáng đọc nhất. */
export class ResearchAgent implements Agent<ResearchIn, Research> {
  readonly id = 'research' as const;
  readonly version = PROMPT_VERSION;
  readonly name = 'Tin tức';
  readonly task = 'Chọn tin đáng đọc với vàng, nhờ AI tóm tắt, rồi đối chiếu từng ý với tin gốc. Ý nào cũng kèm nguồn.';
  readonly limits = { timeoutMs: 60_000, maxCalls: 1, maxTokens: 7000, retries: 1 };
  constructor(private source: NewsSource, private brain: Brain) {}

  async run({ data, analysis }: ResearchIn, ctx: RunContext): Promise<AgentResult<Research>> {
    // Diễn lại một ngày cũ thì không có tin của ngày đó để đọc
    const live = ctx.now() / 1000 - data.at < REPLAY, issues: Issue[] = [], missing: string[] = [], macro = macroPoints(analysis, data.macro);
    const all = live ? await this.news() : null;
    if (!all) { missing.push('tin tức'); issues.push({ level: 'CANH_BAO', code: 'KHONG_TIN', text: live ? 'Không đọc được nguồn tin nào, báo cáo lượt này thiếu phần tin tức.' : 'Lượt diễn lại nên không có tin của ngày đó.' }); }
    if (!macro.length) missing.push('vĩ mô');
    const read = all ? pickNews(all, ctx.now()) : [], base = { read, missing, dropped: [] as Research['dropped'], model: null, reason: null }, done = (r: Omit<Research, 'points'> & { news: Point[] }, usage = { calls: 0, tokens: 0 }): AgentResult<Research> => {
      const { news, ...rest } = r;
      return { status: missing.length || (r.by === 'CODE' && read.length) ? 'THIEU' : 'OK', data: { ...rest, points: [...news, ...macro] }, issues, usage };
    };
    if (!read.length) return done({ ...base, by: 'CODE', quiet: !!all, news: [] });

    const before = this.brain.used();
    let tokens = 0, reason = ctx.attempt > 1 ? 'lần chạy trước bị hỏng' : this.brain.closed();
    if (!reason) try {
      const r = await this.brain.ask({ messages: newsMessages(read), maxTokens: MAX_TOKENS, until: ctx.until - 3000, signal: ctx.signal }), found = parsePoints(r.text), dropped: Research['dropped'] = [], news: Point[] = [];
      tokens = r.tokens;
      const priced = (items: NewsItem[]) => items.every((x) => ABOUT_PRICE.test(x.title)); let told = false;
      for (const p of [...(found ?? [])].sort((a, b) => Math.min(...a.refs) - Math.min(...b.refs))) {
        const items = p.refs.map((n) => read[n - 1]), why = !items.length || items.some((x) => !x) ? 'dẫn tin không có trong danh sách' : priced(items) && told ? 'đã có tin mới hơn về giá vàng' : wrongPoint(p.text, items);
        if (!why && priced(items)) told = true;
        if (why) dropped.push({ text: p.text, why }); else if (news.length < 4) news.push({ kind: 'TIN', text: p.text, sources: items.map(sourceOf) });
      }
      if (dropped.length) issues.push({ level: 'INFO', code: 'BO_Y', text: `Bỏ ${dropped.length} ý không khớp tin gốc: ${dropped.map((d) => d.why).join('; ')}.` });
      if (!found || news.length) return done({ ...base, by: 'AI', model: r.model, quiet: !found, dropped, news }, { calls: this.brain.used() - before, tokens });
      base.dropped = dropped;
      reason = found.length ? 'không ý nào AI viết khớp với tin gốc' : 'AI trả lời sai mẫu';
    } catch (e) { reason = whyFailed(e); }
    issues.push({ level: 'INFO', code: 'CODE_VIET', text: `Tin chỉ có tiêu đề gốc, chưa được tóm tắt: ${reason}.` });
    return done({ ...base, by: 'CODE', reason, quiet: false, news: read.slice(0, SHOWN).map((n) => ({ kind: 'TIN', text: n.title, sources: [sourceOf(n)] })) }, { calls: Math.max(0, this.brain.used() - before), tokens });
  }

  private async news(): Promise<NewsItem[] | null> {
    let timer: NodeJS.Timeout | undefined;
    return Promise.race([this.source.news().catch(() => null), new Promise<null>((r) => { timer = setTimeout(() => r(null), NEWS_WAIT); })]).finally(() => clearTimeout(timer));
  }
  log({ data }: ResearchIn, out: Research | null) {
    return { input: { at: data.at, news: out?.read.map((n) => ({ source: n.source, title: n.title, link: n.link, pubDate: n.pubDate })) ?? [] }, output: out && { by: out.by, model: out.model, reason: out.reason, points: out.points, quiet: out.quiet, missing: out.missing, dropped: out.dropped } };
  }
}
