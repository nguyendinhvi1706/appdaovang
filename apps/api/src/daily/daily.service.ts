import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { keepBroken, parseJson } from '../common/keep';
import { PrismaService } from '../prisma/prisma.service';
import { Candle, MarketService } from '../market/market.service';
import { TelegramService } from '../telegram/telegram.service';
import { Mt5LiveService } from '../mt5-live/mt5-live.service';
import { BotLive, botState, BotStore, botText, compareDays, summarize } from './bot-compare';
import { BOT_ONLINE_SEC, SessionBotService } from './bot.service';
import { PrefsService } from './prefs.service';
import { addDays, band, CLOSE_AT, closedDay, DayState, EXPECT, judge, lotFor, MIN_JUDGE, nextSession, ny, RANGE_END, RANGE_START, replayDay, trendOf, utcOf } from './us-open';

type LogTrade = { d: string; side: 1 | -1; en: number; sl: number; ex: number; why: 'SL' | 'GIO'; r: number };
type Store = { from: string; trades: LogTrade[]; skips: { d: string; why: string }[]; sent: string[] };

const KEY = 'daily:usopen', BACKUP = `${KEY}:bak`;
const isStore = (x: any): x is Store => typeof x.from === 'string' && [x.trades, x.skips, x.sent].every(Array.isArray) && x.trades.every((t: any) => typeof t?.d === 'string' && Number.isFinite(t.r));
const SYMBOL = 'XAUUSD';
const f2 = (x: number) => x.toFixed(2);
const vn = (t: number) => new Date(t * 1000).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hour12: false });
/** Bỏ ngày chỉ vì chưa có dữ liệu, không phải vì luật: phải chờ và thử lại */
const waiting = (s: DayState) => s.phase === 'BO' && /^(Thiếu|Chưa xác định)/.test(s.skip ?? '');
const rs = (r: number) => `${r >= 0 ? '+' : '−'}${Math.abs(r).toFixed(2)}R`;

/**
 * Chạy luật "Phá vùng phiên Mỹ" mỗi ngày: tính vùng giá, báo Telegram, ghi nhật ký và tự ngừng khi kết quả
 * thật tệ hơn mức kiểm định cho phép. Trạng thái luôn được tính lại từ nến nên khởi động lại không sao.
 */
@Injectable()
export class DailyService implements OnModuleInit {
  private readonly log = new Logger(DailyService.name);
  private store: Store | null = null;
  /** okAt: lần cuối tải thành công, tryAt: lần cuối gọi (kể cả lỗi) */
  private bars: { data: Candle[]; okAt: number; tryAt: number } = { data: [], okAt: 0, tryAt: 0 };
  private d1: { data: Candle[]; at: number } = { data: [], at: 0 };
  private feedError: string | null = null;
  /** Sổ lệnh vừa gặp sự cố khi đọc, để báo cho người dùng */
  private trouble: string | null = null;
  private busy = false;
  private users: { ids: string[]; at: number } | null = null;
  /** Lúc bắt đầu thấy app có lệnh mà bot không có */
  private missAt = new Map<string, number>();
  /** Tin chưa gửi được (Telegram hoặc mạng lỗi), thử lại mỗi phút cho tới khi hết hạn */
  private outbox: { id: string; text: string; until: number }[] = [];

  constructor(
    private prisma: PrismaService, private market: MarketService, private telegram: TelegramService,
    private live: Mt5LiveService, private prefs: PrefsService, private botSvc: SessionBotService,
  ) {}

  onModuleInit() {
    setTimeout(() => this.tick().catch((e) => this.log.warn(e?.message ?? e)), 30_000);
    setInterval(() => this.tick().catch((e) => this.log.warn(e?.message ?? e)), 60_000);
  }

