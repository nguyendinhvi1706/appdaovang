import { BadRequestException, ForbiddenException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { TESTED } from '../ai/tested';
import { keyBook, troubleOf } from '../common/key-book';
import { isSealed, seal, unseal } from '../common/secret';
import { PrismaService } from '../prisma/prisma.service';

const TOKEN = 'telegram_bot_token', NAME = 'telegram_bot_username';
/** broken: trong database có token nhưng không mở được, vì JWT_SECRET đã đổi */
type Config = { token?: string; username?: string; broken?: boolean };

/**
 * Gửi báo lệnh entry/kết quả qua Telegram để người dùng không cần mở app liên tục.
 * Liên kết tài khoản qua deep-link "/start <mã>": mã ngẫu nhiên, dùng một lần, hết hạn sau 1 giờ.
 * Người dùng bấm nút trong app để mở chat với bot, server poll getUpdates để bắt mã và lưu chatId.
 * Không dùng webhook (đỡ phải có domain HTTPS cố định + endpoint public riêng) — polling đơn giản
 * và đủ dùng cho quy mô cá nhân/nhỏ.
 */
@Injectable()
export class TelegramService implements OnModuleInit {
  private readonly logger = new Logger(TelegramService.name);
  private offset = 0;
  // Cache cấu hình bot trong RAM để vòng poll 4s không truy vấn DB (DB Neon được ngủ, tiết kiệm CU-giờ)
  // (trước đây mỗi 4s một query → DB không bao giờ được nghỉ, lỗi DB thì log spam).
  private configCache?: { value: Config; at: number };
  private static readonly CONFIG_TTL_MS = 6 * 3600_000; // saveConfig xoá cache ngay nên TTL dài vẫn an toàn; ngắn sẽ đánh thức DB Neon liên tục
  // Khi DB/Telegram lỗi liên tiếp thì giãn nhịp poll (4s → tối đa 5 phút) thay vì spam.
  private failCount = 0;
  private skipUntil = 0;

  constructor(private prisma: PrismaService) {}

  /** Cấu hình bot lấy từ DB (nhập ngay trong app) trước, thiếu thì rơi về biến môi trường —
   *  cho phép cấu hình trực tiếp trên giao diện mà không cần đụng tới Render dashboard. */
  async getConfig(): Promise<Config> {
    const c = this.configCache;
    if (c && Date.now() - c.at < TelegramService.CONFIG_TTL_MS) return c.value;
    const rows = await this.prisma.appSetting.findMany({
      where: { key: { in: [TOKEN, NAME] } },
    });
    const map = Object.fromEntries(rows.map((r) => [r.key, r.value])), kept = map[TOKEN] ?? '';
    const token = isSealed(kept) ? unseal(kept, TOKEN) : kept, broken = !!kept && token === null;
    if (token && !isSealed(kept)) await this.protect(kept);
    if (broken) this.logger.error('Không mở được token Telegram đã mã hoá, có thể vì JWT_SECRET đã đổi. Dán lại token ở trang Cài đặt.');
    const value: Config = { token: token || process.env.TELEGRAM_BOT_TOKEN, username: map[NAME] || process.env.TELEGRAM_BOT_USERNAME, broken };
    this.configCache = { value, at: Date.now() };
    return value;
  }

  /** Token lưu từ trước khi có mã hoá: đổi sang bản mã. Chỉ đổi khi giá trị vẫn đúng như vừa đọc, để không đè lên token người dùng vừa thay. */
  private async protect(plain: string) {
    try { await this.prisma.appSetting.updateMany({ where: { key: TOKEN, value: plain }, data: { value: seal(plain, TOKEN) } }); }
    catch (e: any) { this.logger.warn(`Chưa mã hoá được token Telegram: ${e?.message ?? e}`); }
  }

  /** Bot dùng chung cho cả app, nên chỉ người đã nối Telegram (hoặc khi chưa ai nối) mới được đổi */
  async assertCanConfigure(userId: string) {
    const me = await this.prisma.user.findUnique({ where: { id: userId }, select: { telegramChatId: true } });
    if (me?.telegramChatId) return;
    const linked = await this.prisma.user.count({ where: { telegramChatId: { not: null }, id: { not: userId } } });
    if (linked > 0) throw new ForbiddenException('Bot Telegram đang được tài khoản khác dùng, bạn không đổi được');
  }

  /** Hỏi thẳng Telegram xem token đúng không và lấy username, để không lưu nhầm rồi mất báo lệnh */
  async saveConfig(botToken?: string, botUsername?: string) {
    const token = botToken?.trim() || (await this.getConfig()).token;
    if (!token) throw new BadRequestException('Thiếu token của bot');
    if (!/^\d{5,}:[\w-]{25,}$/.test(token)) throw new BadRequestException('Token không đúng dạng. Token có dạng 123456789:ABC... do BotFather gửi.');
    let me: any;
    try { me = await (await fetch(`https://api.telegram.org/bot${token}/getMe`, { signal: AbortSignal.timeout(10_000) })).json(); }
    catch { throw new BadRequestException('Chưa gọi được Telegram, thử lại sau ít phút'); }
    if (!me?.ok) throw new BadRequestException('Telegram không nhận token này. Hãy chép lại token từ BotFather.');
    const username: string = me.result?.username ?? botUsername?.replace(/^@/, '').trim();
    for (const [key, value] of [[TOKEN, seal(token, TOKEN)], [NAME, username]] as const)
      await this.prisma.appSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
    // Bỏ qua update cũ tích lũy trước khi có token (nếu có) để lần poll tới không xử lý nhầm
    this.offset = 0;
    keyBook.forget('telegram'); keyBook.ok('telegram');
    this.configCache = undefined; // cấu hình mới có hiệu lực ngay ở vòng poll kế tiếp
    return username;
  }

  // ---------- Mã liên kết dùng một lần ----------
  private codes = new Map<string, { userId: string; until: number }>();
  linkCode(userId: string): string {
    const now = Date.now();
    for (const [c, v] of this.codes) if (v.until < now) this.codes.delete(c);
    // Mở trang nhiều lần thì giữ nguyên mã, miễn là còn dùng được ít nhất 10 phút
    for (const [c, v] of this.codes) if (v.userId === userId && v.until > now + 600_000) return c;
    const code = randomBytes(16).toString('hex');
    this.codes.set(code, { userId, until: now + 3600_000 });
    return code;
  }
  private takeCode(code: string): string | null {
    const v = this.codes.get(code);
    this.codes.delete(code);
    return v && v.until > Date.now() ? v.userId : null;
  }

  async onModuleInit() {
    // Không gate theo biến môi trường ở đây nữa — bot có thể được cấu hình sau, ngay trong app,
    // không cần restart server. Cấu hình được cache 6 giờ (saveConfig xóa cache ngay).
    let running = false;
    setInterval(async () => {
      if (running || Date.now() < this.skipUntil) return;
      running = true;
      try {
        await this.pollOnce();
        this.failCount = 0;
      } catch (e) {
        this.failCount++;
        const wait = Math.min(4000 * 2 ** this.failCount, 5 * 60_000);
        this.skipUntil = Date.now() + wait;
        const msg = String((e as Error)?.message ?? e).split('\n').filter(Boolean).pop();
        this.logger.warn(`Poll Telegram lỗi (lần ${this.failCount}), thử lại sau ${Math.round(wait / 1000)}s: ${msg}`);
      } finally {
        running = false;
      }
    }, 4000);
  }

  private async fetchUpdates(token: string, offset: number): Promise<any[]> {
    const res = await fetch(`https://api.telegram.org/bot${token}/getUpdates?offset=${offset}&timeout=0`, { signal: AbortSignal.timeout(10_000) });
    const data: any = await res.json();
    if (data?.ok) keyBook.ok('telegram'); else keyBook.bad('telegram', troubleOf(res.status === 404 ? 401 : res.status)); // token sai dạng thì Telegram trả 404
    return data?.ok ? data.result : [];
  }

  private async pollOnce() {
    const { token } = await this.getConfig();
    if (!token) return;
    if (this.offset === 0) {
      // Mới bật/đổi cấu hình (hoặc mới khởi động) — bỏ qua toàn bộ update cũ đang chờ sẵn để
      // tránh xử lý lại các lệnh /start cũ mỗi lần Render free tier restart server.
      const pending = await this.fetchUpdates(token, 0);
      const ids = pending.map((u: any) => u.update_id);
      this.offset = ids.length ? Math.max(...ids) + 1 : 1;
      return;
    }
    const updates = await this.fetchUpdates(token, this.offset);
    for (const u of updates) {
      this.offset = u.update_id + 1;
      const text: string | undefined = u.message?.text;
      const chatId: number | undefined = u.message?.chat?.id;
      if (!text || !chatId) continue;
      if (!text.startsWith('/start')) continue;

      const userId = this.takeCode(text.split(' ')[1] ?? '');
      if (!userId) {
        await this.sendMessage(String(chatId), 'Liên kết đã hết hạn hoặc không đúng. Hãy mở AppDaoVang, vào Cài đặt, mục Telegram, rồi bấm lại "Kết nối Telegram".');
        continue;
      }
      // Mỗi khung chat chỉ gắn với một tài khoản
      await this.prisma.user.updateMany({ where: { telegramChatId: String(chatId), id: { not: userId } }, data: { telegramChatId: null } });
      await this.prisma.user.update({ where: { id: userId }, data: { telegramChatId: String(chatId) } });
      await this.sendMessage(
        String(chatId),
        '✅ <b>Đã kết nối Telegram thành công!</b>\nTừ giờ AppDaoVang sẽ báo cho bạn ngay khi có setup entry mới, khi giá khớp entry, và khi lệnh thắng/thua.',
      );
    }
  }

  /** Gửi một tin, tự thử lại khi mạng lỗi hoặc Telegram bận. Trả về false nếu tin không tới nơi. */
  async sendMessage(chatId: string, html: string): Promise<boolean> {
    const { token } = await this.getConfig();
    if (!token) return false;
    let plain = false;
    for (let i = 0; i < 4; i++) {
      let wait = [1, 4, 10][i] ?? 0, why = '';
      try {
        const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chatId, text: plain ? html.replace(/<[^>]+>/g, '') : html, ...(plain ? {} : { parse_mode: 'HTML' }), disable_web_page_preview: true }),
          signal: AbortSignal.timeout(15_000),
        });
        const data: any = await res.json().catch(() => null);
        if (res.ok && data?.ok) return true;
        why = `HTTP ${res.status} ${data?.description ?? ''}`;
        if (res.status === 400 && !plain && /parse/i.test(data?.description ?? '')) { plain = true; wait = 0; } // lỗi định dạng thì gửi chữ thường
        else if (res.status === 429) wait = Math.min(30, (data?.parameters?.retry_after ?? 5) + 1);
        else if (res.status < 500) { this.logger.warn(`Gửi Telegram bị từ chối: ${why}`); return false; } // bot bị chặn, sai chat: thử lại vô ích
      } catch (e: any) { why = String(e?.message ?? e).replace(token, '***'); }
      this.logger.warn(`Gửi Telegram lỗi (lần ${i + 1}): ${why}`);
      if (i < 3 && wait) await new Promise((ok) => setTimeout(ok, wait * 1000));
    }
    return false;
  }

  private esc(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  private async chatIdOf(userId: string): Promise<string | null> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { telegramChatId: true } });
    return user?.telegramChatId ?? null;
  }

  async notifySetupCreated(
    userId: string,
    setup: { symbol: string; direction: string; entry: number; sl: number; tp: number; rr: number; source: string; reasoning: string },
  ) {
    const chatId = await this.chatIdOf(userId);
    if (!chatId) return;
    const dirIcon = setup.direction === 'BUY' ? '🟢 BUY' : '🔴 SELL';
    const methodLabel = setup.source === 'ASIA' ? '🌏 Mua giờ châu Á theo xu hướng 20 phiên — ĐÃ VÀO theo giá thị trường, tự đóng lúc 14h VN'
      : setup.source === 'THESIS' ? 'Luận điểm Bài 15 (quét thanh khoản + CHoCH đã xác nhận) — chờ giá hồi về entry'
      : setup.source.startsWith('SK') ? `SK System (Fibonacci). ⚠️ ${TESTED.SK}`
      : setup.source.startsWith('ICT') ? `ICT (quét thanh khoản + Killzone). ⚠️ ${TESTED.ICT}`
      : setup.source.startsWith('SMC') ? `SMC (Order Block/FVG). ⚠️ ${TESTED.SMC}` : setup.source;
    const reasonShort = this.esc(setup.reasoning).slice(0, 400);
    const text =
      `🆕 <b>SETUP MỚI — ${this.esc(setup.symbol)}</b>\n` +
      `${dirIcon}\n\n` +
      `🎯 Entry: <b>${setup.entry}</b>\n` +
      `🛑 SL: <b>${setup.sl}</b>\n` +
      `✅ TP: <b>${setup.tp}</b>\n` +
      `📊 RR: 1:${setup.rr}\n` +
      `🧠 Phương pháp: ${methodLabel}\n\n` +
      `<i>${reasonShort}</i>\n\n` +
      `⚠️ Setup tham khảo do thuật toán tạo, không phải lời khuyên đầu tư — không tự động đặt lệnh thật.`;
    await this.sendMessage(chatId, text);
  }

  /** Gửi tin tuỳ ý cho người dùng đã nối Telegram (HTML). Trả về false nếu có nối mà tin không tới nơi. */
  async sendToUser(userId: string, html: string): Promise<boolean> {
    const chatId = await this.chatIdOf(userId);
    return chatId ? this.sendMessage(chatId, html) : true;
  }

  async notifySetupEvent(
    userId: string,
    setup: { symbol: string; direction: string; entry: number; sl: number; tp: number },
    event: 'RUNNING' | 'WIN' | 'LOSS',
  ) {
    const chatId = await this.chatIdOf(userId);
    if (!chatId) return;
    const dirIcon = setup.direction === 'BUY' ? '🟢 BUY' : '🔴 SELL';
    const meta: Record<string, { icon: string; title: string }> = {
      RUNNING: { icon: '🚀', title: 'ĐÃ KHỚP ENTRY (giá chạm vùng vào lệnh)' },
      WIN: { icon: '🎉', title: 'THẮNG — chạm Take Profit' },
      LOSS: { icon: '💔', title: 'THUA — chạm Stop Loss' },
    };
    const m = meta[event];
    const text =
      `${m.icon} <b>${m.title} — ${this.esc(setup.symbol)}</b>\n` +
      `${dirIcon}   Entry ${setup.entry} → SL ${setup.sl} / TP ${setup.tp}`;
    await this.sendMessage(chatId, text);
  }
}
