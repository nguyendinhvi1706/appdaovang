import type { Brain, Question } from '../apps/api/src/agents/brain';

/** AI giả: trả lời theo hàm được đưa vào, đếm số lần được gọi. why khác null là đang đóng cửa. */
export function fakeBrain(answer: (q: Question, n: number) => string | Promise<string>, why: string | null = null) {
  const b = { calls: 0, why, asked: [] as Question[], closed: () => b.why, used: () => b.calls, ask: async (q: Question) => { b.calls++; b.asked.push(q); return { text: await answer(q, b.calls), model: 'gia/lap-1', tokens: 900 }; } };
  return b satisfies Brain;
}
/** Không có AI, và báo hỏng nếu ai gọi tới */
export const noBrain = () => fakeBrain(() => { throw new Error('không được gọi AI'); }, 'đang thử không có AI');
