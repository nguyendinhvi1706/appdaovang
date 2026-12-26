import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Mt5LiveService } from '../mt5-live/mt5-live.service';
import { PrismaService } from '../prisma/prisma.service';
import { BotStore, cleanBotReport, merge } from './bot-compare';

export const BOT_ONLINE_SEC = 150;
const blank = (): BotStore => ({ login: '', seen: 0, live: null, trades: {}, days: {} });

/** Sổ của bot phiên Mỹ. Bot chỉ gửi lên, app không có đường nào ra lệnh cho bot này. */
@Injectable()
export class SessionBotService {
  private readonly log = new Logger(SessionBotService.name);
  private stores = new Map<string, Promise<BotStore>>();
  constructor(private prisma: PrismaService, private live: Mt5LiveService) {}

  store(userId: string): Promise<BotStore> {
    let p = this.stores.get(userId);
    if (!p) {
      p = this.prisma.appSetting.findUnique({ where: { key: `daily:bot:${userId}` } }).then((row) => {
        try { return row ? { ...blank(), ...JSON.parse(row.value) } : blank(); } catch { return blank(); }
      });
      this.stores.set(userId, p);
      p.catch(() => this.stores.delete(userId)); // lỗi database thì lần sau thử lại
    }
    return p;
  }

  async report(key: unknown, body: unknown) {
    const userId = await this.live.userOfKey(key), rep = cleanBotReport(body);
    if (!rep) throw new BadRequestException('Gói số liệu của bot không hợp lệ');
    const s = await this.store(userId);
    // Chỉ ghi database khi có lệnh mới hoặc lý do mới, vài lần mỗi ngày
    if (merge(s, rep, Math.floor(Date.now() / 1000))) await this.save(userId, s).catch((e) => this.log.warn(`Lưu sổ bot lỗi: ${e?.message ?? e}`));
    return { ok: 1 };
  }
  private async save(userId: string, s: BotStore) {
    const key = `daily:bot:${userId}`, value = JSON.stringify(s);
    await this.prisma.appSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
  }

  async forget(userId: string) {
    this.stores.delete(userId);
    await this.prisma.appSetting.deleteMany({ where: { key: `daily:bot:${userId}` } });
  }
}
