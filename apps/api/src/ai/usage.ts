/**
 * Đếm lượng AI đã dùng mỗi ngày (giờ Việt Nam). Gói miễn phí chỉ cho một số lượt mỗi ngày, hết là mọi chỗ dùng AI đều tắt,
 * nên phải biết đang dùng tới đâu trước khi thêm việc cho AI.
 */
export type AiKind = 'chat' | 'setup' | 'journal';
export type AiDay = { d: string; calls: number; failed: number; limited: number; tokensIn: number; tokensOut: number; by: Partial<Record<AiKind, number>> };
export type AiQuota = { limit: number; left: number; at: number };

const KEEP_DAYS = 40;
export const vnDate = (ms: number) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);
const blank = (d: string): AiDay => ({ d, calls: 0, failed: 0, limited: 0, tokensIn: 0, tokensOut: 0, by: {} });
const num = (x: unknown) => { const n = Number(x); return x != null && x !== '' && Number.isFinite(n) && n >= 0 ? n : null; };

export class AiMeter {
  days: AiDay[] = [];
  /** Số lượt nhà cung cấp báo còn lại, đúng hơn số tự đếm vì không mất khi máy chủ khởi động lại */
  quota: AiQuota | null = null;
  /** Gọi sau mỗi lần đếm, để nơi khác lưu lại */
  onChange: () => void = () => {};

  private day(now: number) {
    const d = vnDate(now);
    let x = this.days.find((y) => y.d === d);
    if (!x) { x = blank(d); this.days = [...this.days, x].sort((a, b) => a.d.localeCompare(b.d)).slice(-KEEP_DAYS); }
    return x;
  }

  add(kind: AiKind, r: { status: number; usage?: any; headers?: { get(name: string): string | null } }, now = Date.now()) {
    const x = this.day(now);
    x.calls++;
    x.by[kind] = (x.by[kind] ?? 0) + 1;
    if (r.status === 429) x.limited++; else if (r.status !== 200) x.failed++;
    x.tokensIn += num(r.usage?.prompt_tokens) ?? 0;
    x.tokensOut += num(r.usage?.completion_tokens) ?? 0;
    const limit = num(r.headers?.get('x-ratelimit-limit-requests')), left = num(r.headers?.get('x-ratelimit-remaining-requests'));
    if (limit != null && left != null) this.quota = { limit, left, at: now };
    this.onChange();
  }

  /** Cộng số đã lưu vào số đếm từ lúc khởi động, không ghi đè cái nào */
  restore(saved: unknown) {
    for (const s of Array.isArray(saved) ? saved : []) {
      if (!s || !/^\d{4}-\d\d-\d\d$/.test(s.d)) continue;
      let x = this.days.find((y) => y.d === s.d);
      if (!x) { x = blank(s.d); this.days.push(x); }
      for (const k of ['calls', 'failed', 'limited', 'tokensIn', 'tokensOut'] as const) x[k] += num(s[k]) ?? 0;
      for (const [k, v] of Object.entries(s.by ?? {})) x.by[k as AiKind] = (x.by[k as AiKind] ?? 0) + (num(v) ?? 0);
    }
    this.days = this.days.sort((a, b) => a.d.localeCompare(b.d)).slice(-KEEP_DAYS);
  }

  today(now = Date.now()): AiDay {
    return this.days.find((y) => y.d === vnDate(now)) ?? blank(vnDate(now));
  }
}
