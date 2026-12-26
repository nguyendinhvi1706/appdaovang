import { HttpException } from '@nestjs/common';

/** Đếm số lần trong một khoảng thời gian, nằm trong RAM. Đủ cho app chạy một máy chủ. */
export class Limiter {
  private hits = new Map<string, number[]>();
  constructor(private max: number, private windowMs: number) {}

  private recent(key: string, now: number) {
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (list.length) this.hits.set(key, list); else this.hits.delete(key);
    return list;
  }
  blocked(key: string, now = Date.now()) { return this.recent(key, now).length >= this.max; }
  add(key: string, now = Date.now()) {
    if (this.hits.size > 5000) for (const k of [...this.hits.keys()]) this.recent(k, now);
    this.hits.set(key, [...this.recent(key, now), now]);
  }
  clear(key: string) { this.hits.delete(key); }
  /** Tính một lần dùng, quá mức thì báo 429 */
  take(key: string, message = 'Bạn thao tác quá nhanh, thử lại sau ít phút') {
    if (this.blocked(key)) throw new HttpException(message, 429);
    this.add(key);
  }
}

/** Địa chỉ người gọi. Render đứng sau Cloudflare nên ưu tiên header của Cloudflare. */
export function clientIp(req: any): string {
  const h = req?.headers ?? {};
  return String(h['cf-connecting-ip'] ?? String(h['x-forwarded-for'] ?? '').split(',')[0] ?? '').trim() || req?.ip || 'khong-ro';
}
