import { ServiceUnavailableException } from '@nestjs/common';
import { MacroService } from '../market/macro.service';
import { MarketService } from '../market/market.service';
import { PrismaService } from '../prisma/prisma.service';
import type { Candle } from './indicators';
import { buildThesis, NonRateForce, Thesis } from './thesis';

/** Trả về lý do KHÔNG được vào lệnh theo luận điểm (null = được phép). */
export function thesisGate(t: Thesis | null, direction: 'BUY' | 'SELL' | null): string | null {
  if (!t) return null; // không tính được luận điểm (thiếu dữ liệu) → không chặn
  if (t.mustStandAside) return `Bắt buộc đứng ngoài: ${t.standAside.filter((s) => s.active).map((s) => s.rule).join(', ')}.`;
  if (!t.dir || t.grade === 'KHÔNG CÓ LUẬN ĐIỂM') return `Không có luận điểm (điểm ${t.score}) — đứng ngoài.`;
  const want = t.dir === 'BULL' ? 'BUY' : 'SELL';
  if (direction && direction !== want) return `Ngược luận điểm: bảng điểm đang ${t.dirLabel.toLowerCase()} (${t.score > 0 ? '+' : ''}${t.score}).`;
  return null;
}

/** Các con số dạng giá / lot trong bảng chấm điểm — để bộ soát chấp nhận khi AI trích dẫn */
export function thesisNumbers(t: Thesis): { prices: number[]; lots: number[] } {
  const prices: number[] = [t.price, ...t.liquidity.bsl, ...t.liquidity.ssl];
  if (t.sweep) prices.push(t.sweep.level, t.sweep.extreme, ...(t.sweep.confirm ? [t.sweep.confirm.price] : []));
  for (const e of [t.structure.lastH4, t.structure.lastD1]) if (e) prices.push(Math.round(e.price * 100) / 100);
  if (t.plan) for (const x of [t.plan.invalidation, t.plan.target]) if (x != null) prices.push(x);
  return { prices, lots: t.plan?.lot != null ? [t.plan.lot] : [] };
}

/** Bảng chấm điểm luận điểm của từng người dùng, kèm phần họ tự đánh giá */
export class ThesisDesk {
  constructor(private prisma: PrismaService, private market: MarketService, private macro: MacroService) {}

  /** Bảng chấm điểm luận điểm (Bài 15) — cache 2 phút mỗi người dùng/mã */
  private thesisCache = new Map<string, { at: number; data: Thesis }>();
  async thesis(userId: string, symbol: string): Promise<Thesis> {
    const sym = symbol.toUpperCase();
    const key = `${userId}:${sym}`;
    const hit = this.thesisCache.get(key);
    if (hit && Date.now() - hit.at < 120_000) return hit.data;
    const [h1, h4, d1, m15, spot, macro, trades, acc, nonRate] = await Promise.all([
      this.market.candles(sym, '1h').catch(() => [] as Candle[]),
      this.market.candles(sym, '4h').catch(() => [] as Candle[]),
      this.market.candles(sym, '1d').catch(() => [] as Candle[]),
      this.market.candles(sym, '15m').catch(() => [] as Candle[]),
      this.market.quote(sym).catch(() => null),
      this.macro.snapshot().catch(() => null),
      this.prisma.journalEntry.findMany({ where: { userId, result: { in: ['WIN', 'LOSS'] } }, orderBy: { closedAt: 'desc' }, take: 5, select: { result: true, closedAt: true } }).catch(() => []),
      this.prisma.mt5Account.findMany({ where: { userId } }).then((a) => a.find((x) => x.isDefault) ?? a[0] ?? null).catch(() => null),
      this.getNonRate(userId),
    ]);
    const price = spot?.price ?? (h1.length ? h1[h1.length - 1].close : null);
    if (price == null) throw new ServiceUnavailableException(`Không lấy được giá ${sym}.`);
    const data = buildThesis({
      symbol: sym, price, h1, h4, d1, m15, macro,
      recentTrades: trades.map((t: any) => ({ result: String(t.result), closedAt: t.closedAt })),
      balance: acc?.balance && acc.balance > 0 ? acc.balance : null,
      nonRate,
    });
    this.thesisCache.set(key, { at: Date.now(), data });
    return data;
  }

  // ---- Lực không nhạy lãi suất: người dùng tự đánh giá, lưu trong AppSetting theo từng người ----
  async getNonRate(userId: string): Promise<NonRateForce | null> {
    const row = await this.prisma.appSetting.findUnique({ where: { key: `nonrate:${userId}` } }).catch(() => null);
    if (!row) return null;
    try { return JSON.parse(row.value) as NonRateForce; } catch { return null; }
  }

  async setNonRate(userId: string, dir: NonRateForce['dir'], note: string, days: number) {
    const now = new Date();
    const v: NonRateForce = {
      dir, note: (note ?? '').slice(0, 300),
      setAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + Math.min(Math.max(days || 7, 1), 30) * 86400_000).toISOString(),
    };
    await this.prisma.appSetting.upsert({
      where: { key: `nonrate:${userId}` },
      create: { key: `nonrate:${userId}`, value: JSON.stringify(v) },
      update: { value: JSON.stringify(v) },
    });
    for (const k of [...this.thesisCache.keys()]) if (k.startsWith(`${userId}:`)) this.thesisCache.delete(k);
    return v;
  }
}
