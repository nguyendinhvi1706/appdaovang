import { Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrefsService } from '../daily/prefs.service';
import { MarketService } from '../market/market.service';
import { PrismaService } from '../prisma/prisma.service';
import { TelegramService } from '../telegram/telegram.service';
import type { Candle } from './indicators';

/** Theo dõi setup đang mở, tự quét setup mới cho người đã nối Telegram, và quản lý danh sách setup */
export class SetupWatch {
  private readonly logger = new Logger(SetupWatch.name);
  /** Giá spot thật (Swissquote) lấy mẫu lượt quét gần nhất theo symbol — dùng làm điểm neo khi
   *  nguồn nến lịch sử đang là futures (GC=F) không đáng tin, để ghép 2 điểm liên tiếp thành
   *  1 khoảng giá đã đi qua giữa 2 lượt quét thay vì phải tin OHLC futures lệch basis. */
  private lastSpotBySymbol = new Map<string, { price: number; at: number }>();

  /* ---- Cache trong RAM để Neon (gói Free: 100 CU-giờ/tháng, tự ngủ sau 5 phút không truy vấn)
   * được ngủ. Trước đây vòng nền 90s và 15 phút đều truy vấn DB → DB thức 24/7 ≈ 180 CU-giờ/tháng,
   * vượt hạn mức và bị khoá tới tháng sau. Server chỉ chạy 1 instance nên RAM là nguồn sự thật cho
   * các setup đang mở; DB chỉ bị gọi khi tải lại (mỗi vài giờ) hoặc khi có thay đổi thật. */
  private openCache: { rows: any[]; at: number } | null = null;
  private static readonly OPEN_TTL = 6 * 3600_000;
  private tgUsersCache: { ids: string[]; at: number } | null = null;
  private watchCache = new Map<string, { symbols: string[]; at: number }>();
  private static readonly USER_TTL = 3600_000;

  private async getOpenRows(): Promise<any[]> {
    if (!this.openCache || Date.now() - this.openCache.at > SetupWatch.OPEN_TTL) {
      const rows = await this.prisma.aiSetup.findMany({ where: { status: { in: ['PENDING', 'RUNNING'] } } });
      this.openCache = { rows, at: Date.now() };
    }
    return this.openCache.rows;
  }

  /** Gọi sau mọi thay đổi setup từ phía người dùng (tạo/hủy/xoá/tự kiểm tra) */
  invalidateOpen() {
    this.openCache = null;
  }

  constructor(
    private prisma: PrismaService, private market: MarketService, private telegram: TelegramService, private prefs: PrefsService,
    private create: (userId: string, symbol: string, method: 'SMC' | 'SK' | 'ICT') => Promise<unknown>,
  ) {}

  /** Tự tạo setup (AUTO direction, cả 3 phương pháp SMC + SK + ICT) cho mọi user đã kết nối Telegram —
   *  theo watchlist của họ (rơi về XAUUSD nếu watchlist trống). Bỏ qua symbol/phương pháp nào đã
   *  có setup PENDING/RUNNING để tránh spam trùng lặp; noTrade thì im lặng bỏ qua, không báo. */
  async scan() {
    if (!this.tgUsersCache || Date.now() - this.tgUsersCache.at > SetupWatch.USER_TTL) {
      const rows = await this.prisma.user.findMany({ where: { telegramChatId: { not: null } }, select: { id: true } });
      this.tgUsersCache = { ids: rows.map((r) => r.id), at: Date.now() };
    }
    const users = this.tgUsersCache.ids.map((id) => ({ id }));
    let created = 0, skippedOpen = 0, noTrade = 0, errored = 0;
    if (!users.length) return { users: 0, created, noTrade, skippedOpen, errored }; // không ai nối Telegram → không chạm DB
    const allOpen = await this.getOpenRows();
    for (const u of users) {
      let w = this.watchCache.get(u.id);
      if (!w || Date.now() - w.at > SetupWatch.USER_TTL) {
        const watch = await this.prisma.watchlistItem.findMany({ where: { userId: u.id }, take: 5 });
        w = { symbols: watch.map((x) => x.symbol), at: Date.now() };
        this.watchCache.set(u.id, w);
      }
      const symbols = w.symbols.length ? w.symbols : ['XAUUSD'];
      const open = allOpen.filter((o) => o.userId === u.id).map((o) => ({ symbol: o.symbol as string, source: o.source as string }));
      const hasOpen = (symbol: string, method: 'SMC' | 'SK' | 'ICT') =>
        open.some((o) => o.symbol === symbol.toUpperCase() && o.source.startsWith(method));

      // SMC, SK, ICT đều lỗ khi chấm trên 14 năm dữ liệu (xem trang Kiểm định) nên mặc định không tự quét.
      // Người dùng bật lại được bằng "Tín hiệu thử nghiệm". Lệnh hằng ngày nằm ở daily/daily.service.ts.
      if (!(await this.prefs.get(u.id)).lab) continue;

      for (const symbol of symbols) {
        for (const method of ['SMC', 'SK', 'ICT'] as const) {
          if (hasOpen(symbol, method)) { skippedOpen++; continue; }
          try {
            const res: any = await this.create(u.id, symbol, method);
            if (res?.noTrade) noTrade++; else created++;
          } catch {
            errored++;
          }
        }
      }
    }
    const summary = { users: users.length, created, noTrade, skippedOpen, errored };
    this.logger.log(
      `Auto-scan: ${users.length} user đã nối Telegram | tạo mới: ${created} | đứng ngoài (chưa đủ điều kiện): ${noTrade} | bỏ qua (đã có lệnh mở): ${skippedOpen} | lỗi: ${errored}`,
    );
    return summary;
  }