  /** Sổ chính mất hoặc hỏng thì lấy bản sao. Bản hỏng được cất lại trước khi ghi đè, không bao giờ xoá mất. */
  private load(): Promise<Store> {
    if (this.store) return Promise.resolve(this.store);
    return (this.opening ??= this.open().finally(() => { this.opening = null; })); // nhiều nơi cùng hỏi lúc mới khởi động thì chỉ đọc một lần
  }
  private opening: Promise<Store> | null = null;
  private async open(): Promise<Store> {
    const main = await this.read(KEY), good = parseJson<Store>(main?.value, isStore);
    if (good) {
      this.store = good;
      this.backup(good).catch((e) => this.log.warn(`Chép bản sao sổ lệnh lỗi: ${e?.message ?? e}`));
      return good;
    }
    const copy = parseJson<Store>((await this.read(BACKUP))?.value, isStore);
    if (main) await keepBroken(this.prisma, KEY, main.value);
    if (main || copy) {
      this.log.error(`Sổ lệnh phiên Mỹ ${main ? 'bị hỏng' : 'bị mất'}, ${copy ? `khôi phục từ bản sao (${copy.trades.length} lệnh)` : 'không có bản sao nên tạo sổ mới'}`);
      this.trouble = copy ? 'Sổ lệnh đọc bị lỗi nên app đã khôi phục từ bản sao của lần ghi gần nhất.' : 'Sổ lệnh cũ đọc bị lỗi và không có bản sao, app bắt đầu sổ mới. Bản cũ vẫn được cất trong database.';
    }
    const store = copy ?? { from: ny(Date.now() / 1000).date, trades: [], skips: [], sent: [] };
    await this.save(store);
    return (this.store = store);
  }
  private read(key: string) { return this.prisma.appSetting.findUnique({ where: { key } }); }
  /** Bản sao chỉ được dài ra. Sổ chính ít lệnh hơn bản sao là bất thường, khi đó giữ nguyên bản sao. */
  private async backup(store: Store) {
    const row = await this.read(BACKUP), old = parseJson<Store>(row?.value, isStore);
    if (old && old.trades.length > store.trades.length) return this.log.error(`Sổ lệnh có ${store.trades.length} lệnh, ít hơn bản sao (${old.trades.length}). Giữ nguyên bản sao.`);
    if (row?.value !== JSON.stringify(store)) await this.save(store, BACKUP);
  }
  private async save(store = this.store!, key = KEY) {
    const value = JSON.stringify(store);
    await this.prisma.appSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
  }

  /** Nến 5 phút, chỉ nhận giá giao ngay (giá hợp đồng tương lai lệch hàng chục đô nên bỏ) */
  private async loadBars(maxAgeMs: number): Promise<Candle[]> {
    const now = Date.now();
    if (now - this.bars.okAt < maxAgeMs || now - this.bars.tryAt < 45_000) return this.bars.data;
    this.bars.tryAt = now;
    const data = await this.market.spotCandles5m(SYMBOL).catch(() => null);
    if (data?.length) { this.bars.data = data; this.bars.okAt = now; this.feedError = null; }
    else this.feedError = 'Chưa lấy được giá từ nguồn dữ liệu, app sẽ tự thử lại';
    return this.bars.data;
  }
  private async loadD1(): Promise<Candle[]> {
    if (this.d1.data.length && Date.now() - this.d1.at < 6 * 3600_000) return this.d1.data;
    const data = await this.market.candles(SYMBOL, '1d').catch(() => [] as Candle[]);
    if (data.length > 100) this.d1 = { data, at: Date.now() };
    return this.d1.data;
  }

