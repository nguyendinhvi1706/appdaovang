import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export type Incident = { key: string; level: 'INFO' | 'CANH_BAO' | 'NANG'; source: string; code: string; text: string };
export type Logged = Omit<Incident, 'level'> & { id: string; level: string; count: number; firstAt: Date; lastAt: Date; resolvedAt: Date | null };

const KEEP = 40, REWRITE_MS = 3600_000, FORGET_DAYS = 180;

/**
 * Sổ sự cố dữ liệu. Bản sao nằm trong RAM nên trang Thị trường hỏi liên tục cũng không đánh thức database, và sự cố kéo dài
 * thì mỗi giờ mới ghi lại một lần. Ghi hỏng thì chỉ báo trong nhật ký máy chủ, không bao giờ làm hỏng việc đang làm.
 */
@Injectable()
export class IncidentLog {
  private readonly log = new Logger(IncidentLog.name);
  private rows: Promise<Logged[]> | null = null;
  private wrote = new Map<string, number>();
  constructor(private prisma: PrismaService) {}

  private load(): Promise<Logged[]> {
    return (this.rows ??= this.prisma.healthEvent.findMany({ orderBy: { lastAt: 'desc' }, take: KEEP }).catch((e) => { this.rows = null; throw e; }));
  }
  private async safe(what: string, fn: () => Promise<unknown>) { try { await fn(); } catch (e: any) { this.log.warn(`${what}: ${e?.message ?? e}`); } }

  /** Mới nhất trước. Database lỗi thì coi như chưa có gì. */
  recent(n = 12): Promise<Logged[]> { return this.load().then((r) => r.slice(0, n), () => []); }

  /** Đang mở sẵn thì tăng số lần. steady: sự việc đã qua và không đổi nữa (ngày cũ thiếu nến), gặp lại thì thôi. */
  report(e: Incident, steady = false) {
    return this.safe('Ghi sự cố', async () => {
      const rows = await this.load(), old = rows.find((r) => r.key === e.key && !r.resolvedAt), now = new Date();
      if (!old) {
        this.log.warn(e.text);
        rows.unshift(await this.prisma.healthEvent.create({ data: e }));
        rows.splice(KEEP);
        return;
      }
      const same = old.text === e.text && old.level === e.level;
      if (steady && same) return;
      Object.assign(old, { level: e.level, text: e.text, count: old.count + 1, lastAt: now });
      if (same && +now - (this.wrote.get(old.id) ?? 0) < REWRITE_MS) return;
      this.wrote.set(old.id, +now);
      await this.prisma.healthEvent.update({ where: { id: old.id }, data: { level: e.level, text: e.text, count: old.count, lastAt: now } });
    });
  }

  /** Hết sự cố */
  clear(key: string) {
    return this.safe('Đóng sự cố', async () => {
      const old = (await this.load()).find((r) => r.key === key && !r.resolvedAt);
      if (!old) return;
      old.resolvedAt = new Date();
      await this.prisma.healthEvent.update({ where: { id: old.id }, data: { resolvedAt: old.resolvedAt, count: old.count, lastAt: old.lastAt } });
    });
  }

  prune() { return this.safe('Dọn sổ sự cố', () => this.prisma.healthEvent.deleteMany({ where: { lastAt: { lt: new Date(Date.now() - FORGET_DAYS * 86400_000) } } })); }
}