  /** Quét giá từ lúc tạo setup: khớp entry → RUNNING, chạm SL → LOSS, chạm TP → WIN (SL ưu tiên, bảo thủ).
   *  Dùng chung cho cả đường tương tác (user tự mở app) lẫn vòng lặp nền báo Telegram (mọi user). */
  private async checkOpen(where: Prisma.AiSetupWhereInput) {
    const open = await this.prisma.aiSetup.findMany({ where });
    await this.evaluate(open);
  }

  /** Đối chiếu giá spot với entry/SL/TP của các setup; chỉ ghi DB khi trạng thái đổi. */
  private async evaluate(open: any[]) {
    const cache = new Map<string, Candle[]>();
    for (const s of open) {
      // Setup theo luận điểm chưa khớp sau 24h → huỷ (luận điểm có thể đã đổi, không để khớp muộn)
      if (s.source === 'THESIS' && s.status === 'PENDING' && Date.now() - s.createdAt.getTime() > 24 * 3600_000) {
        await this.prisma.aiSetup.update({ where: { id: s.id }, data: { status: 'CANCELLED', closedAt: new Date() } });
        if (this.openCache) this.openCache.rows = this.openCache.rows.filter((r) => r.id !== s.id);
        this.telegram.sendToUser(s.userId, `⌛ <b>Huỷ setup theo luận điểm — ${s.symbol}</b>\nQuá 24 giờ giá không hồi về vùng vào lệnh ${s.entry}. Chờ luận điểm và cú quét mới.`).catch(() => {});
        continue;
      }
      // Setup chờ khớp quá 48h (mọi loại) → huỷ, không để treo làm sai thống kê
      if (s.status === 'PENDING' && Date.now() - s.createdAt.getTime() > 48 * 3600_000) {
        await this.prisma.aiSetup.update({ where: { id: s.id }, data: { status: 'CANCELLED', closedAt: new Date() } });
        if (this.openCache) this.openCache.rows = this.openCache.rows.filter((r) => r.id !== s.id);
        continue;
      }
      // Lệnh giờ châu Á: hết giờ (14h VN) thì đóng theo giá spot
      if (s.source === 'ASIA' && s.status === 'RUNNING') {
        const m = /\[exit:(\d+)\]/.exec(s.reasoning ?? '');
        if (m && Date.now() / 1000 >= +m[1]) {
          const q = await this.market.quote(s.symbol).catch(() => null);
          if (q?.price != null) {
            const risk = Math.abs(s.entry - s.sl) || 1;
            const r = +(((q.price - s.entry) * (s.direction === 'BUY' ? 1 : -1)) / risk).toFixed(2);
            const status = q.price > s.entry === (s.direction === 'BUY') ? 'WIN' : 'LOSS';
            await this.prisma.aiSetup.update({
              where: { id: s.id },
              data: { status: status as any, closedAt: new Date(), reasoning: `${s.reasoning} | Đóng 14h VN tại ${q.price} (${r >= 0 ? '+' : ''}${r}R, chưa trừ spread)`.slice(0, 2000) },
            });
            if (this.openCache) this.openCache.rows = this.openCache.rows.filter((x) => x.id !== s.id);
            this.telegram.sendToUser(s.userId,
              `${r >= 0 ? '✅' : '❌'} <b>Đóng lệnh giờ châu Á — ${s.symbol}</b>\nMUA ${s.entry} → đóng ${q.price} lúc 14h: <b>${r >= 0 ? '+' : ''}${r}R</b> (chưa trừ spread).`).catch(() => {});
          }
          continue;
        }
      }
      const key = s.symbol;
      if (!cache.has(key)) {
        // Theo dõi LUÔN dùng giá spot thật tức thời (Swissquote — miễn phí, không giới hạn request,
        // real-time), không dùng lại nến lịch sử từ nguồn ngoài (OANDA/Twelve Data/GC=F) nữa. Lý do
        // kép: (1) tránh lặp lại đúng lỗi basis-drift từng khiến hệ thống báo sai WIN trong khi giá
        // spot thật chưa từng chạm TP; (2) các API nến miễn phí đều giới hạn số request/ngày khá
        // thấp, chỉ nên dành cho việc TẠO setup (gọi ít hơn nhiều), không dùng cho vòng quét mỗi
        // ~90 giây này. Ghép giá lượt quét này với lượt quét TRƯỚC thành 1 "nến tổng hợp" [thấp
        // nhất, cao nhất] để không bỏ sót biến động giữa 2 lượt.
        const q = await this.market.quote(s.symbol).catch(() => null);
        const prev = this.lastSpotBySymbol.get(s.symbol);
        const now = Math.floor(Date.now() / 1000);
        let cs: Candle[];
        if (q?.price != null) {
          // QUAN TRỌNG — nến tổng hợp phải mang mốc thời gian ĐẦU khoảng (lúc lấy mẫu trước), không
          // phải "bây giờ". Nó đại diện cho biến động giá trong khoảng [lượt quét trước → hiện tại];
          // nếu gắn nhãn "bây giờ" thì một setup vừa được tạo xong cũng bị đem so với khoảng giá đã
          // đi qua TRƯỚC KHI nó tồn tại, và bị báo chạm SL/TP ngay lập tức dù chưa hề chạy phút nào.
          // Gắn đúng mốc đầu khoảng thì bộ lọc `c.time < startTs` bên dưới tự loại các setup mới.
          cs = prev != null
            ? [{
                time: prev.at,
                open: prev.price, close: q.price,
                high: Math.max(prev.price, q.price), low: Math.min(prev.price, q.price),
              }]
            : [];
          this.lastSpotBySymbol.set(s.symbol, { price: q.price, at: now });
        } else {
          cs = [];
        }
        cache.set(key, cs);
      }
      const candles = cache.get(key)!;
      const startTs = Math.floor((s.triggeredAt ?? s.createdAt).getTime() / 1000);

      let status: string = s.status;
      let triggeredAt = s.triggeredAt;
      let closedAt: Date | null = null;
      for (const c of candles) {
        if (c.time < startTs) continue;
        if (status === 'PENDING' && c.low <= s.entry && s.entry <= c.high) {
          status = 'RUNNING';
          triggeredAt = new Date(c.time * 1000);
        }
        if (status === 'RUNNING') {
          const buy = s.direction === 'BUY';
          if (buy ? c.low <= s.sl : c.high >= s.sl) { status = 'LOSS'; closedAt = new Date(c.time * 1000); break; }
          if (buy ? c.high >= s.tp : c.low <= s.tp) { status = 'WIN'; closedAt = new Date(c.time * 1000); break; }
        }
      }
      if (status !== s.status) {
        await this.prisma.aiSetup.update({
          where: { id: s.id },
          data: { status: status as any, triggeredAt, closedAt },
        });
        // cập nhật bản trong RAM (đóng lệnh thì bỏ khỏi danh sách đang mở)
        if (this.openCache) {
          const rows = this.openCache.rows;
          const i = rows.findIndex((r) => r.id === s.id);
          if (i >= 0) {
            if (status === 'WIN' || status === 'LOSS') rows.splice(i, 1);
            else rows[i] = { ...rows[i], status, triggeredAt };
          }
        }
        // Báo Telegram đúng lúc trạng thái đổi (idempotent: lần quét sau thấy status đã khớp DB
        // nên không gửi lại) — hoạt động cả từ vòng lặp nền lẫn khi user tự mở app.
        if (status === 'RUNNING' || status === 'WIN' || status === 'LOSS') {
          this.telegram.notifySetupEvent(s.userId, s, status).catch(() => {});
        }
      }
    }
  }

