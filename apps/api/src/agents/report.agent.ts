import type { LlmMessage } from '../ai/llm';
import type { Agent, AgentResult, Issue, RunContext } from './agent';
import { Brain, whyFailed } from './brain';
import { Brief, faults, fill, makeBrief } from './brief';
import { fixMessage, parseParts, PartId, PARTS, PROMPT_VERSION, reportMessages } from './prompts';
import { byAi, byCode, Report, ReportIn } from './report';

/** Từng bài AI đã nộp và lỗi tìm thấy, giữ lại trong nhật ký để biết vì sao phải viết lại */
export type Draft = { text: string; faults: string[] };
export type ReportOut = Report & { drafts: Draft[] };

const MAX_TOKENS = 2400, FIRST = 45_000, CODES = 4, WORDS = 30, LONGEST: Record<PartId, number> = { 'tom-tat': 340, gia: 520, 'boi-canh': 460 };
const NAME = Object.fromEntries(PARTS) as Record<PartId, string>;

/** Lỗi của cả bài. Rỗng là đạt. */
export function draftFaults(parts: Record<PartId, string> | null, brief: Brief): string[] {
  if (!parts) return ['Bài chưa đúng mẫu ba dòng TÓM TẮT, GIÁ, BỐI CẢNH'];
  const count = PARTS.reduce((n, [id]) => n + (parts[id].match(/\{\w+\}/g)?.length ?? 0), 0);
  return [
    // Nhồi nhiều số hay viết câu dài thì đúng cũng khó đọc
    ...(count > CODES ? [`Bài nhét ${count} mã số. Chỉ giữ tối đa ${CODES} số người đọc cần nhớ, còn lại nói bằng lời`] : []),
    ...(/RSI|EMA|MACD|đường trung bình/iu.test(parts['boi-canh']) ? ['BỐI CẢNH: chỉ nói lợi suất, đô la và tin tức. RSI, đường trung bình thì để ở phần GIÁ'] : []),
    ...PARTS.flatMap(([id]) => [
      ...(fill(parts[id], brief.codes).length > LONGEST[id] ? [`Phần ${NAME[id]} quá dài`] : []),
      ...parts[id].split(/(?<=[.!?])\s+/).filter((s) => s.split(/\s+/).length > WORDS).map((s) => `${NAME[id]}: câu dài quá, tách thành câu ngắn: "${s.slice(0, 50)}..."`), ...(/;/.test(parts[id]) ? [`${NAME[id]}: không nối câu bằng dấu chấm phẩy`] : []),
      ...faults(parts[id], brief).map((x) => `${NAME[id]}: ${x}`),
    ]),
  ];
}

/** Nhờ AI kể lại số liệu đã duyệt cho dễ hiểu. Bài sai thì bắt viết lại một lần, vẫn sai hoặc AI hỏng thì code tự viết, nên lượt nào cũng có báo cáo. */
export class ReportAgent implements Agent<ReportIn, ReportOut> {
  readonly id = 'report' as const;
  readonly version = PROMPT_VERSION;
  readonly name = 'Báo cáo';
  readonly task = 'Nhờ AI kể lại số liệu đã duyệt cho dễ hiểu. Bài sai thì viết lại một lần, vẫn sai thì code tự viết.';
  readonly limits = { timeoutMs: 90_000, maxCalls: 2, maxTokens: 14_000, retries: 1 };
  constructor(private brain: Brain) {}

  async run(input: ReportIn, ctx: RunContext): Promise<AgentResult<ReportOut>> {
    const brief = makeBrief(input.analysis, input.research?.points.filter((p) => p.kind === 'TIN').map((p) => p.text) ?? []), talk: LlmMessage[] = reportMessages(brief.facts), drafts: Draft[] = [], issues: Issue[] = [];
    const before = this.brain.used(), calls = () => Math.max(0, this.brain.used() - before);
    let tokens = 0, reason = ctx.attempt > 1 ? 'lần viết trước bị hỏng' : this.brain.closed();
    while (!reason && drafts.length < this.limits.maxCalls) {
      try {
        const last = drafts.length > 0, r = await this.brain.ask({ messages: talk, maxTokens: MAX_TOKENS, until: last ? ctx.until - 3000 : Math.min(ctx.now() + FIRST, ctx.until - 3000), signal: ctx.signal }), parts = parseParts(r.text), wrong = draftFaults(parts, brief);
        tokens += r.tokens;
        drafts.push({ text: r.text.slice(0, 2500), faults: wrong });
        if (!wrong.length) {
          if (last) issues.push({ level: 'INFO', code: 'VIET_LAI', text: 'Bài đầu của AI có chỗ không khớp số liệu, app đã bắt viết lại.' });
          const texts = Object.fromEntries(PARTS.map(([id]) => [id, fill(parts![id], brief.codes)])) as Record<PartId, string>;
          return { status: 'OK', issues, usage: { calls: calls(), tokens }, data: { ...byAi(input, texts, r.model), drafts } };
        }
        talk.push({ role: 'assistant', content: r.text.slice(0, 2500) }, fixMessage(wrong));
        reason = last ? 'bài AI viết có chỗ không khớp số liệu' : this.brain.closed();
      } catch (e) { reason = whyFailed(e); }
    }
    issues.push({ level: 'INFO', code: 'CODE_VIET', text: `Code viết báo cáo thay AI: ${reason}.` });
    return { status: 'THIEU', issues, usage: { calls: calls(), tokens }, data: { ...byCode(input, reason), drafts } };
  }
  log({ analysis, research }: ReportIn, out: ReportOut | null) { return { input: { at: analysis.at, lean: analysis.lean, level: analysis.level, news: research?.points.length ?? 0 }, output: out }; }
}