  private async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.flush();
      const now = Math.floor(Date.now() / 1000), t = ny(now);
      const store = await this.load();
      await this.watchBots(now, t);
      // Ngày đã qua mà chưa ghi (server ngủ lúc phiên đóng): diễn lại từ nến
      const y = addDays(t.date, -1), missed = [addDays(t.date, -3), addDays(t.date, -2), y].filter((d) => d >= store.from && !closedDay(d) && !this.recorded(d));
      const active = !closedDay(t.date) && t.min >= RANGE_START && !this.recorded(t.date);
      if (!missed.length && !active) return;
      const d1 = await this.loadD1();
      const close = utcOf(t.date, CLOSE_AT);
      const bars = await this.loadBars(!active ? 20 * 60_000 : now >= close ? (now - close - 60) * 1000 : await this.freshness(t.min));
      const loaded = this.bars.okAt / 1000;
      // Chỉ kết sổ khi nến được tải SAU giờ đóng, để không lấy nhầm giá cũ làm giá đóng lệnh
      for (const d of missed) {
        if (loaded <= utcOf(d, CLOSE_AT)) continue;
        const m = replayDay(bars, d, trendOf(d1, d)?.side ?? 0, now);
        if (m.phase === 'XONG') await this.announce(m, now); // server ngủ lúc đóng phiên: báo kết quả muộn còn hơn không
        await this.settle(m, d < y);
      }
      if (!active) return;
      const seen = now >= close && loaded < close + 60 ? Math.min(now, Math.floor(loaded), close - 1) : now;
      const s = replayDay(bars, t.date, trendOf(d1, t.date)?.side ?? 0, seen);
      await this.announce(s, now);
      await this.settle(s, false);
    } finally { this.busy = false; }
  }
  private recorded(d: string) { return this.store!.trades.some((x) => x.d === d) || this.store!.skips.some((x) => x.d === d); }

  /** Giá sát mức vào lệnh hoặc cắt lỗ thì tải nến dày hơn, còn lại 4 phút một lần để tiết kiệm lượt gọi */
  private async freshness(min: number): Promise<number> {
    if (min < RANGE_END) return 5 * 60_000;
    if (min < RANGE_END + 6) return 50_000;
    const d = ny(Date.now() / 1000).date, s = replayDay(this.bars.data, d, trendOf(this.d1.data, d)?.side ?? 0, Date.now() / 1000);
    if (s.hi == null || s.lo == null) return 2 * 60_000;
    const q = await this.market.quote(SYMBOL).catch(() => null);
    if (q?.price == null) return 2 * 60_000;
    const near = Math.min(Math.abs(q.price - s.hi), Math.abs(q.price - s.lo)) < (s.hi - s.lo) * 0.12 || q.price > s.hi || q.price < s.lo;
    return near && s.phase === 'CHO_PHA' ? 50_000 : 4 * 60_000;
  }

  /** Ghi sổ khi ngày đã có kết quả cuối cùng */
  private async settle(s: DayState, final: boolean) {
    const store = this.store!;
    if (this.recorded(s.date)) return;
    if (s.phase === 'XONG') {
      store.trades.push({ d: s.date, side: s.side as 1 | -1, en: s.entry!, sl: s.sl!, ex: s.exit!.price, why: s.exit!.why, r: Math.round(s.r! * 1000) / 1000 });
    } else if (s.phase === 'BO') {
      // Thiếu dữ liệu: chờ thêm vì có thể nguồn giá chỉ trễ, hết phiên mới ghi
      if (waiting(s) && !final) return;
      store.skips.push({ d: s.date, why: s.skip! });
      store.skips = store.skips.slice(-400);
    } else return;
    await this.save();
    await this.backup(store); // mỗi ngày một lần, ngay sau khi sổ chính đã ghi xong
  }

  // ---------- Bot phiên Mỹ trong MT5 ----------
  /** Bot đã từng nối trong 10 ngày qua thì mới nhắc, để người không dùng bot không bị làm phiền */
  private async activeBot(userId: string, now: number): Promise<(BotStore & { live: BotLive; online: boolean }) | null> {
    const b = await this.botSvc.store(userId).catch(() => null);
    return b?.live && now - b.seen < 10 * 86400 ? { ...b, live: b.live, online: now - b.seen < BOT_ONLINE_SEC } : null;
  }

  /** Nhắc khi bot chưa sẵn sàng trước giờ có lệnh, hoặc mất kết nối lúc còn lệnh */
  private async watchBots(now: number, t: { date: string; min: number }) {
    if (closedDay(t.date) || t.min < RANGE_END - 15 || t.min >= CLOSE_AT + 30) return;
    const stop = judge(this.store!.trades.map((x) => x.r)).stop;
    if (t.min < RANGE_END - 2 && !stop)
      await this.once(`${t.date}:botoff`, async (id) => {
        const b = await this.activeBot(id, now);
        if (!b || (b.online && b.live.algo) || now - b.seen > 4 * 86400) return null; // tắt bot quá 4 ngày coi như bạn đã ngừng dùng
        return `🔌 <b>Bot phiên Mỹ chưa sẵn sàng</b>\n${b.online ? 'Nút Algo Trading trong MT5 đang tắt.' : 'Bot không gửi tín hiệu lên app. Kiểm tra máy tính, MT5 và mạng.'}\n${vn(utcOf(t.date, RANGE_END))} có lệnh. Không bật được thì tự đặt theo tin app gửi.`;
      }, true);
    for (const id of await this.linked()) {
      const b = await this.activeBot(id, now);
      if (!b || b.online || now - b.seen > 6 * 3600 || !['CHO_PHA', 'CHAY'].includes(b.live.phase) || b.live.day !== t.date) continue;
      await this.once(`${t.date}:botlost`, async (u) => u !== id ? null : `📴 <b>Bot mất kết nối khi còn lệnh</b>\nLần cuối: ${botState(b.live)}.\nCắt lỗ vẫn nằm trên sàn, nhưng bot không tự ${b.live.phase === 'CHAY' ? `đóng lệnh lúc ${vn(utcOf(t.date, CLOSE_AT))}` : 'huỷ lệnh chờ'} được. Mở lại MT5, hoặc tự ${b.live.phase === 'CHAY' ? 'đóng' : 'huỷ'} trên điện thoại.`);
    }
  }

  /** Trang Bot: trạng thái bot và bảng so từng ngày */
  async bot(userId: string) {
    const now = Math.floor(Date.now() / 1000), store = await this.load(), b = await this.botSvc.store(userId);
    if (!b.live) return { connected: false as const };
    const rows = compareDays(store.trades, store.skips, b);
    return { connected: true as const, ...this.botNow(b, now), rows: rows.slice(-60).reverse(), sum: summarize(rows) };
  }
  private botNow(b: BotStore, now: number) {
    const online = now - b.seen < BOT_ONLINE_SEC, l = b.live!;
    return { online, ageSec: now - b.seen, state: online ? botState(l) : '', live: l };
  }
  /** Khối chữ cho AI Trader, null nếu chưa nối bot */
  async botContext(userId: string): Promise<string | null> {
    const b = await this.bot(userId);
    return b.connected ? botText(b.live, b.online, [...b.rows].reverse()) : null;
  }

  // ---------- Telegram ----------
  private async linked(): Promise<string[]> {
    if (!this.users || Date.now() - this.users.at > 3600_000) {
      const rows = await this.prisma.user.findMany({ where: { telegramChatId: { not: null } }, select: { id: true } });
      this.users = { ids: rows.map((r) => r.id), at: Date.now() };
    }
    return this.users.ids;
  }
  /** Gửi một lần mỗi loại tin. lazy: chỉ đánh dấu đã gửi khi thật sự có người cần nhận, để lần sau còn xét lại */
  private async once(key: string, make: (userId: string) => Promise<string | null>, lazy = false) {
    const store = this.store!;
    if (store.sent.includes(key)) return;
    const mark = async () => { store.sent = [...store.sent, key].slice(-30); await this.save(); };
    if (!lazy) await mark();
    let marked = !lazy;
    for (const id of await this.linked()) {
      const text = await make(id).catch(() => null);
      if (text && !marked) { marked = true; await mark(); }
      if (text && !(await this.telegram.sendToUser(id, text).catch(() => false))) this.outbox.push({ id, text, until: Date.now() + 40 * 60_000 });
    }
  }
  private async flush() {
    const todo = this.outbox;
    this.outbox = [];
    for (const m of todo) {
      if (Date.now() > m.until) { this.log.error('Bỏ một tin Telegram vì thử 40 phút không gửi được'); continue; }
      if (!(await this.telegram.sendToUser(m.id, m.text).catch(() => false))) this.outbox.push(m);
    }
  }

  private async announce(s: DayState, now: number) {
    const buy = s.side > 0, act = buy ? 'MUA' : 'BÁN', stop = judge(this.store!.trades.map((x) => x.r)).stop;
    if (stop) return; // luật đã bị phanh: vẫn ghi nhật ký, không gửi lệnh nữa
    // Tới giờ mà không có giá: phải nói, không để người dùng tưởng hôm nay không có lệnh
    if (now >= s.rangeEnd + 8 * 60 && now < s.closeAt - 3600 && waiting(s))
      await this.once(`${s.date}:nofeed`, async () => `⚠️ <b>App chưa lấy được giá vàng</b>\nNguồn dữ liệu đang lỗi nên chưa tính được lệnh hôm nay. App vẫn tự thử lại mỗi phút và sẽ báo ngay nếu có lệnh. Đừng tự đoán lệnh.`);
    if (s.phase === 'VUNG' && s.side && now >= s.rangeEnd - 10 * 60 && s.hi != null)
      await this.once(`${s.date}:soon`, async () => `⏳ <b>${vn(s.rangeEnd)} có lệnh ${act} vàng</b>\nVùng giá tạm tính ${f2(s.lo!)} đến ${f2(s.hi!)}. Mở sẵn MT5, app gửi giá đặt lệnh sau ít phút.`);
    if (s.phase === 'CHO_PHA' && now < s.rangeEnd + 45 * 60) {
      await this.once(`${s.date}:plan`, async (id) => {
        const m = await this.sizing(id, s.risk!);
        return `🗽 <b>Lệnh hôm nay: ${act} vàng khi giá ${buy ? 'vượt' : 'thủng'} ${f2(s.entry!)}</b>\n\n` +
          `Đặt lệnh chờ <b>${buy ? 'Buy Stop' : 'Sell Stop'} ${f2(s.entry!)}</b>\nCắt lỗ <b>${f2(s.sl!)}</b> (cách ${f2(s.risk!)}$)\n` +
          `${m.lot >= 0.01 ? `Khối lượng <b>${m.lot} lot</b>, chạm cắt lỗ mất ${m.loss.toFixed(0)}$ (${m.riskPct}% của ${Math.round(m.capital)}$)` : m.capital > 0 ? `Vốn ${Math.round(m.capital)}$ quá nhỏ cho lệnh này: 0,01 lot đã rủi ro ${m.minPct}%` : 'Nhập vốn trong app để tính lot'}\n` +
          `Đóng lệnh lúc ${vn(s.closeAt)}, hoặc khi ngủ dậy.\n\n` +
          `Giá ${buy ? `thủng ${f2(s.lo!)}` : `vượt ${f2(s.hi!)}`} trước thì huỷ lệnh chờ, app sẽ nhắc. Chỉ dùng tài khoản demo.`;
      });
    }
    // Bot có bật mà không đặt lệnh như app. Bot xem giá từng giây còn app vài phút một lần, nên lệch phải kéo dài mới báo
    if (['CHO_PHA', 'CHAY'].includes(s.phase) && now >= s.rangeEnd + 3 * 60 && now < s.rangeEnd + 60 * 60)
      await this.once(`${s.date}:botmiss`, async (id) => {
        const b = await this.activeBot(id, now);
        if (!b?.online || b.live.day !== s.date || !['CHUA_DAT', 'BO'].includes(b.live.phase)) { this.missAt.delete(id); return null; }
        const from = this.missAt.get(id) ?? now;
        this.missAt.set(id, from);
        if (now - from < (b.live.phase === 'BO' ? 8 : 3) * 60) return null;
        this.missAt.delete(id);
        return `🤔 <b>App có lệnh nhưng bot thì không</b>\nBot ${botState(b.live)}.\nVùng giá của bot ${f2(b.live.lo)} đến ${f2(b.live.hi)}, của app ${f2(s.lo!)} đến ${f2(s.hi!)}.`;
      }, true);
    if (s.phase === 'BO' && now < s.closeAt && s.skip!.includes('ngược xu hướng') && this.store!.sent.includes(`${s.date}:plan`))
      await this.once(`${s.date}:cancel`, async () => `✋ <b>Huỷ lệnh chờ ${f2(s.side > 0 ? s.hi! : s.lo!)}</b>\n${s.skip}. Hôm nay không vào lệnh.`);
    if (s.fill && now - s.fill.t < 40 * 60)
      await this.once(`${s.date}:fill`, async () => `✅ <b>Đã khớp ${act} ${f2(s.fill!.price)}</b> lúc ${vn(s.fill!.t)}\nCắt lỗ ${f2(s.sl!)}. Đóng lúc ${vn(s.closeAt)}.${this.store!.sent.includes(`${s.date}:plan`) ? '' : '\nGiá phá vùng ngay khi vừa chốt. Chưa kịp đặt lệnh thì bỏ qua, đừng đuổi giá.'}`);
    if (s.phase === 'XONG') {
      const all = [...this.store!.trades.filter((x) => x.d !== s.date).map((x) => x.r), s.r!], sum = all.reduce((a, b) => a + b, 0);
      await this.once(`${s.date}:exit`, async (id) => `${s.r! >= 0 ? '🟢' : '🔴'} <b>${act} vàng: ${rs(s.r!)}</b>\n${f2(s.entry!)} → ${f2(s.exit!.price)}, ${s.exit!.why === 'SL' ? 'chạm cắt lỗ' : 'đóng cuối phiên'}.\nTổng từ khi theo dõi: ${rs(sum)} sau ${all.length} lệnh.${await this.botExit(id, s)}`);
      const j = judge(all);
      if (j.stop) await this.once('phanh', async () => `⛔ <b>App ngừng gửi lệnh của luật này</b>\n${j.why}: ${rs(j.sum)} sau ${all.length} lệnh. Nhật ký vẫn chạy để theo dõi.`);
    }
  }

  /** Dòng kết quả của bot, gắn vào tin báo kết quả của app */
  private async botExit(userId: string, s: DayState): Promise<string> {
    const b = await this.activeBot(userId, Math.floor(Date.now() / 1000)), t = b?.trades[s.date];
    if (!t) return '';
    const row = compareDays([{ d: s.date, side: s.side as 1 | -1, en: s.entry!, sl: s.sl!, ex: s.exit!.price, why: s.exit!.why, r: s.r! }], [], { ...b!, trades: { [s.date]: t }, days: {} })[0];
    return `\n\nBot của bạn: <b>${rs(row.bot!.r)}</b>, ${f2(t.en)} → ${f2(t.ex)}.${row.note ? ` ${row.note}.` : ''}`;
  }

  private async sizing(userId: string, dist: number) {
    const p = await this.prefs.get(userId);
    let capital = p.capital, from: 'nhap' | 'mt5' | null = p.capital > 0 ? 'nhap' : null;
    if (!capital) {
      const acc = (await this.live.overview(userId).catch(() => null))?.accounts?.find((a: any) => a.currency === 'USD' && a.ageSec < 7 * 86400);
      if (acc && (acc.equity ?? 0) > 0) { capital = acc.equity!; from = 'mt5'; }
    }
    return { capital, from, riskPct: p.riskPct, ...lotFor(capital, p.riskPct, dist) };
  }

  /** Luật có đang bị phanh không, cho phần giám sát */
  async brake() { const rs = (await this.load()).trades.map((x) => x.r); return { n: rs.length, min: MIN_JUDGE, ...judge(rs) }; }

  // ---------- Màn hình "Hôm nay" ----------
  async today(userId: string) {
    const now = Math.floor(Date.now() / 1000), t = ny(now), store = await this.load();
    const d1 = await this.loadD1(), trend = trendOf(d1, t.date);
    // Qua 16:00 New York thì vẫn hiện kết quả hôm nay tới nửa đêm New York (trưa giờ Việt Nam)
    const s0 = replayDay([], t.date, trend?.side ?? 0, now);
    const needBars = !['NGHI', 'CHO'].includes(s0.phase);
    const bars = await this.loadBars(needBars && now < s0.closeAt + 600 ? 4 * 60_000 : 3600_000);
    const s = replayDay(bars, t.date, trend?.side ?? 0, now);
    const [quote, prefs, bot] = await Promise.all([this.market.quote(SYMBOL).catch(() => null), this.prefs.get(userId), this.activeBot(userId, now)]);
    const size = await this.sizing(userId, s.risk ?? 0);
    // Phiên gần nhất đã xong, để màn hình không trống trước giờ mở cửa
    let prev: { state: DayState; bars: number[][] } | null = null;
    if (!needBars) {
      for (let i = 1, d = t.date; i <= 6; i++) {
        d = addDays(d, -1);
        if (closedDay(d)) continue;
        const p = replayDay(bars, d, trendOf(d1, d)?.side ?? 0, now);
        if (p.hi != null) prev = { state: p, bars: this.slice(bars, p) };
        break;
      }
    }
    const next = needBars && now < s.closeAt ? null : utcOf(!closedDay(t.date) && now < s.rangeStart ? t.date : nextSession(t.date), RANGE_START);
    const rsAll = store.trades.map((x) => x.r), j = judge(rsAll), b = band(rsAll.length);
    return {
      now, price: quote?.price ?? null, bid: (quote as any)?.bid ?? null, ask: (quote as any)?.ask ?? null,
      state: s, bars: needBars ? this.slice(bars, s) : [], prev, next, feedError: needBars && !s.hi ? this.feedError : null, trouble: this.trouble,
      trend: trend ? { side: trend.side, last: trend.last, ref: trend.ref, refDate: trend.refDate } : null,
      size: { ...size, ready: s.risk != null }, prefs,
      bot: bot ? this.botNow(bot, now) : null,
      score: { from: store.from, trades: store.trades.slice(-250), skips: store.skips.length, sum: j.sum, dd: j.dd, stop: j.stop, why: j.why, low: b.low, high: b.high, mid: b.mid, minJudge: MIN_JUDGE, expect: EXPECT },
    };
  }
  private slice(bars: Candle[], s: DayState) {
    return bars.filter((b) => b.time >= s.rangeStart - 1800 && b.time <= s.closeAt).map((b) => [b.time, b.open, b.high, b.low, b.close]);
  }
}