  private async checkMine(userId: string) {
    await this.checkOpen({ userId, status: { in: ['PENDING', 'RUNNING'] } });
    this.invalidateOpen();
  }

  /** Quét toàn bộ setup đang mở của MỌI người dùng — dùng cho vòng lặp nền báo Telegram định kỳ.
   *  Dùng danh sách trong RAM: không có setup mở thì không chạm DB. */
  async checkAll() {
    const rows = await this.getOpenRows();
    if (!rows.length) return;
    await this.evaluate([...rows]);
  }

  async list(userId: string) {
    await this.checkMine(userId).catch(() => {});
    return this.prisma.aiSetup.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 50 });
  }

  /** Xoá lịch sử setup — dùng khi thống kê cũ không còn đáng tin (VD sau khi sửa lỗi tính kết quả,
   *  hoặc sau khi đổi logic phương pháp nên số liệu cũ không so sánh được với số liệu mới).
   *  `keepOpen = true` giữ lại các lệnh đang chờ/đang chạy, chỉ xoá lệnh đã đóng. */
  async clear(userId: string, keepOpen = false) {
    this.invalidateOpen();
    const res = await this.prisma.aiSetup.deleteMany({
      where: keepOpen
        ? { userId, status: { notIn: ['PENDING', 'RUNNING'] } }
        : { userId },
    });
    return { deleted: res.count };
  }

  async cancel(userId: string, id: string) {
    this.invalidateOpen();
    const s = await this.prisma.aiSetup.findFirst({ where: { id, userId } });
    if (!s) throw new NotFoundException('Không tìm thấy setup');
    if (s.status !== 'PENDING' && s.status !== 'RUNNING') return s;
    return this.prisma.aiSetup.update({ where: { id }, data: { status: 'CANCELLED', closedAt: new Date() } });
  }
}
