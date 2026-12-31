import { Logger } from '@nestjs/common';
import { keyBook, troubleOf } from '../common/key-book';
import { AiKind, AiMeter } from './usage';

/**
 * Client gọi LLM dùng chung (chuẩn OpenAI /chat/completions — Groq, OpenRouter, Ollama...).
 *
 * Vì sao có file này: nhà cung cấp (đặc biệt Groq) gỡ model khá thường xuyên — llama-3.3-70b-versatile
 * bị gỡ 16/08/2026, qwen3-32b bị gỡ 17/07/2026... Mỗi lần như vậy toàn bộ AI Trader chết với lỗi
 * "model_not_found" cho tới khi có người vào Render đổi AI_MODEL. Client này tự xử lý:
 *   1. Thử AI_MODEL (rồi lần lượt AI_FALLBACK_MODELS nếu có, phân tách bằng dấu phẩy).
 *   2. Nếu model bị báo không tồn tại/đã gỡ → hỏi GET /models của nhà cung cấp, chọn model tốt nhất
 *      còn hoạt động theo PREFERRED, ghi nhớ trong RAM cho các lần gọi sau.
 */

const PREFERRED = [
  'openai/gpt-oss-120b',
  'qwen/qwen3.8-27b',
  'qwen/qwen3.6-27b',
  'moonshotai/kimi-k2-instruct',
  'openai/gpt-oss-20b',
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
];

export type LlmMessage = { role: 'system' | 'user' | 'assistant'; content: string };

export class LlmError extends Error {
  /** retryAfter: số giây nhà cung cấp bảo phải đợi, chỉ có khi bị giới hạn lượt */
  constructor(message: string, public readonly status?: number, public readonly retryAfter?: number) {
    super(message);
  }
}
export type LlmOptions = {
  temperature?: number; maxTokens?: number;
  /** Hạn giờ của mỗi lần gọi, mili giây */
  timeoutMs?: number;
  /** Để nơi gọi ngắt giữa chừng được */
  signal?: AbortSignal;
  /** Bảo model suy luận ngắn thôi. Suy luận dài thì ăn hết token trước khi viết ra chữ nào. */
  effort?: 'low' | 'medium';
};

const logger = new Logger('LLM');
/** Đếm mọi lần gọi AI của app */
export const meter = new AiMeter();
let workingModel: string | null = null; // model đã chạy được gần nhất (sống trong RAM)
let lastListAt = 0;

function cfg() {
  return {
    baseUrl: (process.env.AI_BASE_URL ?? 'http://localhost:11434/v1').replace(/\/$/, ''),
    apiKey: process.env.AI_API_KEY ?? 'ollama',
    model: process.env.AI_MODEL ?? 'llama3.2',
    fallbacks: (process.env.AI_FALLBACK_MODELS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  };
}

function isModelGone(status: number, body: string): boolean {
  return (
    (status === 404 || status === 400) &&
    /model_not_found|model_decommissioned|does not exist|decommissioned|not supported/i.test(body)
  );
}

/** Model reasoning (qwen3, deepseek-r1…) có thể nhét <think>…</think> vào content — bỏ đi. */
function cleanContent(s: string): string {
  return s.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

async function listModels(): Promise<string[]> {
  const { baseUrl, apiKey } = cfg();
  const res = await fetch(`${baseUrl}/models`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(10_000) }).catch(() => null);
  if (!res?.ok) return [];
  const json: any = await res.json().catch(() => null);
  const ids: string[] = (json?.data ?? json?.models ?? []).map((m: any) => m.id ?? m.name).filter(Boolean);
  // Bỏ các model không phải chat (whisper, tts, guard, safeguard...)
  return ids.filter((id) => !/whisper|tts|guard|embed|orpheus|distil/i.test(id));
}

async function pickReplacement(tried: Set<string>): Promise<string | null> {
  if (Date.now() - lastListAt < 60_000) return null; // tránh gọi /models dồn dập
  lastListAt = Date.now();
  const available = await listModels();
  if (!available.length) return null;
  const pref = PREFERRED.find((m) => available.includes(m) && !tried.has(m));
  return pref ?? available.find((m) => !tried.has(m)) ?? null;
}

async function callOnce(kind: AiKind, model: string, messages: LlmMessage[], temperature: number, { maxTokens, timeoutMs = 90_000, signal, effort }: LlmOptions) {
  const { baseUrl, apiKey } = cfg();
  const body: Record<string, unknown> = { model, temperature, messages };
  if (maxTokens) body.max_tokens = maxTokens;
  if (effort && /gpt-oss/.test(model)) body.reasoning_effort = effort;
  const limit = AbortSignal.timeout(timeoutMs);
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify(body),
    signal: signal ? AbortSignal.any?.([limit, signal]) ?? limit : limit,
  }).catch((e) => {
    meter.add(kind, { status: 0 });
    keyBook.bad('ai', 'MANG');
    throw new LlmError(`không kết nối được tới ${baseUrl} (${String(e?.message ?? e)})`);
  });
  const text = await res.text().catch(() => '');
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* ignore */ }
  meter.add(kind, { status: res.status, usage: json?.usage, headers: res.headers });
  if (res.ok) keyBook.ok('ai'); else if (!isModelGone(res.status, text)) keyBook.bad('ai', troubleOf(res.status));
  if (!res.ok) return { ok: false as const, status: res.status, text, wait: Number(res.headers.get('retry-after')) || undefined };
  const content = json?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    return { ok: false as const, status: 502, text: 'AI trả về nội dung rỗng', wait: undefined };
  }
  return { ok: true as const, content: cleanContent(content), model, tokens: Number(json?.usage?.total_tokens) || 0 };
}

