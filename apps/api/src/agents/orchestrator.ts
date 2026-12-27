import type { Analysis } from '../analysis/types';
import { AgentId, runStep, skipped, StepLog, StepOptions } from './agent';
import type { DataAgent } from './data.agent';
import type { ReportAgent } from './report.agent';
import { byCode, Report, ReportIn } from './report';
import type { Research, ResearchAgent } from './research.agent';
import type { ReviewAgent } from './review.agent';
import type { TechnicalAgent } from './technical.agent';
import type { ValidationAgent, ValidationOut } from './validation.agent';

/** review là lần làm việc thứ hai của agent Kiểm tra, nên app có năm agent nhưng một lượt có sáu bước */
export type Agents = { data: DataAgent; technical: TechnicalAgent; research: ResearchAgent; validation: ValidationAgent; report: ReportAgent; review: ReviewAgent };
export const ORDER = ['data', 'technical', 'research', 'validation', 'report'] as const;
export type RunResult = { ok: boolean; error: string | null; analysis: Analysis | null; research: Research | null; validation: ValidationOut | null; report: Report | null; steps: StepLog[] };
export type RunHooks = StepOptions & { onStart?: (agent: AgentId) => void; onStep?: (log: StepLog, n: number) => Promise<void> | void };

/**
 * Chạy các agent nối tiếp: dữ liệu, phân tích, tin tức, kiểm tra số liệu, báo cáo, kiểm tra báo cáo. Không đụng database nên chạy lại quá khứ được.
 * Dữ liệu, phân tích hoặc kiểm tra số liệu hỏng thì cả lượt hỏng. Tin tức hay báo cáo hỏng thì phần phân tích vẫn dùng được.
 */
export async function orchestrate(agents: Agents, until: number, opt: RunHooks): Promise<RunResult> {
  const now = opt.now ?? Date.now, steps: StepLog[] = [], done = async (log: StepLog) => { steps.push(log); await opt.onStep?.(log, steps.length); };
  const step = async <In, Out>(agent: Parameters<typeof runStep<In, Out>>[0], input: In | null): Promise<Out | null> => {
    if (input == null) { await done(skipped(agent, now())); return null; }
    opt.onStart?.(agent.id);
    const { log, data } = await runStep(agent, input, opt);
    await done(log);
    return data;
  };
  const data = await step(agents.data, { until }), analysis = await step(agents.technical, data), read = data && analysis && { data, analysis };
  const research = await step(agents.research, read), validation = await step(agents.validation, read);
  const broken = steps.find((s) => s.status === 'LOI' && s.agent !== 'research');
  // Chỉ viết báo cáo từ số liệu đã qua kiểm tra
  const input: ReportIn | null = !broken && read && validation?.verdict !== 'CHAN' ? { analysis: read.analysis, research, macro: read.data.macro } : null;
  let report: Report | null = await step(agents.report, input), review = await step(agents.review, input && report && { ...input, report });
  if (input && review?.verdict !== 'DAT') { // lưới cuối: bài hỏng hoặc bị chặn thì thay bằng bản của code, bản đó cũng phải qua soát
    report = byCode(input, 'bài AI viết không qua được lần soát cuối');
    review = await step(agents.review, { ...input, report });
  }
  const name = (s: StepLog) => agents[s.agent as keyof Agents].name, late = steps.find((s) => s.status === 'LOI' && s.agent === 'report');
  return { ok: !broken, error: broken ? `${name(broken)}: ${broken.error}` : late ? `${name(late)}: ${late.error}` : null, analysis, research, validation, report: review?.verdict === 'DAT' ? report : null, steps };
}
