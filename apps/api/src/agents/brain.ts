import { llmChat, LlmError, LlmMessage, meter } from '../ai/llm';
import { vnDate } from '../ai/usage';

/** Các agent cộng lại chỉ được gọi AI chừng này lần mỗi ngày, và khi nhà cung cấp báo còn ít lượt thì nhường hết cho hỏi đáp */
export const DAILY_CALLS = 15, KEEP_FOR_CHAT = 10;
/** Số lượt còn lại đọc được từ quá lâu thì không tin nữa, vì hạn mức hồi dần */
const QUOTA_AGE = 3 * 3600_000;
/** Chừa ít nhất chừng này để AI kịp trả lời sau khi đợi */
const ROOM = 8000;

export type Answer = { text: string; model: string; tokens: number };
/** until: phải có câu trả lời trước lúc này (mili giây) */
export type Question = { messages: LlmMessage[]; maxTokens: number; until: number; signal: AbortSignal };

/** Cửa duy nhất để agent gọi AI. Agent chỉ biết khuôn này, nên khi kiểm thử thay bằng AI giả được. */
export interface Brain {
  /** Vì sao lúc này không gọi AI được, null nếu gọi được */
  closed(): string | null;
  /** Số lần đã gọi hôm nay */
  used(): number;
  ask(q: Question): Promise<Answer>;
}

/** Lý do hỏng, nói cho người dùng hiểu */
export function whyFailed(e: unknown): string {
  const status = e instanceof LlmError ? e.status : undefined, text = String((e as Error)?.message ?? e);
  if (status === 429) return 'AI đang bị giới hạn lượt gọi';
  if (status === 401 || status === 403) return 'khoá AI không dùng được';
  if (/timeout|aborted|ngắt/i.test(text)) return 'AI trả lời quá chậm';
  return status || /kết nối|model/.test(text) ? 'không gọi được AI' : text.slice(0, 120);
}

const rest = (ms: number, signal: AbortSignal) => new Promise<void>((done, stop) => {
  const end = () => { clearTimeout(t); stop(new Error('Bị ngắt trong lúc đợi AI')); }, t = setTimeout(() => { signal.removeEventListener('abort', end); done(); }, ms);
  if (signal.aborted) end(); else signal.addEventListener('abort', end, { once: true });
});
/** Ước lượng dư một chút: tiếng Việt có dấu tốn khoảng một token cho hai, ba chữ cái */
const sizeOf = (q: Question) => Math.ceil(q.messages.reduce((a, m) => a + m.content.length, 0) / 2.4) + q.maxTokens;

export class AgentBrain implements Brain {
  private day = '';
  private count = 0;

  private roll() { const d = vnDate(Date.now()); if (d !== this.day) { this.day = d; this.count = 0; } }
  used() { this.roll(); return this.count; }
  /** Số lần đã gọi hôm nay theo sổ trong database, để máy chủ khởi động lại không được gọi lại từ đầu */
  recall(calls: number) { this.roll(); this.count = Math.max(this.count, calls); }

  closed(): string | null {
    if (!process.env.AI_API_KEY && !process.env.AI_BASE_URL) return 'app chưa có khoá AI';
    if (this.used() >= DAILY_CALLS) return `hôm nay các agent đã gọi AI đủ ${DAILY_CALLS} lần`;
    const q = meter.quota;
    return q && Date.now() - q.at < QUOTA_AGE && q.left <= KEEP_FOR_CHAT ? `AI chỉ còn ${q.left} lượt, để dành cho phần hỏi đáp` : null;
  }

  /** Còn gọi được ít nhất n lần nữa trong hôm nay không */
  room(n: number) { return !this.closed() && this.used() + n <= DAILY_CALLS; }

  async ask(q: Question): Promise<Answer> {
    await this.pace(q);
    for (let again = false; ; again = true) {
      const why = this.closed();
      if (why) throw new Error(why);
      this.count++;
      try {
        const r = await llmChat('agent', q.messages, { temperature: 0.3, maxTokens: q.maxTokens, effort: 'medium', signal: q.signal, timeoutMs: Math.max(1000, q.until - Date.now()) });
        return { text: r.content, model: r.model, tokens: r.tokens };
      } catch (e) {
        if (!(e instanceof LlmError) || e.status !== 429) throw e;
        this.count--; // bị từ chối vì gọi dồn thì chưa tính là một lần gọi
        const wait = (e.retryAfter ?? 20) * 1000 + 500;
        if (again || Date.now() + wait + ROOM > q.until) throw e;
        await rest(wait, q.signal);
      }
    }
  }

  /** Biết chắc phút này không đủ token thì đợi hạn mức hồi, thay vì gọi để bị từ chối. Không kịp đợi thì cứ gọi thử. */
  private async pace(q: Question) {
    const p = meter.pace, now = Date.now(), need = sizeOf(q);
    if (!p || now >= p.full) return;
    const left = Math.min(p.limit, p.left + ((now - p.at) / 60_000) * p.limit);
    if (left >= need) return;
    const wait = Math.min(((need - left) / p.limit) * 60_000, p.full - now) + 300;
    if (now + wait + ROOM <= q.until) await rest(wait, q.signal);
  }
}
