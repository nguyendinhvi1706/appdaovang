/**
 * Khuôn chung của mọi agent. Thêm agent mới thì viết theo khuôn này rồi xếp vào bộ điều phối, không phải sửa agent khác.
 *
 * Agent chỉ đọc số liệu và trả kết quả. Không agent nào được có đường tới lệnh, bot MT5 hay Telegram: tests/agents.test.ts canh điều này.
 */
export type AgentId = 'data' | 'technical' | 'research' | 'validation' | 'report';
/** THIEU: có kết quả nhưng thiếu một phần số liệu. BO_QUA: không chạy vì bước trước hỏng. */
export type Status = 'OK' | 'THIEU' | 'LOI' | 'BO_QUA';
export type Issue = { level: 'INFO' | 'CANH_BAO' | 'CHAN'; code: string; text: string };
/** calls, tokens: số lần gọi AI và số token đã dùng */
export type Usage = { calls: number; tokens: number };
export type AgentResult<Out> = { status: Status; data: Out | null; issues: Issue[]; usage?: Usage };
export type Limits = { timeoutMs: number; maxCalls: number; maxTokens: number; retries: number };
/** attempt: lần thử thứ mấy, tính từ 1. until: phải trả kết quả trước lúc này (mili giây). */
export type RunContext = { signal: AbortSignal; now: () => number; attempt: number; until: number };

export interface Agent<In, Out> {
  id: AgentId; version: string; name: string;
  /** Việc của agent, một câu, hiện trên trang Agent */
  task: string;
  limits: Limits;
  run(input: In, ctx: RunContext): Promise<AgentResult<Out>>;
  /** Phần ghi vào nhật ký: đủ để dò lại vì sao ra kết quả đó, nhưng không chép cả nghìn nến vào database */
  log(input: In, out: Out | null): { input: unknown; output: unknown };
}

export type StepLog = {
  agent: AgentId; version: string; status: Status; attempts: number; startedAt: number; ms: number; calls: number; tokens: number;
  input: unknown; output: unknown; issues: Issue[]; error: string | null;
};
/** deadline: giờ phút cả lượt phải xong (mili giây) */
export type StepOptions = { deadline: number; now?: () => number; pauseMs?: number };

/** Chạy một agent: hết giờ thì ngắt, hỏng thì thử lại, và luôn trả về nhật ký thay vì ném lỗi */
export async function runStep<In, Out>(agent: Agent<In, Out>, input: In, { deadline, now = Date.now, pauseMs = 2000 }: StepOptions): Promise<{ log: StepLog; data: Out | null }> {
  const startedAt = now(), used = { calls: 0, tokens: 0 }, { limits } = agent;
  let result: AgentResult<Out> | null = null, error: string | null = null, attempts = 0;
  while (attempts <= limits.retries) {
    if (attempts) await new Promise((r) => setTimeout(r, pauseMs));
    const limit = Math.min(limits.timeoutMs, deadline - now()), from = now(), stop = new AbortController();
    if (limit <= 0) { error ??= 'Cả lượt đã quá thời gian cho phép'; break; }
    attempts++;
    let timer: NodeJS.Timeout | undefined;
    const late = () => new Error(`Chạy quá ${Math.round(limit / 1000)} giây`);
    try {
      result = await Promise.race([agent.run(input, { signal: stop.signal, now, attempt: attempts, until: from + limit }), new Promise<never>((_, no) => { timer = setTimeout(() => no(late()), limit); })]);
      used.calls += result.usage?.calls ?? 0; used.tokens += result.usage?.tokens ?? 0;
      if (now() - from > limit) throw late(); // phép tính chạy liền một mạch thì đồng hồ không chen vào ngắt được, nên phải đo lại
      error = result.status === 'LOI' ? result.issues.find((i) => i.level === 'CHAN')?.text ?? 'Không ra kết quả' : null;
    } catch (e: any) { result = null; error = String(e?.message ?? e).slice(0, 300); }
    finally { clearTimeout(timer); stop.abort(); }
    if (!error) break;
  }
  const data = error ? null : result!.data, issues = [...(result?.issues ?? [])];
  if (used.calls > limits.maxCalls || used.tokens > limits.maxTokens) issues.push({ level: 'CANH_BAO', code: 'VUOT_MUC', text: `Dùng ${used.calls} lần gọi AI và ${used.tokens} token, quá mức cho phép.` });
  return { data, log: { agent: agent.id, version: agent.version, status: error ? 'LOI' : result!.status, attempts, startedAt, ms: now() - startedAt, ...used, ...agent.log(input, data), issues, error } };
}

export const skipped = (agent: Agent<any, any>, now: number): StepLog => ({ agent: agent.id, version: agent.version, status: 'BO_QUA', attempts: 0, startedAt: now, ms: 0, calls: 0, tokens: 0, input: null, output: null, issues: [], error: null });
