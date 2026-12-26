import { Logger } from '@nestjs/common';
import { parseJson } from '../common/keep';
import { PrismaService } from '../prisma/prisma.service';
import { currentModel, meter } from './llm';

const USAGE_KEY = 'ai:usage';

/** Sổ đếm lượng AI đã dùng, ghi vào database để khởi động lại không mất */
export class UsageBook {
  private readonly logger = new Logger(UsageBook.name);
  constructor(private prisma: PrismaService) {}

  /** Có lượt gọi AI mới thì 10 giây sau mới ghi, gộp nhiều lượt vào một lần ghi */
  open() { meter.onChange = () => { this.timer ??= setTimeout(() => this.save(), 10_000); }; }

  private timer: NodeJS.Timeout | null = null;
  private reading: Promise<void> | null = null;

  /** Cộng số đã lưu trước lần khởi động này. Chưa đọc được thì chưa ghi, để không xoá mất số cũ. */
  private read(): Promise<void> {
    return this.reading ??= this.prisma.appSetting.findUnique({ where: { key: USAGE_KEY } })
      .then((row) => meter.restore(parseJson(row?.value, Array.isArray)))
      .catch((e) => { this.reading = null; throw e; });
  }
  private async save() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    try {
      await this.read();
      const value = JSON.stringify(meter.days);
      await this.prisma.appSetting.upsert({ where: { key: USAGE_KEY }, create: { key: USAGE_KEY, value }, update: { value } });
    } catch (e: any) { this.logger.warn(`Lưu lượng AI đã dùng lỗi: ${e?.message ?? e}`); }
  }
  async view() {
    await this.read().catch(() => {});
    return { today: meter.today(), quota: meter.quota, model: currentModel(), days: meter.days.slice(-14) };
  }
  async close() {
    if (this.timer) await this.save();
  }
}
