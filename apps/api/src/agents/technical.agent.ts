import { analyze } from '../analysis/analyze';
import type { Analysis } from '../analysis/types';
import type { Agent, AgentResult } from './agent';
import type { DataOut } from './data.agent';

/** Đọc xu hướng, động lượng, cấu trúc, biến động và vĩ mô, chỉ ra chỗ mâu thuẫn. Toàn bộ phép tính nằm ở analysis/. */
export class TechnicalAgent implements Agent<DataOut, Analysis> {
  readonly id = 'technical' as const;
  readonly version = '1';
  readonly name = 'Phân tích';
  readonly task = 'Đọc xu hướng, động lượng, cấu trúc, vĩ mô và biến động, rồi chỉ ra chỗ các số đo ngược nhau.';
  readonly limits = { timeoutMs: 10_000, maxCalls: 0, maxTokens: 0, retries: 1 };

  async run(input: DataOut): Promise<AgentResult<Analysis>> {
    return { status: input.macro ? 'OK' : 'THIEU', data: analyze(input), issues: input.macro ? [] : [{ level: 'INFO', code: 'CHI_CO_GIA', text: 'Lượt này chỉ phân tích phần giá, không có vĩ mô.' }] };
  }
  /** Nến đã có dấu vân tay ở bước dữ liệu nên không chép lại */
  log(input: DataOut, out: Analysis | null) { return { input: { at: input.at, score: input.score, doubts: input.doubts, macro: !!input.macro }, output: out }; }
}
