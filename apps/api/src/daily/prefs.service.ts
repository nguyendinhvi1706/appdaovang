import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/** capital 0 = lấy theo tài khoản MT5 đang nối. lab = nhận cả tín hiệu SMC/SK/ICT (đã trượt kiểm định). alerts = nhận tin Telegram khi app có sự cố. */
export type Prefs = { capital: number; riskPct: number; lab: boolean; alerts: boolean };
const DEFAULTS: Prefs = { capital: 0, riskPct: 0.5, lab: false, alerts: true };

@Injectable()
export class PrefsService {
  private cache = new Map<string, Prefs>();
  constructor(private prisma: PrismaService) {}

  async get(userId: string): Promise<Prefs> {
    const hit = this.cache.get(userId);
    if (hit) return hit;
    const row = await this.prisma.appSetting.findUnique({ where: { key: `daily:pref:${userId}` } });
    let v = DEFAULTS;
    try { if (row) v = { ...DEFAULTS, ...JSON.parse(row.value) }; } catch { /* dữ liệu hỏng thì dùng mặc định */ }
    this.cache.set(userId, v);
    return v;
  }

  async set(userId: string, patch: Partial<Prefs>): Promise<Prefs> {
    const v = { ...(await this.get(userId)), ...Object.fromEntries(Object.entries(patch).filter(([, x]) => x !== undefined)) } as Prefs;
    const key = `daily:pref:${userId}`, value = JSON.stringify(v);
    await this.prisma.appSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
    this.cache.set(userId, v);
    return v;
  }
}
