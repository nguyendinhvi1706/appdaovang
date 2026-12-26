import type { Analysis } from '../analysis/types';
import { AgentId, runStep, skipped, StepLog, StepOptions } from './agent';
import type { DataAgent } from './data.agent';
import type { TechnicalAgent } from './technical.agent';
import type { ValidationAgent, ValidationOut } from './validation.agent';

export type Agents = { data: DataAgent; technical: TechnicalAgent; validation: ValidationAgent };
export const ORDER = ['data', 'technical', 'validation'] as const;
export type RunResult = { ok: boolean; error: string | null; analysis: Analysis | null; validation: ValidationOut | null; steps: StepLog[] };
export type RunHooks = StepOptions & { onStart?: (agent: AgentId) => void; onStep?: (log: StepLog, n: number) => Promise<void> | void };

/** Chạy ba agent nối tiếp. Bước nào hỏng thì các bước sau không chạy, lượt coi như lỗi. Không đụng database nên chạy lại quá khứ được. */
export async function orchestrate(agents: Agents, until: number, opt: RunHooks): Promise<RunResult> {
  const now = opt.now ?? Date.now, steps: StepLog[] = [], done = async (log: StepLog) => { steps.push(log); await opt.onStep?.(log, steps.length); };
  const step = async <In, Out>(agent: Parameters<typeof runStep<In, Out>>[0], input: In | null): Promise<Out | null> => {
    if (input == null) { await done(skipped(agent, now())); return null; }
    opt.onStart?.(agent.id);
    const { log, data } = await runStep(agent, input, opt);
    await done(log);
    return data;
  };
  const data = await step(agents.data, { until }), analysis = await step(agents.technical, data), validation = await step(agents.validation, data && analysis && { data, analysis }), broken = steps.find((s) => s.status === 'LOI');
  return { ok: !broken, error: broken ? `${agents[broken.agent as keyof Agents].name}: ${broken.error}` : null, analysis, validation, steps };
}