/** Gọi LLM, tự đổi sang model khác nếu model hiện tại đã bị gỡ. Ném LlmError nếu thất bại hẳn. */
export async function llmChat(
  kind: AiKind,
  messages: LlmMessage[],
  opts: LlmOptions = {},
): Promise<{ content: string; model: string; tokens: number }> {
  const { model, fallbacks } = cfg();
  const temperature = opts.temperature ?? 0.3;
  const queue = [...new Set([workingModel, model, ...fallbacks].filter(Boolean) as string[])];
  const tried = new Set<string>();
  let lastErr = '';

  for (let guard = 0; guard < 6; guard++) {
    let next = queue.shift();
    if (!next) {
      next = (await pickReplacement(tried)) ?? undefined;
      if (!next) break;
    }
    if (tried.has(next)) continue;
    tried.add(next);

    const r = await callOnce(kind, next, messages, temperature, opts);
    if (r.ok) {
      if (workingModel !== r.model) {
        if (r.model !== model) logger.warn(`AI_MODEL "${model}" không dùng được — đang tự dùng "${r.model}". Nên cập nhật AI_MODEL trên Render.`);
        workingModel = r.model;
      }
      return r;
    }
    lastErr = `${r.status} ${r.text.slice(0, 200)}`;
    if (isModelGone(r.status, r.text)) {
      if (workingModel === next) workingModel = null;
      continue; // thử model kế tiếp / hỏi danh sách model
    }
    if (r.status === 429) throw new LlmError('AI đang bị giới hạn lượt gọi (rate limit) — thử lại sau ít phút.', 429, r.wait);
    if (r.status === 401 || r.status === 403) throw new LlmError('AI_API_KEY không hợp lệ hoặc đã hết hạn — tạo key mới tại console.groq.com và cập nhật trên Render.', r.status);
    throw new LlmError(lastErr, r.status);
  }
  throw new LlmError(`không tìm được model AI nào dùng được (đã thử: ${[...tried].join(', ') || 'không có'}). Lỗi cuối: ${lastErr}`);
}

/** Model đang dùng thực tế (để hiển thị/ghi log). */
export function currentModel(): string {
  return workingModel ?? cfg().model;
}

/** Nhờ AI viết một đoạn ngắn. Hỏng thì trả null để nơi gọi dùng đoạn viết sẵn. */
export async function ask(kind: AiKind, messages: LlmMessage[], temperature = 0.3): Promise<string | null> {
  try {
    return (await llmChat(kind, messages, { temperature })).content;
  } catch (e) {
    logger.warn(`AI không viết được đoạn ${kind}: ${e instanceof Error ? e.message : e}`);
    return null;
  }
}
