import { ServiceUnavailableException } from '@nestjs/common';
// Dùng chung hàm với Backtest — bảo đảm logic chạy thật ĐÚNG BẰNG logic đã được đo lường
import { decideLiveSetup, diagnoseIct, diagnoseSmc } from '../backtest/live-setup.strategy';
import { MarketService } from '../market/market.service';
import { PrismaService } from '../prisma/prisma.service';
import { detectStructure, detectSwings } from '../smc/smc.engine';
import { TelegramService } from '../telegram/telegram.service';
import { Candle, ema } from './indicators';
import { ask } from './llm';
import type { MarketContext } from './market-context';
import { TESTED } from './tested';
import { ThesisDesk, thesisGate } from './thesis-desk';

/** Tạo setup lệnh. Entry, SL, TP do thuật toán chọn, AI chỉ viết lời giải thích. */
export class SetupMaker {
  constructor(
    private prisma: PrismaService, private market: MarketService, private telegram: TelegramService, private desk: ThesisDesk,
    private prices: MarketContext['prices'],
    /** Báo cho phần theo dõi biết danh sách setup đang mở đã đổi */
    private changed: () => void,
  ) {}

  async create(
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
    // setup đã tạo (setup-watch.ts) thì KHÔNG dùng futures nữa — dùng giá spot thật Swissquote real-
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
      this.prices(symbol, '15m'),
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

    // Xu hướng H1: ưu tiên BOS/CHOCH gần nhất (phản ứng ngay khi cấu trúc bị phá — không trễ
    // như EMA); chỉ dùng EMA khi H1 chưa có sự kiện cấu trúc nào để dựa vào.
    const h1Swings = detectSwings(h1c);
    const h1Structure = detectStructure(h1c, h1Swings);
    const lastH1Event = h1Structure[h1Structure.length - 1] ?? null;
    const h1Trend: 'TĂNG' | 'GIẢM' | null = lastH1Event
      ? (lastH1Event.direction === 'bull' ? 'TĂNG' : 'GIẢM')
      : (h1e20 != null && h1e50 != null ? (h1e20 >= h1e50 ? 'TĂNG' : 'GIẢM') : null);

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
          reason: `Bạn chọn ${direction} nhưng cấu trúc ICT hiện tại chỉ cho tín hiệu ${ictRaw.direction} (theo cấu trúc H4, nến ngày và vị trí trong vùng giá). Không tạo setup ngược tín hiệu.`,
        };
      }
      // Quy các mức về hệ giá spot hiện tại (giống các nhánh khác)
      entry = ictRaw.entry + offM;
      sl = ictRaw.sl + offM;
      tp = ictRaw.tp + offM;
      rr = ictRaw.rr;
      const ictDir = ictRaw.direction;

      templateReason =
        `Cấu trúc H4 ${ictDir === 'BUY' ? 'tăng' : 'giảm'} và nến ngày cùng chiều. ` +
        `Trong Killzone, giá vừa quét thủng mốc thanh khoản cũ rồi đóng cửa ngược lại, sau đó đẩy đủ mạnh để phá cấu trúc, và đang ở nửa ${ictDir === 'BUY' ? 'Discount (dưới trung điểm)' : 'Premium (trên trung điểm)'} của vùng giá. ` +
        `Chờ giá hồi về rìa Order Block sát FVG tại ${entry.toFixed(2)} để vào ${ictDir}. ` +
        `Stop Loss ngoài điểm quét tại ${sl.toFixed(2)} (nới tối thiểu 1.5×ATR). ` +
        `Take Profit tại vùng thanh khoản đối diện ${tp.toFixed(2)}, tỷ lệ Risk:Reward 1:${rr}.` + warnClause;

      aiSystemMsg =
        'Bạn là chuyên gia phân tích ICT viết tiếng Việt. Nhiệm vụ DUY NHẤT: diễn giải lại một quyết định giao dịch ĐÃ CÓ SẴN thành 2-3 câu. ' +
        'TUYỆT ĐỐI không đề xuất số liệu khác, không đổi entry/SL/TP đã cho.';
      aiUserMsg =
        `Setup đã được thuật toán ICT chốt — các con số là CUỐI CÙNG, không được đổi:\n` +
        `- Hướng: ${ictDir}\n- Entry: ${entry.toFixed(2)} (rìa Order Block sát FVG, sau cú quét thanh khoản)\n` +
        `- Stop Loss: ${sl.toFixed(2)} (ngoài điểm quét)\n- Take Profit: ${tp.toFixed(2)} (vùng thanh khoản đối diện)\n- RR: 1:${rr}\n` +
        `- Bối cảnh: cấu trúc H4 và nến ngày cùng chiều, trong Killzone\n` +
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
      const t = await this.desk.thesis(userId, symbol).catch(() => null);
      const gate = thesisGate(t, direction);
      if (gate) return { noTrade: true, reason: gate };
    }

    // AI chỉ được giao viết lại lời giải cho số liệu ĐÃ CHỐT — không được tạo hay đổi số mới
    const aiReason = await ask('setup', [
      { role: 'system', content: aiSystemMsg },
      { role: 'user', content: aiUserMsg },
    ], 0.2);

    // Câu kết quả kiểm định do code gắn vào, không nhờ AI viết, để lúc nào cũng có và luôn đúng số
    const finalReasoning = `${(aiReason?.trim() || templateReason).slice(0, 1500)} ⚠️ ${TESTED[method]}.`;
    this.changed();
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

  /** Setup theo luận điểm: chỉ tạo khi luận điểm hợp lệ VÀ đã có sweep đủ 3 điều kiện + CHoCH/BOS cùng chiều.
   *  Entry = giữa vùng hồi (mức bị quét ↔ điểm phá cấu trúc), SL = mức vô hiệu, TP = thanh khoản đối diện. */
  async createFromThesis(userId: string, symbolRaw = 'XAUUSD') {
    const symbol = symbolRaw.toUpperCase();
    const t = await this.desk.thesis(userId, symbol);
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

    this.changed();
    const created = await this.prisma.aiSetup.create({
      data: { userId, symbol, direction: want, entry, sl, tp, rr, reasoning: reasoning.slice(0, 2000), source: 'THESIS' },
    });
    this.telegram.notifySetupCreated(userId, created).catch(() => {});
    return created;
  }
}
