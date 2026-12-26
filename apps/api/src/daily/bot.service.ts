import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Mt5LiveService } from '../mt5-live/mt5-live.service';
import { keepBroken, parseJson } from '../common/keep';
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
      p = this.read(`daily:bot:${userId}`);
      this.stores.set(userId, p);
      p.catch(() => this.stores.delete(userId)); // lỗi database thì lần sau thử lại
    }
    return p;
  }

  private async read(key: string): Promise<BotStore> {
    const row = await this.prisma.appSetting.findUnique({ where: { key } });
    const good = parseJson<BotStore>(row?.value, (x) => typeof x === 'object' && typeof (x.trades ?? {}) === 'object');
    if (row && !good) { this.log.error('Sổ của bot phiên Mỹ đọc không được, cất lại rồi tạo sổ mới'); await keepBroken(this.prisma, key, row.value); }
    return { ...blank(), ...good };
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
