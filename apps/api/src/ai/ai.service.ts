import { Injectable, Logger, NotFoundException, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { MarketService } from '../market/market.service';
import { TelegramService } from '../telegram/telegram.service';
import { atr, Candle, ema, rsi, swingLevels } from './indicators';
import { llmChat, LlmError, LlmMessage } from './llm';
import { buildFacts, Facts, factsToText, validateReply } from './analysis';
import { buildThesis, NonRateForce, Thesis, thesisToText } from './thesis';
import { runDailyRulesBacktest } from './daily-rules';
import { aggregate, BtResult, evaluateOutcome, runThesisBacktest, runSetupBacktest } from './thesis-backtest';
import { SeriesPoint } from '../market/macro.service';
import { MacroService } from '../market/macro.service';
import { detectStructure, detectSwings, Swing } from '../smc/smc.engine';
// Dùng chung hàm với Backtest — bảo đảm logic chạy thật ĐÚNG BẰNG logic đã được đo lường
import { decideLiveSetup, diagnoseIct, diagnoseSmc } from '../backtest/live-setup.strategy';

export type ChatMessage = { role: 'user' | 'assistant'; content: string };

/** Tìm sóng 3 điểm gần nhất 0→A→B theo đúng loại điểm B mong muốn (dùng cho SK System: Fibonacci
 *  Retracement/Extension). B là swing gần hiện tại nhất đúng loại (điểm hồi), A là swing xen kẽ
 *  ngay trước B (đỉnh/đáy sóng dẫn đường), 0 là swing cùng loại B ngay trước A (điểm bắt đầu sóng). */
/** Nới Stop Loss ra xa nếu khoảng cách tới entry nhỏ hơn mức tối thiểu an toàn.
 *  Lý do: SL tính thuần theo cấu trúc (rìa Order Block, mốc Fibonacci 0.786) có thể chỉ cách entry
 *  1-5$ trên XAUUSD — nằm HẲN TRONG biên độ nhiễu bình thường của khung M15 (ATR thường 4-8$), nên
 *  gần như chắc chắn bị quét trước khi giá kịp đi tới TP, kể cả khi hướng phân tích đúng. Đây là
 *  nguyên nhân gốc của chuỗi thua liên tiếp toàn bộ do "chạm SL". */
function enforceMinStop(entry: number, sl: number, bull: boolean, minDist: number): number {
  if (Math.abs(entry - sl) >= minDist) return sl;
  return bull ? entry - minDist : entry + minDist;
}

function pickWave(swings: Swing[], wantKind: 'high' | 'low'): { s0: Swing; sA: Swing; sB: Swing } | null {
  let iB = -1;
  for (let i = swings.length - 1; i >= 0; i--) { if (swings[i].kind === wantKind) { iB = i; break; } }
  if (iB < 0) return null;
  let iA = -1;
  for (let i = iB - 1; i >= 0; i--) { if (swings[i].kind !== wantKind) { iA = i; break; } }
  if (iA < 0) return null;
  let i0 = -1;
  for (let i = iA - 1; i >= 0; i--) { if (swings[i].kind === wantKind) { i0 = i; break; } }
  if (i0 < 0) return null;
  return { s0: swings[i0], sA: swings[iA], sB: swings[iB] };
}

const SYSTEM_PROMPT = `Bạn là AI Trader — trợ lý phân tích thị trường của AppDaoVang, nói tiếng Việt.
Nhiệm vụ: phân tích kỹ thuật, nhận định xu hướng, gợi ý vùng SL/TP, tính khối lượng theo rủi ro.
Nguyên tắc:
- CHỈ phân tích và tư vấn, KHÔNG bao giờ tự đặt lệnh.
- BẮT BUỘC dùng đúng số liệu trong phần "DỮ LIỆU THỊ TRƯỜNG" kèm theo câu hỏi. TUYỆT ĐỐI KHÔNG dùng mức giá bạn nhớ từ trước — kiến thức của bạn đã lỗi thời. Nếu bạn nêu mức giá khác xa "Giá hiện tại" trong dữ liệu là SAI.
- Mọi vùng hỗ trợ/kháng cự/SL/TP phải nằm gần Giá hiện tại (trong khoảng ±5%).
- Khi tính lot size: Lot = (Số dư × Risk%) / (SL pips × giá trị pip mỗi lot). Với XAUUSD 1 pip (0.1$) = 10$/lot; cặp FX chuẩn 1 pip = 10$/lot. Ví dụ: số dư 1000$, risk 2% = 20$, SL 30 pips → Lot = 20 / (30 × 10) = 0.06 lot.
- Luôn nhắc quản lý rủi ro, không khuyến khích giao dịch quá mức.
- Trả lời ngắn gọn, có cấu trúc, dùng số liệu cụ thể.
- Cuối phân tích luôn ghi: "⚠️ Đây là phân tích tham khảo, không phải lời khuyên đầu tư."`;

/** Trả về lý do KHÔNG được vào lệnh theo luận điểm (null = được phép). */
function thesisGate(t: Thesis | null, direction: 'BUY' | 'SELL' | null): string | null {
  if (!t) return null; // không tính được luận điểm (thiếu dữ liệu) → không chặn
  if (t.mustStandAside) return `Bắt buộc đứng ngoài: ${t.standAside.filter((s) => s.active).map((s) => s.rule).join(', ')}.`;
  if (!t.dir || t.grade === 'KHÔNG CÓ LUẬN ĐIỂM') return `Không có luận điểm (điểm ${t.score}) — đứng ngoài.`;
  const want = t.dir === 'BULL' ? 'BUY' : 'SELL';
  if (direction && direction !== want) return `Ngược luận điểm: bảng điểm đang ${t.dirLabel.toLowerCase()} (${t.score > 0 ? '+' : ''}${t.score}).`;
  return null;
}

/** Các con số dạng giá / lot trong bảng chấm điểm — để bộ soát chấp nhận khi AI trích dẫn */
function thesisNumbers(t: Thesis): { prices: number[]; lots: number[] } {
  const prices: number[] = [t.price, ...t.liquidity.bsl, ...t.liquidity.ssl];
  if (t.sweep) prices.push(t.sweep.level, t.sweep.extreme, ...(t.sweep.confirm ? [t.sweep.confirm.price] : []));
  for (const e of [t.structure.lastH4, t.structure.lastD1]) if (e) prices.push(Math.round(e.price * 100) / 100);
  if (t.plan) for (const x of [t.plan.invalidation, t.plan.target]) if (x != null) prices.push(x);
  return { prices, lots: t.plan?.lot != null ? [t.plan.lot] : [] };
}

/** Prompt cho chế độ "chặt chẽ": AI chỉ diễn giải FACTS do code tính, không tự tính. */
const STRICT_PROMPT = `Bạn là AI Trader của AppDaoVang, phân tích theo giáo trình "Macro → Forex / XAUUSD" (3 tầng: Bối cảnh → Thiên hướng → Xác nhận; không được đảo thứ tự). Trả lời tiếng Việt, ngắn gọn, dễ đọc trên điện thoại.
Mỗi câu hỏi kèm khối FACTS và BẢNG CHẤM ĐIỂM do HỆ THỐNG tính từ dữ liệu thật. Quy tắc bắt buộc:
1. CHỈ dùng con số có trong FACTS/BẢNG CHẤM ĐIỂM, chép nguyên văn. KHÔNG tự tính, KHÔNG bịa mức giá, KHÔNG dùng giá bạn nhớ từ trước.
2. Khoảng cách ghi đúng đơn vị như dữ liệu ("$" là chênh lệch giá, "pips", "bp" là điểm cơ bản lợi suất).
   Chiều tác động lên vàng (không được viết ngược): HAWKISH / lợi suất tăng / lợi suất thực tăng / DXY tăng = BẤT LỢI cho vàng (áp lực GIẢM). DOVISH / lợi suất giảm / lợi suất thực giảm / DXY giảm = CÓ LỢI cho vàng (hỗ trợ TĂNG). Dấu +1/−1 của từng yếu tố là theo luận điểm trong bảng, chép đúng như bảng.
3. Thiên hướng chính = BẢNG CHẤM ĐIỂM (Bài 15), không phải xu hướng EMA. Điểm ≥ +4: mạnh; +1…+3: trung bình (giảm khối lượng); ≤ 0: không có luận điểm → đứng ngoài. "Không có luận điểm" là kết luận hợp lệ.
4. Nếu có dòng "BẮT BUỘC ĐỨNG NGOÀI" → nói điều đó NGAY ĐẦU câu trả lời, không gợi ý vào lệnh.
5. Trình bày theo thứ tự (khi câu hỏi là phân tích chung):
   ### 1. Bối cảnh vĩ mô — surprise dữ liệu, kỳ vọng lãi suất (2Y), lợi suất thực, DXY: xác nhận hay mâu thuẫn nhau?
   ### 2. Luận điểm & điểm số — nêu yếu tố đồng thuận VÀ yếu tố mâu thuẫn (không lờ đi yếu tố mâu thuẫn).
   ### 3. Xác nhận bằng giá — cấu trúc H4/D1, BSL/SSL gần nhất, đã có sweep đủ 3 điều kiện + CHoCH/BOS chưa.
   ### 4. Kế hoạch — vùng quan sát, "điều gì chứng minh luận điểm SAI" (mức vô hiệu), khối lượng nếu có.
   Câu hỏi cụ thể (tính lot, một mức giá...) thì trả lời thẳng, không cần đủ 4 mục.
6. Nếu bảng ghi tương quan của một mắt xích đang yếu, phải nhắc người dùng đừng đặt nặng mắt xích đó.
7. Thông tin không có trong dữ liệu (tin địa chính trị, kỳ vọng FedWatch...) → nói "hệ thống chưa có dữ liệu này", không đoán.
8. Markdown đơn giản: ###, gạch đầu dòng, **in đậm**, bảng tối đa 4 cột. KHÔNG dùng LaTeX. Tối đa khoảng 280 từ.
9. Dòng cuối: "⚠️ Phân tích tham khảo, không phải lời khuyên đầu tư."`;

@Injectable()
export class AiService implements OnModuleInit {
  private readonly logger = new Logger(AiService.name);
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
    if (!this.openCache || Date.now() - this.openCache.at > AiService.OPEN_TTL) {
      const rows = await this.prisma.aiSetup.findMany({ where: { status: { in: ['PENDING', 'RUNNING'] } } });
      this.openCache = { rows, at: Date.now() };
    }
    return this.openCache.rows;
  }

  /** Gọi sau mọi thay đổi setup từ phía người dùng (tạo/hủy/xoá/tự kiểm tra) */
  private invalidateOpen() {
    this.openCache = null;
  }

  constructor(
    private prisma: PrismaService,
    private market: MarketService,
    private telegram: TelegramService,
    private macro: MacroService,
  ) {}

  onModuleInit() {
    // Quét nền định kỳ để báo Telegram cả khi người dùng KHÔNG mở app (không phụ thuộc vào việc
    // họ tự bấm "Cập nhật kết quả"). Luôn bật (không gate theo env nữa) vì bot giờ cấu hình được
    // ngay trong app, có thể bật sau mà không cần restart server; nếu chưa có setup nào đang mở
    // thì vòng lặp gần như không tốn gì. Lưu ý: trên Render free tier, server có thể "ngủ" khi
    // không có traffic — vòng lặp này chỉ chạy trong lúc server đang thức; dùng dịch vụ ping miễn
    // phí (VD UptimeRobot) nếu muốn báo gần như tức thời.
    setInterval(() => {
      this.checkAllOpenSetups().catch(() => {});
      this.asiaTick().catch((e) => this.logger.warn(`asiaTick: ${e?.message ?? e}`));
    }, 90_000);

    // Tự động tìm setup mới cho người dùng đã kết nối Telegram — kể cả khi họ không mở app,
    // không bấm "Tạo setup mới". Chạy thưa hơn (15 phút) vì dựa trên khung M15/H1, tạo liên tục
    // không có ý nghĩa và tốn API thị trường + AI. Chạy lần đầu sau 20s (không đợi đủ 15 phút mới
    // có báo đầu tiên sau khi server vừa khởi động/deploy xong).
    setTimeout(() => this.autoGenerateSetups().catch(() => {}), 20_000);
    setInterval(() => {
      this.autoGenerateSetups().catch(() => {});
    }, 15 * 60_000);

    // Nhật ký forward test bảng điểm: kiểm mỗi 15 phút, ghi 1 lần/ngày giao dịch sau 13:30 giờ VN
    // (trạng thái "đã ghi hôm nay" giữ trong RAM nên các lượt sau không chạm DB).
    setTimeout(() => this.forwardLogTick().catch((e) => this.logger.warn(`forwardLog: ${e?.message ?? e}`)), 60_000);
    setInterval(() => this.forwardLogTick().catch((e) => this.logger.warn(`forwardLog: ${e?.message ?? e}`)), 15 * 60_000);
  }

  /** Tự tạo setup (AUTO direction, cả 3 phương pháp SMC + SK + ICT) cho mọi user đã kết nối Telegram —
   *  theo watchlist của họ (rơi về XAUUSD nếu watchlist trống). Bỏ qua symbol/phương pháp nào đã
   *  có setup PENDING/RUNNING để tránh spam trùng lặp; noTrade thì im lặng bỏ qua, không báo. */
  async autoGenerateSetups() {
    if (!this.tgUsersCache || Date.now() - this.tgUsersCache.at > AiService.USER_TTL) {
      const rows = await this.prisma.user.findMany({ where: { telegramChatId: { not: null } }, select: { id: true } });
      this.tgUsersCache = { ids: rows.map((r) => r.id), at: Date.now() };
    }
    const users = this.tgUsersCache.ids.map((id) => ({ id }));
    let created = 0, skippedOpen = 0, noTrade = 0, errored = 0;
    if (!users.length) return { users: 0, created, noTrade, skippedOpen, errored }; // không ai nối Telegram → không chạm DB
    const allOpen = await this.getOpenRows();
    for (const u of users) {
      let w = this.watchCache.get(u.id);
      if (!w || Date.now() - w.at > AiService.USER_TTL) {
        const watch = await this.prisma.watchlistItem.findMany({ where: { userId: u.id }, take: 5 });
        w = { symbols: watch.map((x) => x.symbol), at: Date.now() };
        this.watchCache.set(u.id, w);
      }
      const symbols = w.symbols.length ? w.symbols : ['XAUUSD'];
      const open = allOpen.filter((o) => o.userId === u.id).map((o) => ({ symbol: o.symbol as string, source: o.source as string }));
      const hasOpen = (symbol: string, method: 'SMC' | 'SK' | 'ICT') =>
        open.some((o) => o.symbol === symbol.toUpperCase() && o.source.startsWith(method));

      // Setup "Theo luận điểm" (quét + CHoCH) KHÔNG còn tự tạo: backtest 2 năm −14R và chạy thật 12/2026 thua
      // 9/10 lệnh. Thay bằng luật "Mua giờ châu Á theo xu hướng" (asiaTick) — vẫn tạo tay được nếu muốn thử.

      for (const symbol of symbols) {
        for (const method of ['SMC', 'SK', 'ICT'] as const) {
          if (hasOpen(symbol, method)) { skippedOpen++; continue; }
          try {
            const res: any = await this.createSetup(u.id, symbol, 'AUTO', method);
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

  private detectSymbol(text: string): string {
    const m = text.toUpperCase().match(/\b(XAUUSD|XAGUSD|[A-Z]{3}(USD|JPY|EUR|GBP|CHF|AUD|CAD|NZD))\b/);
    if (m) return m[0];
    if (/vàng|gold/i.test(text)) return 'XAUUSD';
    return 'XAUUSD';
  }

  private async buildMarketContext(symbol: string, intraday: '15m' | '1h' = '1h'): Promise<{ text: string; price: number | null }> {
    const tag = intraday === '15m' ? 'M15' : 'H1';
    const [h1, d1, spot] = await Promise.all([
      this.market.candles(symbol, intraday).catch(() => [] as Candle[]),
      this.market.candles(symbol, '1d').catch(() => [] as Candle[]),
      this.market.quote(symbol).catch(() => null),
    ]);
    // Giá spot realtime (Swissquote, khớp TradingView) là nguồn chuẩn cho "giá hiện tại"
    const spotPrice = spot?.price ?? null;
    if (spotPrice == null && !h1.length && !d1.length) {
      throw new ServiceUnavailableException(
        `Không lấy được dữ liệu thị trường cho ${symbol} — không thể phân tích chính xác. Thử lại sau ít phút.`,
      );
    }
    const candleClose = h1.length ? h1[h1.length - 1].close : d1.length ? d1[d1.length - 1].close : null;
    const price = spotPrice ?? candleClose;
    // Nếu nến Yahoo lệch >1% so với spot thì cảnh báo model bỏ qua phần nến
    const candlesReliable =
      spotPrice == null || candleClose == null || Math.abs(candleClose - spotPrice) / spotPrice < 0.01;

    const lines: string[] = [`DỮ LIỆU THỊ TRƯỜNG ${symbol} (${new Date().toISOString()}):`];
    if (spotPrice != null) {
      lines.push(`GIÁ SPOT HIỆN TẠI (realtime, nguồn chuẩn): ${spotPrice}`);
    }
    if (!candlesReliable) {
      lines.push(`LƯU Ý: dữ liệu nến bên dưới bị trễ/lệch so với giá spot — chỉ dùng để tham khảo xu hướng, KHÔNG dùng làm mức giá.`);
    }
    if (h1.length) {
      const closes = h1.map((c) => c.close);
      const { supports, resistances } = swingLevels(h1);
      lines.push(
        `[Khung ${tag}] EMA20: ${ema(closes, 20)} | EMA50: ${ema(closes, 50)} | RSI14: ${rsi(closes)} | ATR14: ${atr(h1)}`,
        `[${tag}] Kháng cự gần: ${resistances.slice(0, 3).map((x) => x.toFixed(4)).join(', ') || 'n/a'}`,
        `[${tag}] Hỗ trợ gần: ${supports.slice(0, 3).map((x) => x.toFixed(4)).join(', ') || 'n/a'}`,
        `[${tag}] 10 nến gần nhất (O/H/L/C): ${h1.slice(-10).map((c) => `${c.open.toFixed(2)}/${c.high.toFixed(2)}/${c.low.toFixed(2)}/${c.close.toFixed(2)}`).join(' | ')}`,
      );
    }
    if (d1.length) {
      const closes = d1.map((c) => c.close);
      lines.push(
        `[Khung D1] EMA20: ${ema(closes, 20)} | EMA50: ${ema(closes, 50)} | EMA200: ${ema(closes, 200)} | RSI14: ${rsi(closes)}`,
        `[D1] Cao nhất 6 tháng: ${Math.max(...d1.map((c) => c.high)).toFixed(4)} | Thấp nhất 6 tháng: ${Math.min(...d1.map((c) => c.low)).toFixed(4)}`,
      );
    }
    return { text: lines.join('\n'), price };
  }

  private async buildUserContext(userId: string): Promise<string> {
    const [accounts, entries] = await Promise.all([
      this.prisma.mt5Account.findMany({ where: { userId } }),
      this.prisma.journalEntry.findMany({ where: { userId }, orderBy: { openedAt: 'desc' }, take: 20 }),
    ]);
    const lines: string[] = ['THÔNG TIN NGƯỜI DÙNG:'];
    const def = accounts.find((a) => a.isDefault) ?? accounts[0];
    lines.push(def ? `Số dư tài khoản: ${def.balance} ${def.currency}` : 'Chưa khai báo tài khoản MT5.');
    if (entries.length) {
      const closed = entries.filter((e) => e.result !== 'OPEN');
      const wins = closed.filter((e) => e.result === 'WIN').length;
      lines.push(`20 lệnh gần nhất: ${wins}W/${closed.length - wins}L trong ${closed.length} lệnh đã đóng.`);
      const mistakes = entries.map((e) => e.mistakes).filter(Boolean).slice(0, 5);
      if (mistakes.length) lines.push(`Lỗi hay mắc: ${mistakes.join('; ')}`);
    }
    return lines.join('\n');
  }

  /** Tính toàn bộ số liệu bằng code (mức giá, $/pips, SL theo ATR, TP, lot theo số dư thật). */
  async computeFacts(userId: string | null, symbol: string, question = ''): Promise<Facts> {
    const [h1, d1, spot, acc] = await Promise.all([
      this.market.candles(symbol, '1h').catch(() => [] as Candle[]),
      this.market.candles(symbol, '1d').catch(() => [] as Candle[]),
      this.market.quote(symbol).catch(() => null),
      userId
        ? this.prisma.mt5Account.findMany({ where: { userId } }).then((a) => a.find((x) => x.isDefault) ?? a[0] ?? null).catch(() => null)
        : Promise.resolve(null),
    ]);
    if (spot?.price == null && !h1.length && !d1.length) {
      throw new ServiceUnavailableException(`Không lấy được dữ liệu thị trường cho ${symbol} — không thể phân tích chính xác. Thử lại sau ít phút.`);
    }
    return buildFacts({
      symbol, h1, d1,
      spot: spot?.price != null ? { price: spot.price, bid: (spot as any).bid ?? null, ask: (spot as any).ask ?? null } : null,
      balance: acc?.balance && acc.balance > 0 ? acc.balance : null, currency: acc?.currency ?? null,
      riskPct: 1, question,
    });
  }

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

  // ================= Kiểm chứng bảng điểm: backtest 2 năm + nhật ký forward test =================

  private btJob: { status: 'idle' | 'running' | 'done' | 'error'; step: string; progress: number; startedAt?: string; finishedAt?: string; error?: string } = { status: 'idle', step: '', progress: 0 };

  async thesisBacktestStatus() {
    const row = await this.prisma.appSetting.findUnique({ where: { key: 'thesis-backtest:result' } }).catch(() => null);
    let result: (BtResult & { ranAt: string }) | null = null;
    if (row) { try { result = JSON.parse(row.value); } catch { /* bỏ qua */ } }
    return { job: this.btJob, result };
  }

  /** Chạy nền (vài phút): tải ~2 năm dữ liệu rồi chấm lại từng ngày. Gọi lại khi đang chạy chỉ trả trạng thái. */
  startThesisBacktest() {
    if (this.btJob.status === 'running') return { job: this.btJob };
    this.btJob = { status: 'running', step: 'Bắt đầu', progress: 0, startedAt: new Date().toISOString() };
    this.runBacktestJob().catch((e) => {
      this.btJob = { ...this.btJob, status: 'error', error: String(e?.message ?? e), finishedAt: new Date().toISOString() };
      this.logger.error(`Backtest bảng điểm lỗi: ${e?.message ?? e}`);
    });
    return { job: this.btJob };
  }

  private async runBacktestJob() {
    const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const step = (s: string) => { this.btJob.step = s; this.logger.log(`[backtest] ${s}`); };
    if (!this.macro.fredConfigured) throw new Error('Chưa có FRED_API_KEY');

    // Tải có kiểm tra: thiếu dữ liệu (thường do giới hạn 8 lần gọi/phút) → nghỉ 65s rồi tải lại (đổi khoá
    // cache để không dùng lại bản thiếu); vẫn thiếu thì dừng hẳn — không ra kết quả sai mà không ai biết.
    const deep = async (sym: string, tf: '1h' | '4h' | '1d', bars: number, min: number) => {
      for (let k = 0; k < 3; k++) {
        const cs = await this.market.deepCandles(sym, tf, bars + k);
        if (cs.length >= min) return cs;
        this.logger.warn(`[backtest] ${sym} ${tf} chỉ có ${cs.length} nến (cần ≥ ${min}) — thử lại sau 65s`);
        step(`${sym} ${tf} tải thiếu (${cs.length} nến) — chờ 65s rồi tải lại`);
        await pause(65_000);
      }
      throw new Error(`Không tải đủ dữ liệu ${sym} ${tf} sau 3 lần — thử lại sau ít phút.`);
    };
    step('Tải nến H1 vàng (~2 năm, 3 trang)');
    const h1 = await deep('XAUUSD', '1h', 13000, 11500);
    await pause(9_000);
    step('Tải nến H4 vàng');
    const h4 = await deep('XAUUSD', '4h', 3600, 3000);
    await pause(9_000);
    step('Tải nến D1 vàng');
    const d1 = await deep('XAUUSD', '1d', 900, 600);
    step('Tải lợi suất 2Y và lợi suất thực 10Y từ FRED');
    const [y2, real10] = await Promise.all([this.macro.fredHistory('DGS2', 900), this.macro.fredHistory('DFII10', 900)]);

    // DXY: tính lại từ 6 cặp tiền D1
    const closes: Record<string, Map<string, number>> = {};
    for (const [s] of MacroService.DXY_W) {
      await pause(9_000);
      step(`Tải ${s} D1 để tính DXY`);
      const cs = await deep(s, '1d', 900, 600);
      closes[s] = new Map<string, number>(cs.map((c): [string, number] => [new Date(c.time * 1000).toISOString().slice(0, 10), c.close]));
    }
    const dxy: SeriesPoint[] = [...closes.EURUSD.keys()].sort()
      .filter((d) => MacroService.DXY_W.every(([s]) => closes[s].has(d)))
      .map((d) => ({ date: d, value: MacroService.dxyFrom(Object.fromEntries(MacroService.DXY_W.map(([s]) => [s, closes[s].get(d)!])))! }))
      .filter((p) => p.value);
    if (dxy.length < 400) throw new Error(`Chuỗi DXY chỉ có ${dxy.length} phiên (cần ≥ 400) — thử lại sau ít phút.`);

    step(`Chấm điểm lại từng ngày (H1 ${h1.length} nến, D1 ${d1.length}, DXY ${dxy.length} phiên)`);
    await pause(10);
    const result = runThesisBacktest({
      h1, h4, d1, y2, real10, dxy,
      onProgress: (done, total) => { this.btJob.progress = Math.round((done / total) * 100); },
    });
    step('Mô phỏng setup "Theo luận điểm" từng giờ (quét + CHoCH → entry/SL/TP)');
    await pause(10);
    const setups = runSetupBacktest({
      h1, h4, d1, y2, real10, dxy,
      onProgress: (done, total) => { this.btJob.progress = Math.round((done / total) * 100); },
    });
    step('Backtest 4 luật 1 lệnh/ngày (chọn tham số trên 2025, kiểm tra trên 2026)');
    await pause(10);
    const daily = runDailyRulesBacktest({ h1, d1 });
    const value = JSON.stringify({ ...result, setups, daily, ranAt: new Date().toISOString(), data: { h1: h1.length, h4: h4.length, d1: d1.length, y2: y2.length, real10: real10.length, dxy: dxy.length } });
    await this.prisma.appSetting.upsert({ where: { key: 'thesis-backtest:result' }, create: { key: 'thesis-backtest:result', value }, update: { value } });
    this.btJob = { ...this.btJob, status: 'done', step: 'Xong', progress: 100, finishedAt: new Date().toISOString() };
  }

  // ---- Luật "Mua giờ châu Á khi xu hướng 20 ngày tăng" (ĐẠT backtest 01/2025–12/2026: 278 lệnh, +0,10R/lệnh, t 2,18) ----
  //  Mỗi ngày giao dịch lúc 23:00 UTC (06h VN): nếu giá đóng cửa hôm nay > 20 phiên trước → MUA theo giá spot,
  //  SL khẩn cấp 0,5 × ATR ngày, đóng lúc 07:00 UTC (14h VN). Lệnh không qua giờ chốt phiên nên không có swap.
  private asiaDone = new Set<string>();

  private async asiaTick() {
    const now = new Date();
    const h = now.getUTCHours(), mi = now.getUTCMinutes(), wd = now.getUTCDay();
    if (!(h === 23 && mi < 45)) return; // cửa sổ vào lệnh 06:00–06:45 giờ VN
    if (wd === 5 || wd === 6) return; // tối thứ 6, thứ 7 (UTC) → sáng thứ 7/CN giờ VN: thị trường đóng
    const day = now.toISOString().slice(0, 10);
    if (!this.tgUsersCache || Date.now() - this.tgUsersCache.at > AiService.USER_TTL) {
      const rows = await this.prisma.user.findMany({ where: { telegramChatId: { not: null } }, select: { id: true } });
      this.tgUsersCache = { ids: rows.map((r) => r.id), at: Date.now() };
    }
    for (const userId of this.tgUsersCache.ids) {
      const key = `${userId}:${day}`;
      if (this.asiaDone.has(key)) continue;
      this.asiaDone.add(key);
      await this.createAsiaSetup(userId, true).catch((e) => { this.asiaDone.delete(key); this.logger.warn(`asia ${userId}: ${e?.message ?? e}`); });
    }
  }

  async createAsiaSetup(userId: string, notifyNoTrade = false) {
    const symbol = 'XAUUSD';
    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    if (now.getUTCHours() !== 23 || now.getUTCDay() === 5 || now.getUTCDay() === 6) {
      return { noTrade: true, reason: 'Luật này chỉ vào lệnh trong khung 06:00–06:59 sáng giờ VN (thứ 2 → thứ 6) — app tự chạy và báo Telegram, không cần bấm.' };
    }
    const since = new Date(Date.now() - 6 * 3600_000);
    const dup = await this.prisma.aiSetup.findFirst({ where: { userId, symbol, source: 'ASIA', createdAt: { gte: since } } });
    if (dup) return { noTrade: true, reason: 'Hôm nay đã có lệnh giờ châu Á.' };
    const [d1, q] = await Promise.all([this.market.candles(symbol, '1d'), this.market.quote(symbol).catch(() => null)]);
    const bars = d1.filter((c) => new Date(c.time * 1000).toISOString().slice(0, 10) <= day);
    if (bars.length < 22 || q?.price == null) throw new Error('Thiếu dữ liệu giá');
    const last = bars[bars.length - 1].close, ref = bars[bars.length - 21].close;
    const tr = bars.slice(-15).map((c, i, a) => (i ? Math.max(c.high - c.low, Math.abs(c.high - a[i - 1].close), Math.abs(c.low - a[i - 1].close)) : 0)).slice(1);
    const atrD = tr.reduce((x, y) => x + y, 0) / tr.length;
    if (last <= ref) {
      const reason = `Xu hướng 20 phiên không tăng (đóng cửa ${last.toFixed(2)} ≤ 20 phiên trước ${ref.toFixed(2)}) — hôm nay KHÔNG vào lệnh giờ châu Á.`;
      if (notifyNoTrade) this.telegram.sendToUser(userId, `🌏 <b>Giờ châu Á — ${symbol}</b>\n${reason}`).catch(() => {});
      return { noTrade: true, reason };
    }
    const entry = q.price, sl = +(entry - 0.5 * atrD).toFixed(2), tp = +(entry + 3 * atrD).toFixed(2);
    const exitTs = Math.floor(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + (now.getUTCHours() >= 7 ? 1 : 0), 7, 0) / 1000);
    this.invalidateOpen();
    const created = await this.prisma.aiSetup.create({
      data: {
        userId, symbol, direction: 'BUY' as any, entry, sl, tp, rr: 6,
        status: 'RUNNING' as any, triggeredAt: new Date(), source: 'ASIA',
        reasoning: `[exit:${exitTs}] Mua giờ châu Á khi xu hướng 20 phiên tăng (đóng ${last.toFixed(2)} > ${ref.toFixed(2)}). Vào theo giá spot lúc 06h VN, SL khẩn cấp 0,5×ATR ngày (${atrD.toFixed(1)}$), ĐÓNG LÚC 14h VN dù lãi hay lỗ — TP chỉ là mức chặn trên, ít khi chạm. Backtest 01/2025–12/2026: 278 lệnh, +0,10R/lệnh, t 2,18, sụt tối đa −12,8R. Chạy demo trước.`,
      },
    });
    this.telegram.notifySetupCreated(userId, created).catch(() => {});
    return created;
  }

  // ---- Nhật ký forward test: mỗi ngày giao dịch lúc ≥ 06:30 UTC (13:30 giờ VN) lưu 1 bản chụp ----
  private lastLogDate: string | null = null;

  private async forwardLogTick() {
    const now = new Date();
    const wd = now.getUTCDay();
    const today = now.toISOString().slice(0, 10);
    if (wd === 0 || wd === 6) return; // cuối tuần thị trường đóng
    if (now.getUTCHours() * 60 + now.getUTCMinutes() < 6 * 60 + 30) return;
    if (this.lastLogDate === today) return; // RAM: không chạm DB khi đã ghi hôm nay
    const users = await this.prisma.user.findMany({ select: { id: true } });
    for (const u of users) {
      try {
        const t = await this.thesis(u.id, 'XAUUSD');
        await this.prisma.thesisLog.upsert({
          where: { userId_symbol_tradeDate: { userId: u.id, symbol: 'XAUUSD', tradeDate: today } },
          create: {
            userId: u.id, symbol: 'XAUUSD', tradeDate: today, price: t.price, dir: t.dir, score: t.score, grade: t.grade,
            standAside: t.mustStandAside, invalidation: t.plan?.invalidation ?? null, target: t.plan?.target ?? null,
            factors: t.factors.map((f) => ({ key: f.key, state: f.state, score: f.score })) as any,
          },
          update: {}, // đã có bản chụp hôm nay → giữ nguyên (không ghi đè bằng dữ liệu muộn hơn)
        });
      } catch (e) {
        this.logger.warn(`Nhật ký luận điểm (${u.id}): ${(e as Error).message}`);
      }
    }
    await this.resolveThesisLogs().catch((e) => this.logger.warn(`Chấm nhật ký: ${e?.message ?? e}`));
    this.lastLogDate = today;
    this.logger.log(`Đã ghi nhật ký luận điểm ngày ${today} cho ${users.length} người dùng`);
  }

  /** Chấm các bản chụp đủ 1/3/5 ngày giao dịch bằng nến H1 (500 nến ≈ 3 tuần, đủ cho 5 ngày) */
  private async resolveThesisLogs() {
    const pending = await this.prisma.thesisLog.findMany({ where: { resolvedAt: null }, take: 200 });
    if (!pending.length) return;
    const h1 = await this.market.candles('XAUUSD', '1h');
    for (const l of pending) {
      const T = Math.floor(l.createdAt.getTime() / 1000);
      const ev = evaluateOutcome(h1, T, l.price, (l.dir as any) ?? null, l.invalidation, l.target);
      await this.prisma.thesisLog.update({
        where: { id: l.id },
        data: { ret1: ev.ret1, ret3: ev.ret3, ret5: ev.ret5, outcome: ev.outcome, resolvedAt: ev.complete ? new Date() : null },
      });
    }
  }

  async thesisLog(userId: string) {
    const logs = await this.prisma.thesisLog.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 120 });
    const done = logs.filter((l) => l.ret5 != null);
    const grades = ['MẠNH', 'TRUNG BÌNH', 'KHÔNG CÓ LUẬN ĐIỂM'];
    const byGrade = Object.fromEntries(grades.map((g) => [g, aggregate(done.filter((l) => l.grade === g && !l.standAside) as any)]));
    const traded = aggregate(done.filter((l) => l.grade !== 'KHÔNG CÓ LUẬN ĐIỂM' && !l.standAside) as any);
    return { logs: logs.slice(0, 40), total: logs.length, resolved: done.length, byGrade, traded };
  }

  /** Setup theo luận điểm: chỉ tạo khi luận điểm hợp lệ VÀ đã có sweep đủ 3 điều kiện + CHoCH/BOS cùng chiều.
   *  Entry = giữa vùng hồi (mức bị quét ↔ điểm phá cấu trúc), SL = mức vô hiệu, TP = thanh khoản đối diện. */
  async createThesisSetup(userId: string, symbolRaw = 'XAUUSD') {
    const symbol = symbolRaw.toUpperCase();
    const t = await this.thesis(userId, symbol);
    const want: 'BUY' | 'SELL' | null = t.dir === 'BULL' ? 'BUY' : t.dir === 'BEAR' ? 'SELL' : null;
    const gate = thesisGate(t, want);
    if (gate || !want) return { noTrade: true, reason: gate ?? 'Không có luận điểm.' };
    const sw = t.sweep;
    const swOk = !!sw && sw.closeBack && !!sw.confirm && ((want === 'BUY' && sw.side === 'SSL') || (want === 'SELL' && sw.side === 'BSL'))
      && Date.now() / 1000 - sw.sweepTime < 48 * 3600;
    if (!swOk) return { noTrade: true, reason: `Luận điểm ${t.dirLabel.toLowerCase()} nhưng chưa có cú quét ${want === 'BUY' ? 'SSL' : 'BSL'} + CHoCH/BOS xác nhận — chờ: ${t.plan?.watchZone ?? ''}` };
    if (!t.plan || t.plan.invalidation == null || t.plan.target == null) return { noTrade: true, reason: 'Chưa xác định được mức vô hiệu hoặc mục tiêu.' };

    // Không tạo lại cho cùng một cú quét
    const tag = `[sweep:${sw!.sweepTime}]`;
    const dup = await this.prisma.aiSetup.findFirst({ where: { userId, symbol, source: 'THESIS', reasoning: { contains: tag } } });
    if (dup) return { noTrade: true, reason: 'Đã tạo setup cho cú quét này rồi.' };

    const lo = Math.min(sw!.level, sw!.confirm!.price), hi = Math.max(sw!.level, sw!.confirm!.price);
    const entry = +((lo + hi) / 2).toFixed(2);
    const sl = t.plan.invalidation, tp = t.plan.target;
    const risk = Math.abs(entry - sl), reward = Math.abs(tp - entry);
    const sideOk = want === 'BUY' ? sl < entry && tp > entry : sl > entry && tp < entry;
    if (!sideOk || risk <= 0) return { noTrade: true, reason: 'Giá đã chạy qua vùng vào lệnh — bỏ qua, không đuổi giá.' };
    const rr = +(reward / risk).toFixed(2);
    if (rr < 1) return { noTrade: true, reason: `R:R chỉ 1:${rr} (< 1:1) — không đáng vào.` };

    // Khối lượng gợi ý theo % rủi ro của luận điểm (1 lot vàng = 100 oz)
    const acc = await this.prisma.mt5Account.findMany({ where: { userId } }).then((a) => a.find((x) => x.isDefault) ?? a[0] ?? null).catch(() => null);
    const bal = acc?.balance && acc.balance > 0 ? acc.balance : null;
    const riskPct = t.plan.riskPct;
    let lotTxt = 'Khai báo số dư MT5 để app tính lot.';
    if (bal) {
      const rawLot = Math.floor(((bal * riskPct) / 100 / (risk * 100)) * 100) / 100;
      const lot = rawLot < 0.01 ? 0.01 : rawLot;
      const loss = +(lot * risk * 100).toFixed(2);
      lotTxt = rawLot < 0.01
        ? `Lot tối thiểu 0.01 vẫn mất ${loss}$ (${((loss / bal) * 100).toFixed(1)}% số dư) — vượt mức rủi ro ${riskPct}%, nên bỏ qua.`
        : `Gợi ý ${lot} lot (rủi ro ${riskPct}% = mất ${loss}$ nếu chạm SL).`;
    }
    const why = t.factors.filter((f) => f.score !== 0).map((f) => `${f.name} ${f.score > 0 ? '+' : ''}${f.score}`).join('; ');
    const reasoning =
      `${tag} Luận điểm ${t.dirLabel.toLowerCase()} — ${t.score > 0 ? '+' : ''}${t.score} điểm (${t.grade.toLowerCase()}). ` +
      `Đã quét ${sw!.side} ${sw!.level} rồi ${sw!.confirm!.type} ${sw!.confirm!.tf} tại ${sw!.confirm!.price}. ` +
      `Vào lệnh khi giá hồi về ${lo}–${hi} (entry ${entry}), không đuổi giá. SL ${sl} = mức chứng minh luận điểm sai; TP ${tp} = thanh khoản đối diện. ` +
      `${lotTxt} Yếu tố: ${why}. Setup tự huỷ nếu 24 giờ không khớp.`;

    this.invalidateOpen();
    const created = await this.prisma.aiSetup.create({
      data: { userId, symbol, direction: want, entry, sl, tp, rr, reasoning: reasoning.slice(0, 2000), source: 'THESIS' },
    });
    this.telegram.notifySetupCreated(userId, created).catch(() => {});
    return created;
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

  async chat(userId: string, messages: ChatMessage[]) {
    const lastUser = [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
    const symbol = this.detectSymbol(lastUser);

    const [facts, user, thesis] = await Promise.all([
      this.computeFacts(userId, symbol, lastUser),
      this.buildUserContext(userId),
      this.thesis(userId, symbol).catch((e) => { this.logger.warn(`thesis lỗi: ${e?.message ?? e}`); return null; }),
    ]);
    const factsText = factsToText(facts) + (thesis ? `\n\n${thesisToText(thesis)}` : '');
    const extra = thesis ? thesisNumbers(thesis) : { prices: [], lots: [] };

    // Lịch sử: chỉ giữ câu hỏi/đáp gần đây (bỏ con số cũ khỏi trả lời trước để AI không lặp lại giá cũ)
    const history = messages.slice(-7, -1).map((m) => ({
      role: m.role,
      content: m.role === 'assistant' ? m.content.slice(0, 600) : m.content,
    }));
    const finalUser = {
      role: 'user' as const,
      content: `${factsText}\n\n${user}\n\n---\nCâu hỏi: ${lastUser}`,
    };

    const call = async (extra: { role: 'user' | 'assistant'; content: string }[] = []) => {
      try {
        return await llmChat([{ role: 'system', content: STRICT_PROMPT }, ...history, finalUser, ...extra], { temperature: 0.1 });
      } catch (e) {
        const msg = e instanceof LlmError ? e.message : String(e);
        this.logger.error(`AI chat lỗi: ${msg}`);
        throw new ServiceUnavailableException(`Không gọi được AI: ${msg}`);
      }
    };

    // Vòng 1: viết; nếu bộ soát bắt lỗi → vòng 2: yêu cầu sửa đúng các lỗi đó
    let r = await call();
    let issues = validateReply(r.content, facts, lastUser, extra);
    let attempts = 1;
    if (issues.length) {
      attempts = 2;
      const r2 = await call([
        { role: 'assistant', content: r.content },
        {
          role: 'user',
          content:
            `Bộ kiểm tra số liệu phát hiện lỗi trong câu trả lời trên:\n- ${issues.join('\n- ')}\n\n` +
            `Viết lại TOÀN BỘ câu trả lời, chỉ dùng đúng con số có trong FACTS (chép nguyên văn, kể cả số pips). Không tự tính thêm, không dùng LaTeX.`,
        },
      ]);
      const issues2 = validateReply(r2.content, facts, lastUser, extra);
      if (issues2.length <= issues.length) { r = r2; issues = issues2; }
    }
    if (issues.length) this.logger.warn(`AI trả lời còn ${issues.length} số không khớp: ${issues.join(' | ')}`);

    return { reply: r.content, symbol, facts, thesis, model: r.model, verified: issues.length === 0, issues, attempts };
  }

  // ================= GĐ5: AI phân tích nhật ký =================

  private async callLlm(messages: { role: string; content: string }[], temperature = 0.3): Promise<string | null> {
    try {
      const r = await llmChat(messages as LlmMessage[], { temperature });
      return r.content;
    } catch (e) {
      this.logger.warn(`callLlm lỗi: ${e instanceof Error ? e.message : e}`);
      return null;
    }
  }

  async journalInsights(userId: string) {
    const entries = await this.prisma.journalEntry.findMany({
      where: { userId, result: { not: 'OPEN' } },
      orderBy: { openedAt: 'desc' },
      take: 200,
    });
    if (entries.length < 5) {
      return {
        enough: false,
        message: `Cần ít nhất 5 lệnh đã đóng để phân tích (hiện có ${entries.length}). Hãy ghi thêm nhật ký!`,
        stats: null, findings: [], aiSummary: null,
      };
    }

    type Agg = { trades: number; wins: number; pnl: number };
    const bump = (m: Map<string, Agg>, key: string, e: (typeof entries)[number]) => {
      const a = m.get(key) ?? { trades: 0, wins: 0, pnl: 0 };
      a.trades++; if (e.result === 'WIN') a.wins++; a.pnl += e.pnl ?? 0;
      m.set(key, a);
    };
    const sessionOf = (d: Date) => {
      const h = d.getUTCHours();
      if (h < 7) return 'Phiên Á';
      if (h < 13) return 'Phiên London';
      if (h < 21) return 'Phiên New York';
      return 'Ngoài phiên';
    };
    const weekdays = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];

    const bySession = new Map<string, Agg>();
    const bySymbol = new Map<string, Agg>();
    const byDirection = new Map<string, Agg>();
    const byEmotion = new Map<string, Agg>();
    const byWeekday = new Map<string, Agg>();
    for (const e of entries) {
      const d = new Date(e.openedAt);
      bump(bySession, sessionOf(d), e);
      bump(bySymbol, e.symbol, e);
      bump(byDirection, e.direction, e);
      if (e.emotion?.trim()) bump(byEmotion, e.emotion.trim().toLowerCase(), e);
      bump(byWeekday, weekdays[d.getUTCDay()], e);
    }
    const toRows = (m: Map<string, Agg>) =>
      [...m.entries()]
        .map(([key, a]) => ({ key, trades: a.trades, winRate: +((a.wins / a.trades) * 100).toFixed(0), pnl: +a.pnl.toFixed(2) }))
        .sort((x, y) => y.trades - x.trades);
    const stats = {
      total: entries.length,
      bySession: toRows(bySession),
      bySymbol: toRows(bySymbol),
      byDirection: toRows(byDirection),
      byEmotion: toRows(byEmotion),
      byWeekday: toRows(byWeekday),
    };

    // Findings dựa trên luật — luôn đúng với số liệu, không phụ thuộc AI
    const findings: string[] = [];
    const worst = (rows: { key: string; trades: number; winRate: number }[], min = 3) =>
      rows.filter((r) => r.trades >= min).sort((a, b) => a.winRate - b.winRate)[0];
    const best = (rows: { key: string; trades: number; winRate: number }[], min = 3) =>
      rows.filter((r) => r.trades >= min).sort((a, b) => b.winRate - a.winRate)[0];

    const ws = worst(stats.bySession);
    if (ws && ws.winRate < 45) findings.push(`Bạn thường thua khi giao dịch trong ${ws.key} (win rate ${ws.winRate}% trên ${ws.trades} lệnh).`);
    const bs = best(stats.bySession);
    if (bs && bs.winRate >= 55 && bs.key !== ws?.key) findings.push(`${bs.key} là khung giờ tốt nhất của bạn (win rate ${bs.winRate}% trên ${bs.trades} lệnh).`);
    const buy = stats.byDirection.find((r) => r.key === 'BUY');
    const sell = stats.byDirection.find((r) => r.key === 'SELL');
    if (buy && sell && buy.trades >= 3 && sell.trades >= 3 && Math.abs(buy.winRate - sell.winRate) >= 20) {
      const [good, bad] = buy.winRate > sell.winRate ? [buy, sell] : [sell, buy];
      findings.push(`Lệnh ${good.key} của bạn tốt hơn hẳn ${bad.key} (${good.winRate}% so với ${bad.winRate}%).`);
    }
    const we = worst(stats.byEmotion, 2);
    if (we && we.winRate < 40) findings.push(`Khi cảm xúc là "${we.key}", bạn thua nhiều bất thường (win rate ${we.winRate}% trên ${we.trades} lệnh).`);
    const wd = worst(stats.byWeekday);
    if (wd && wd.winRate < 40) findings.push(`${wd.key} là ngày tệ nhất của bạn (win rate ${wd.winRate}% trên ${wd.trades} lệnh).`);
    const wsym = worst(stats.bySymbol);
    if (wsym && wsym.winRate < 40) findings.push(`Cân nhắc tránh ${wsym.key}: win rate chỉ ${wsym.winRate}% trên ${wsym.trades} lệnh.`);
    const mistakes = entries.map((e) => e.mistakes?.trim()).filter(Boolean) as string[];
    if (mistakes.length >= 3) {
      const freq = new Map<string, number>();
      mistakes.forEach((m) => freq.set(m.toLowerCase(), (freq.get(m.toLowerCase()) ?? 0) + 1));
      const top = [...freq.entries()].sort((a, b) => b[1] - a[1])[0];
      if (top[1] >= 2) findings.push(`Lỗi lặp lại nhiều nhất: "${top[0]}" (${top[1]} lần).`);
    }
    if (!findings.length) findings.push('Chưa thấy điểm yếu rõ rệt nào — hãy tiếp tục ghi chép đầy đủ cảm xúc và lỗi để phân tích sâu hơn.');

    // AI viết tổng kết từ số liệu (nếu AI khả dụng)
    const aiSummary = await this.callLlm([
      {
        role: 'system',
        content: 'Bạn là huấn luyện viên giao dịch nói tiếng Việt. Dựa HOÀN TOÀN vào số liệu được cung cấp, viết 3-4 câu nhận xét thẳng thắn, cụ thể và 1 lời khuyên hành động. Không bịa số liệu. Không dùng markdown.',
      },
      {
        role: 'user',
        content:
          `Thống kê ${stats.total} lệnh đã đóng của tôi:\n` +
          `Theo phiên: ${stats.bySession.map((r) => `${r.key}: ${r.winRate}% win/${r.trades} lệnh/PnL ${r.pnl}$`).join(' | ')}\n` +
          `Theo chiều: ${stats.byDirection.map((r) => `${r.key}: ${r.winRate}%/${r.trades} lệnh`).join(' | ')}\n` +
          `Theo cảm xúc: ${stats.byEmotion.map((r) => `${r.key}: ${r.winRate}%/${r.trades}`).join(' | ') || 'không ghi'}\n` +
          `Theo thứ: ${stats.byWeekday.map((r) => `${r.key}: ${r.winRate}%/${r.trades}`).join(' | ')}\n` +
          `Phát hiện chính: ${findings.join(' ')}`,
      },
    ]);

    return { enough: true, message: null, stats, findings, aiSummary };
  }

  // ================= Setup lệnh: entry/SL/TP + theo dõi kết quả =================

  async createSetup(
    userId: string,
    symbolRaw: string,
    wantDirection: 'AUTO' | 'BUY' | 'SELL' = 'AUTO',
    method: 'SMC' | 'SK' | 'ICT' = 'SMC',
  ) {
    const symbol = symbolRaw.toUpperCase();
    // Ghi chú quan trọng: Yahoo Finance đã bỏ ticker "XAUUSD=X" (trả 404 thẳng, không phải trễ) nên
    // nến M15/H1 của vàng LUÔN rơi về futures GC=F. Không thể coi đây là lỗi tạm thời để chờ — phải
    // chấp nhận GC=F (đã bù basis bằng offM bên dưới) làm nguồn cho việc TẠO setup (rủi ro sai lệch
    // nhỏ trong cửa sổ phân tích ngắn hạn, đã có divergePct chặn khi lệch quá 0.5%). Việc THEO DÕI
    // setup đã tạo (checkOpenSetups) thì KHÔNG dùng futures nữa — dùng giá spot thật Swissquote real-
    // time — vì đó mới là chỗ đã từng báo sai WIN do basis trôi theo thời gian trong cả cửa sổ dài.
    const [h1Res, h1c, spotQ, market] = await Promise.all([
      // 2400 nến M15 (~25 ngày) thay vì 500 (~5 ngày): cả ba phương pháp giờ đều cần dựng khung H4
      // (gộp 16 nến) và Daily (gộp 96 nến) để xác định xu hướng — 500 nến chỉ ra ~5 nến Daily, quá
      // ít để đọc cấu trúc. Dùng đúng độ sâu mà Backtest dùng để hai bên cho cùng kết quả.
      this.market.deepCandles(symbol, '15m', 2400)
        .then((data) => ({ data, ticker: 'TWELVEDATA' as string | null }))
        .catch(() => ({ data: [] as Candle[], ticker: null as string | null })),
      this.market.candles(symbol, '1h').catch(() => [] as Candle[]),
      this.market.quote(symbol).catch(() => null),
      this.buildMarketContext(symbol, '15m'),
    ]);
    const h1 = h1Res.data;
    const spot = spotQ?.price ?? market.price;
    if (spot == null || h1.length < 60) {
      throw new ServiceUnavailableException(`Không đủ dữ liệu thị trường cho ${symbol}.`);
    }

    // EMA H1 — chỉ dùng làm dự phòng khi H1 chưa đủ dữ liệu để xác định cấu trúc (BOS/CHOCH)
    const h1Closes = h1c.map((c) => c.close);
    const h1e20 = ema(h1Closes, 20);
    const h1e50 = ema(h1Closes, 50);

    // Nến lệch giá thật → EMA/RSI/SMC đang tính trên dữ liệu sai, tuyệt đối không ra tín hiệu
    const lastClose = h1[h1.length - 1].close;
    const divergePct = Math.abs(lastClose - spot) / spot * 100;
    if (divergePct > 0.5) {
      return {
        noTrade: true,
        reason: `Dữ liệu nến đang trễ/lệch ${divergePct.toFixed(2)}% so với giá thật (nến M15: ${lastClose.toFixed(2)}, spot: ${spot}) — không tạo setup để tránh tín hiệu sai hàng loạt. Thử lại sau vài phút.`,
      };
    }

    // Bù basis nếu nến là futures (GC=F, trường hợp thường trực vì XAUUSD=X đã 404 trên Yahoo) —
    // quy toàn bộ mức giá SMC/Fibonacci bên dưới về hệ giá spot thật tại thời điểm hiện tại
    const offM = spot - lastClose;
    const aRef = atr(h1) ?? spot * 0.005;
    // Khoảng cách Stop Loss TỐI THIỂU: 1.5×ATR(M15) hoặc 0.1% giá — lấy giá trị lớn hơn. SL sát hơn
    // mức này nằm trong biên độ nhiễu thường ngày và sẽ bị quét gần như chắc chắn (xem enforceMinStop).
    const minSlDist = Math.max(aRef * 1.5, spot * 0.001);
    const m15Swings = detectSwings(h1);

    // Xu hướng H1: ưu tiên BOS/CHOCH gần nhất (phản ứng ngay khi cấu trúc bị phá — không trễ
    // như EMA); chỉ dùng EMA khi H1 chưa có sự kiện cấu trúc nào để dựa vào.
    const h1Swings = detectSwings(h1c);
    const h1Structure = detectStructure(h1c, h1Swings);
    const lastH1Event = h1Structure[h1Structure.length - 1] ?? null;
    const h1Trend: 'TĂNG' | 'GIẢM' | null = lastH1Event
      ? (lastH1Event.direction === 'bull' ? 'TĂNG' : 'GIẢM')
      : (h1e20 != null && h1e50 != null ? (h1e20 >= h1e50 ? 'TĂNG' : 'GIẢM') : null);

    // Ghi rõ sự kiện BOS/CHOCH xảy ra CÁCH ĐÂY BAO LÂU — tránh dùng chữ "vừa" cho một sự kiện
    // thực ra đã xảy ra nhiều giờ/ngày trước (chỉ là sự kiện gần nhất tìm được trong dữ liệu).
    const eventAgeH = lastH1Event ? (Date.now() / 1000 - lastH1Event.time) / 3600 : null;
    const eventAgeText = eventAgeH == null ? '' : eventAgeH < 1.5 ? 'vừa mới' : `cách đây khoảng ${Math.round(eventAgeH)} giờ`;

    // ============ Thuật toán quyết định số liệu — MỘT nguồn sự thật duy nhất ============
    // Trước đây để AI tự "nghĩ" cả entry/SL/TP bằng văn xuôi JSON: model yếu hay liệt kê nhiều
    // vùng thanh khoản rồi đổi ý giữa chừng (chain-of-thought rò rỉ vào câu trả lời), dẫn tới lời
    // giải thích không khớp con số hiển thị, và có lúc chọn nhầm TP không phải vùng gần nhất.
    // Sửa tận gốc: thuật toán tất định chọn số liệu (SMC hoặc SK System tùy `method`), AI chỉ được
    // giao NHIỆM VỤ DUY NHẤT là viết lại lý do bằng lời cho các con số đã chốt — không được đổi số.
    if (!h1Trend && wantDirection === 'AUTO') {
      return {
        noTrade: true,
        reason: 'Chưa xác định được xu hướng H1 (thiếu dữ liệu cấu trúc lẫn EMA) — đứng ngoài chờ dữ liệu rõ ràng hơn.',
      };
    }
    // AUTO: đi theo đúng xu hướng H1 (an toàn nhất, đã là mặc định từ trước). Nếu người dùng chủ
    // động chọn BUY hoặc SELL, cho phép tạo cả lệnh ngược xu hướng — nhưng phải cảnh báo rõ ràng
    // trong lý do, không được ngầm coi đó là lệnh thuận xu hướng.
    const bull = wantDirection === 'AUTO' ? h1Trend === 'TĂNG' : wantDirection === 'BUY';
    const counterTrend = wantDirection !== 'AUTO' && h1Trend != null &&
      ((wantDirection === 'BUY' && h1Trend === 'GIẢM') || (wantDirection === 'SELL' && h1Trend === 'TĂNG'));
    const direction: 'BUY' | 'SELL' = bull ? 'BUY' : 'SELL';
    const trendClause = h1Trend
      ? (lastH1Event ? `${eventAgeText} có ${lastH1Event.type} xác nhận xu hướng ${h1Trend.toLowerCase()}` : `theo EMA đang ${h1Trend.toLowerCase()}`)
      : 'chưa xác định rõ ràng (thiếu cả cấu trúc BOS/CHOCH lẫn EMA), thực hiện theo hướng bạn tự chọn';
    const warnClause = counterTrend
      ? ` ⚠️ Đây là lệnh NGƯỢC xu hướng H1 hiện tại (đang ${h1Trend?.toLowerCase()}) theo lựa chọn thủ công của bạn — rủi ro cao hơn lệnh thuận xu hướng, chỉ nên vào khi có tín hiệu đảo chiều mạnh và quản lý vốn chặt chẽ.`
      : '';

    let entry: number, sl: number, tp: number, rr: number;
    let templateReason: string, aiSystemMsg: string, aiUserMsg: string, sourceTag: string;

    if (method === 'SK') {
      // ============ SK System — Golden Pocket 0.705-0.786 + bắt buộc XÁC NHẬN ============
      // Dùng LẠI ĐÚNG hàm đã chạy backtest (decideLiveSetup) — không giữ công thức riêng, để bản
      // chạy thật và bản đo lường không bao giờ lệch nhau.
      const skRaw = decideLiveSetup(h1, 'SK');
      if (!skRaw) {
        return {
          noTrade: true,
          reason:
            'Chưa đủ điều kiện SK System: cần đủ chuỗi (1) xu hướng H4 và H1 CÙNG chiều, ' +
            '(2) có một Impulse 0→A đủ mạnh (tối thiểu 2×ATR), ' +
            '(3) giá đã hồi vào vùng Golden Pocket 0.705-0.786 mà chưa phá điểm 0, ' +
            '(4) đã có XÁC NHẬN sau khi chạm Golden Pocket — nến từ chối mạnh hoặc phá cấu trúc ngắn hạn ' +
            '(chỉ chạm vùng thôi thì CHƯA đủ, đó mới là vị trí chứ chưa phải tín hiệu), ' +
            'và (5) có mục tiêu đạt RR tối thiểu 1:2. Đứng ngoài chờ setup đủ điều kiện.',
        };
      }
      if (skRaw.direction !== direction) {
        return {
          noTrade: true,
          reason: `Bạn chọn ${direction} nhưng sóng SK System hiện tại chỉ cho tín hiệu ${skRaw.direction} (theo xu hướng H4+H1). Không tạo setup ngược xu hướng.`,
        };
      }
      entry = skRaw.entry + offM;
      sl = skRaw.sl + offM;
      tp = skRaw.tp + offM;
      rr = skRaw.rr;

      templateReason =
        `Xu hướng H4 và H1 cùng ${skRaw.direction === 'BUY' ? 'tăng' : 'giảm'}. ` +
        `Đã xác định một Impulse (sóng 0→A) đủ mạnh, giá hồi về vùng Golden Pocket 0.705-0.786 của sóng đó. ` +
        `Quan trọng: KHÔNG vào lệnh chỉ vì giá chạm vùng — đã chờ tín hiệu xác nhận (nến từ chối mạnh hoặc phá cấu trúc ngắn hạn theo hướng xu hướng) rồi mới vào tại ${entry.toFixed(2)}. ` +
        `Stop Loss ${sl.toFixed(2)} đặt ngoài điểm 0 (gốc sóng), không nằm trong Golden Pocket vì đó là nơi giá hay quét thêm một nhịp. ` +
        `Take Profit ${tp.toFixed(2)} theo thang đỉnh A / Fibonacci Extension, đạt tỷ lệ Risk:Reward 1:${rr} (yêu cầu tối thiểu 1:2).` + warnClause;

      aiSystemMsg =
        'Bạn là chuyên gia phân tích Fibonacci (SK System) viết tiếng Việt. Nhiệm vụ DUY NHẤT: diễn giải lại một quyết định giao dịch ĐÃ CÓ SẴN ' +
        'thành 2-3 câu văn mạch lạc. TUYỆT ĐỐI không đề xuất số liệu khác, không liệt kê nhiều phương án, không đổi entry/SL/TP đã cho.';
      aiUserMsg =
        `Setup SK System đã được thuật toán chốt — các con số là CUỐI CÙNG, không được đổi:\n` +
        `- Hướng: ${direction}\n- Entry: ${entry.toFixed(2)} (vào sau khi có xác nhận tại Golden Pocket 0.705-0.786)\n` +
        `- Stop Loss: ${sl.toFixed(2)} (ngoài điểm 0 — gốc sóng Impulse)\n- Take Profit: ${tp.toFixed(2)} (đỉnh A hoặc Fibonacci Extension)\n- RR: 1:${rr}\n` +
        `- Chuỗi xác nhận: H4+H1 cùng chiều → Impulse mạnh → hồi về Golden Pocket → có tín hiệu xác nhận\n` +
        (counterTrend ? `- LƯU Ý BẮT BUỘC: nêu rõ đây là lệnh ngược xu hướng, rủi ro cao hơn.\n` : '') +
        `\nViết 2-3 câu tiếng Việt giải thích NGẮN GỌN. Không liệt kê phương án khác, không đổi số.`;
      sourceTag = 'SK';
    } else if (method === 'ICT') {
      // ============ ICT: quét thanh khoản + Killzone + Premium/Discount ============
      // Dùng LẠI ĐÚNG hàm đã chạy backtest (decideIctSetup) thay vì viết lại — để logic chạy thật và
      // logic được đo lường không bao giờ lệch nhau. Đây là bài học rút ra từ chính dự án này: trước
      // đây Backtest và Setup lệnh dùng hai bộ công thức khác nhau nên mọi con số backtest đều vô nghĩa.
      const ictDiag = diagnoseIct(h1);
      const ictRaw = ictDiag.setup;
      if (!ictRaw) {
        // Báo rõ BỊ CHẶN Ở BƯỚC NÀO thay vì liệt kê chung chung — để phân biệt "thuật toán đang lọc
        // đúng" với "thuật toán hỏng, không bao giờ chạy tới cuối".
        return {
          noTrade: true,
          reason: `Chưa đủ điều kiện ICT — dừng ở bước: ${ictDiag.step}.`,
        };
      }
      // ICT tự xác định hướng từ xu hướng H1 + vị trí Premium/Discount, không nhận hướng ép từ ngoài.
      // Nếu người dùng chọn tay ngược lại thì phải từ chối, không được ghi setup với hướng sai lệch.
      if (ictRaw.direction !== direction) {
        return {
          noTrade: true,
          reason: `Bạn chọn ${direction} nhưng cấu trúc ICT hiện tại chỉ cho tín hiệu ${ictRaw.direction} (theo xu hướng H1 và vị trí Premium/Discount). Không tạo setup ngược tín hiệu.`,
        };
      }
      // Quy các mức về hệ giá spot hiện tại (giống các nhánh khác)
      entry = ictRaw.entry + offM;
      sl = ictRaw.sl + offM;
      tp = ictRaw.tp + offM;
      rr = ictRaw.rr;
      const ictDir = ictRaw.direction;

      templateReason =
        `⚠️ LƯU Ý: phương pháp ICT đã được viết lại hoàn toàn theo quy trình 8 bước và CHƯA ĐƯỢC KIỂM CHỨNG bằng backtest. ` +
        `Chưa có bằng chứng nào cho thấy nó có lợi thế — hãy chạy Backtest trước khi tin dùng bằng tiền thật. ` +
        `Cấu trúc H1 ${trendClause}. ` +
        `Giá vừa quét thủng mốc thanh khoản cũ rồi đóng cửa ngược lại (stop hunt) trong Killzone, và đang ở nửa ${ictDir === 'BUY' ? 'Discount (dưới trung điểm)' : 'Premium (trên trung điểm)'} của dealing range. ` +
        `Chờ giá hồi về mốc OTE 0.705 tại ${entry.toFixed(2)} để vào ${ictDir}. ` +
        `Stop Loss ngoài điểm quét tại ${sl.toFixed(2)} (nới tối thiểu 1.5×ATR). ` +
        `Take Profit tại vùng thanh khoản đối diện ${tp.toFixed(2)}, tỷ lệ Risk:Reward 1:${rr}.` + warnClause;

      aiSystemMsg =
        'Bạn là chuyên gia phân tích ICT viết tiếng Việt. Nhiệm vụ DUY NHẤT: diễn giải lại một quyết định giao dịch ĐÃ CÓ SẴN thành 2-3 câu. ' +
        'BẮT BUỘC nêu rõ ngay câu đầu rằng phương pháp ICT này CHƯA được kiểm chứng bằng backtest, chỉ mang tính tham khảo. ' +
        'TUYỆT ĐỐI không đề xuất số liệu khác, không đổi entry/SL/TP đã cho.';
      aiUserMsg =
        `Setup đã được thuật toán ICT chốt — các con số là CUỐI CÙNG, không được đổi:\n` +
        `- Hướng: ${ictDir}\n- Entry: ${entry.toFixed(2)} (OTE 0.705 sau cú quét thanh khoản)\n` +
        `- Stop Loss: ${sl.toFixed(2)} (ngoài điểm quét)\n- Take Profit: ${tp.toFixed(2)} (vùng thanh khoản đối diện)\n- RR: 1:${rr}\n` +
        `- Xu hướng H1: ${h1Trend ?? 'chưa xác định rõ'}\n` +
        `- BẮT BUỘC: nêu rõ phương pháp ICT này đã được backtest và cho kết quả LỖ, chỉ nên dùng để tham khảo.\n` +
        `\nViết 2-3 câu tiếng Việt ngắn gọn. Không liệt kê phương án khác, không đổi số.`;
      sourceTag = 'ICT';
    } else {
      // ============ SMC "Setup A+": Sweep → CHOCH → Order Block + FVG hợp lưu ============
      // Dùng LẠI ĐÚNG hàm đã chạy backtest (decideLiveSetup) thay vì công thức riêng — nếu không,
      // Backtest và Setup lệnh lại chạy hai bộ luật khác nhau và mọi con số đo được đều vô nghĩa.
      const smcDiag = diagnoseSmc(h1);
      const smcRaw = smcDiag.setup;
      if (!smcRaw) {
        // Báo rõ dừng ở bước nào, giống ICT — để phân biệt "đang lọc đúng" với "thuật toán hỏng".
        return { noTrade: true, reason: `Chưa đủ điều kiện Setup A+ — dừng ở bước: ${smcDiag.step}.` };
      }
      if (smcRaw.direction !== direction) {
        return {
          noTrade: true,
          reason: `Bạn chọn ${direction} nhưng cấu trúc H4 hiện tại chỉ cho phép ${smcRaw.direction} (theo quy tắc HH+HL / LL+LH). Không tạo setup ngược cấu trúc.`,
        };
      }
      entry = smcRaw.entry + offM;
      sl = smcRaw.sl + offM;
      tp = smcRaw.tp + offM;
      rr = smcRaw.rr;

      templateReason =
        `Cấu trúc H4 ${smcRaw.direction === 'BUY' ? 'tăng (HH + HL)' : 'giảm (LL + LH)'}. ` +
        `Giá đã quét thanh khoản (Equal Low/High, PDL/PDH hoặc swing cũ) rồi phá cấu trúc CHOCH, xác nhận đổi quyền kiểm soát. ` +
        `Điểm vào ${entry.toFixed(2)} đặt tại vùng Order Block và FVG chồng nhau — hợp lưu hai dấu vết của cùng cú đẩy. ` +
        `Stop Loss ${sl.toFixed(2)} đặt ngoài đáy/đỉnh cú quét (không đặt sát Order Block vì dễ bị quét lại). ` +
        `Take Profit ${tp.toFixed(2)} tại vùng thanh khoản đối diện theo cấu trúc, tỷ lệ Risk:Reward 1:${rr}.` + warnClause;

      aiSystemMsg =
        'Bạn là chuyên gia phân tích SMC/ICT viết tiếng Việt. Nhiệm vụ DUY NHẤT: diễn giải lại một quyết định giao dịch ĐÃ CÓ SẴN ' +
        'thành 2-3 câu văn mạch lạc. TUYỆT ĐỐI không đề xuất số liệu khác, không liệt kê nhiều phương án, không đổi entry/SL/TP đã cho.';
      aiUserMsg =
        `Setup A+ đã được thuật toán chốt — các con số là CUỐI CÙNG, không được đổi:\n` +
        `- Hướng: ${direction}\n- Entry: ${entry.toFixed(2)} (vùng Order Block + FVG chồng nhau)\n` +
        `- Stop Loss: ${sl.toFixed(2)} (ngoài đáy/đỉnh cú quét thanh khoản)\n- Take Profit: ${tp.toFixed(2)} (vùng thanh khoản đối diện)\n- RR: 1:${rr}\n` +
        `- Chuỗi xác nhận: cấu trúc H4 → quét thanh khoản → CHOCH → Order Block + FVG hợp lưu\n` +
        (counterTrend ? `- LƯU Ý BẮT BUỘC: nêu rõ đây là lệnh ngược xu hướng, rủi ro cao hơn.\n` : '') +
        `\nViết 2-3 câu tiếng Việt giải thích NGẮN GỌN. Không liệt kê phương án khác, không đổi số.`;
      sourceTag = 'SMC';
    }

    // Setup tự động của vàng phải đi CÙNG CHIỀU luận điểm (bảng điểm Bài 15). Luận điểm ≤ 0, bị buộc
    // đứng ngoài, hoặc ngược chiều → không tạo. Người dùng tự chọn BUY/SELL thì không chặn.
    if (wantDirection === 'AUTO' && symbol.startsWith('XAU')) {
      const t = await this.thesis(userId, symbol).catch(() => null);
      const gate = thesisGate(t, direction);
      if (gate) return { noTrade: true, reason: gate };
    }

    // AI chỉ được giao viết lại lời giải cho số liệu ĐÃ CHỐT — không được tạo hay đổi số mới
    const aiReason = await this.callLlm([
      { role: 'system', content: aiSystemMsg },
      { role: 'user', content: aiUserMsg },
    ], 0.2);

    const finalReasoning = (aiReason?.trim() || templateReason).slice(0, 1500);
    this.invalidateOpen();
    const created = await this.prisma.aiSetup.create({
      data: {
        userId, symbol, direction,
        entry: +entry.toFixed(4), sl: +sl.toFixed(4), tp: +tp.toFixed(4), rr,
        reasoning: `[Xu hướng H1: ${h1Trend ?? 'chưa xác định'} | nến lệch spot ${divergePct.toFixed(2)}%${counterTrend ? ' | ⚠️ NGƯỢC XU HƯỚNG (chọn thủ công)' : ''}] ${finalReasoning}`.slice(0, 2000),
        source: aiReason ? sourceTag : `${sourceTag}-ALGO`,
      },
    });
    this.telegram.notifySetupCreated(userId, created).catch(() => {});
    return created;
  }

  /** Quét giá từ lúc tạo setup: khớp entry → RUNNING, chạm SL → LOSS, chạm TP → WIN (SL ưu tiên, bảo thủ).
   *  Dùng chung cho cả đường tương tác (user tự mở app) lẫn vòng lặp nền báo Telegram (mọi user). */
  private async checkOpenSetups(where: Prisma.AiSetupWhereInput) {
    const open = await this.prisma.aiSetup.findMany({ where });
    await this.evaluateSetups(open);
  }

  /** Đối chiếu giá spot với entry/SL/TP của các setup; chỉ ghi DB khi trạng thái đổi. */
  private async evaluateSetups(open: any[]) {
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

  private async checkSetups(userId: string) {
    await this.checkOpenSetups({ userId, status: { in: ['PENDING', 'RUNNING'] } });
    this.invalidateOpen();
  }

  /** Quét toàn bộ setup đang mở của MỌI người dùng — dùng cho vòng lặp nền báo Telegram định kỳ.
   *  Dùng danh sách trong RAM: không có setup mở thì không chạm DB. */
  async checkAllOpenSetups() {
    const rows = await this.getOpenRows();
    if (!rows.length) return;
    await this.evaluateSetups([...rows]);
  }

  async listSetups(userId: string) {
    await this.checkSetups(userId).catch(() => {});
    return this.prisma.aiSetup.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 50 });
  }

  /** Xoá lịch sử setup — dùng khi thống kê cũ không còn đáng tin (VD sau khi sửa lỗi tính kết quả,
   *  hoặc sau khi đổi logic phương pháp nên số liệu cũ không so sánh được với số liệu mới).
   *  `keepOpen = true` giữ lại các lệnh đang chờ/đang chạy, chỉ xoá lệnh đã đóng. */
  async clearSetups(userId: string, keepOpen = false) {
    this.invalidateOpen();
    const res = await this.prisma.aiSetup.deleteMany({
      where: keepOpen
        ? { userId, status: { notIn: ['PENDING', 'RUNNING'] } }
        : { userId },
    });
    return { deleted: res.count };
  }

  async cancelSetup(userId: string, id: string) {
    this.invalidateOpen();
    const s = await this.prisma.aiSetup.findFirst({ where: { id, userId } });
    if (!s) throw new NotFoundException('Không tìm thấy setup');
    if (s.status !== 'PENDING' && s.status !== 'RUNNING') return s;
    return this.prisma.aiSetup.update({ where: { id }, data: { status: 'CANCELLED', closedAt: new Date() } });
  }

}
