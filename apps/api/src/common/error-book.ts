import { ConsoleLogger } from '@nestjs/common';

export type LogLine = { at: number; first: number; level: 'LOI' | 'CANH_BAO'; where: string; text: string; count: number };

/** Những biến trên Render mà giá trị không bao giờ được lọt ra màn hình */
const SECRETS = ['TWELVEDATA_API_KEY', 'FRED_API_KEY', 'AI_API_KEY', 'JWT_SECRET', 'CRON_SECRET', 'RESET_PASSWORD', 'TELEGRAM_BOT_TOKEN', 'DATABASE_URL', 'DIRECT_URL'];
/** Xoá khoá, mật khẩu, email và mã người dùng khỏi một dòng nhật ký */
export function scrub(text: string): string {
  let s = text;
  for (const k of SECRETS) { const v = process.env[k]; if (v && v.length >= 6) s = s.split(v).join('***'); }
  return s
    .replace(/\b[a-z][a-z0-9+]*:\/\/[^\s/@]+@/gi, '***@')
    .replace(/([?&](?:api_?key|token|key|secret|password)=)[^&\s"']+/gi, '$1***')
    .replace(/\d{5,}:[\w-]{25,}/g, '***')
    .replace(/\bBearer\s+\S+/gi, 'Bearer ***')
    .replace(/\beyJ[\w-]+\.[\w-]*\.?[\w-]*/g, '***')
    .replace(/\b(?:sk|gsk)[-_][\w-]{12,}/g, '***')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '(email)')
    .replace(/\bc[a-z0-9]{24}\b/g, '(mã)');
}

/** Giữ những dòng lỗi gần nhất trong RAM. Cùng một chuyện lặp lại thì gộp thành một dòng và đếm số lần. */
export class ErrorBook {
  private lines: LogLine[] = [];
  /** Tổng số lần ghi từ lúc khởi động */
  total = 0;
  constructor(private keep = 60) {}
  add(level: LogLine['level'], where: string, message: unknown, now = Date.now()) {
    const raw = message instanceof Error ? message.message : typeof message === 'string' ? message : String((message as any)?.message ?? JSON.stringify(message) ?? message);
    // Lỗi của Prisma dài nhiều dòng, dòng cuối mới nói chuyện gì
    const text = scrub(raw.split('\n').map((l) => l.trim()).filter(Boolean).pop() ?? '').slice(0, 300);
    if (!text) return;
    this.total++;
    const same = (l: LogLine) => l.level === level && l.where === where && l.text.replace(/\d+/g, '#') === text.replace(/\d+/g, '#'), old = this.lines.find(same);
    this.lines = [{ at: now, first: old?.first ?? now, level, where, text, count: (old?.count ?? 0) + 1 }, ...this.lines.filter((l) => l !== old)].slice(0, this.keep);
  }
  list(): LogLine[] { return this.lines; }
}
export const errorBook = new ErrorBook();

/** Vẫn in ra nhật ký của Render như cũ, chỉ chép thêm các dòng lỗi và cảnh báo vào sổ */
export class BookLogger extends ConsoleLogger {
  private note(level: LogLine['level'], message: unknown, rest: unknown[]) {
    const last = rest[rest.length - 1];
    try { errorBook.add(level, typeof last === 'string' && last.length < 40 ? last : 'Máy chủ', message); } catch { /* ghi sổ hỏng thì thôi, không được làm hỏng việc đang chạy */ }
  }
  warn(message: any, ...rest: any[]) { this.note('CANH_BAO', message, rest); super.warn(message, ...rest); }
  error(message: any, ...rest: any[]) { this.note('LOI', message, rest); super.error(message, ...rest); }
  fatal(message: any, ...rest: any[]) { this.note('LOI', message, rest); super.fatal(message, ...rest); }
}
