import type { Agent, AgentResult } from './agent';
import { Report, ReportIn, reviewReport } from './report';
import type { Check, Verdict } from './validation.agent';

export type ReviewIn = ReportIn & { report: Report };
export type ReviewOut = { verdict: Verdict; checks: Check[] };

/** Lần làm việc thứ hai của agent Kiểm tra: soát cả bài báo cáo với số liệu và tin gốc, dù bài đó do AI hay do code viết */
export class ReviewAgent implements Agent<ReviewIn, ReviewOut> {
  readonly id = 'validation' as const;
  readonly version = '1';
  readonly name = 'Kiểm tra báo cáo';
  readonly task = 'Soát lại cả bài báo cáo trước khi cho hiện.';
  readonly limits = { timeoutMs: 5000, maxCalls: 0, maxTokens: 0, retries: 1 };

  async run({ report, ...input }: ReviewIn): Promise<AgentResult<ReviewOut>> {
    const checks = reviewReport(report, input), bad = checks.filter((c) => c.result === 'CHAN');
    return { status: 'OK', data: { verdict: bad.length ? 'CHAN' : 'DAT', checks }, issues: bad.map((c) => ({ level: 'CHAN', code: c.id, text: c.text })) };
  }
  log({ report }: ReviewIn, out: ReviewOut | null) { return { input: { stage: 'bao-cao', by: report.by }, output: out }; }
}
