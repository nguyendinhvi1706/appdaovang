import { BadRequestException, Logger, ServiceUnavailableException } from '@nestjs/common';
import { DailyService } from '../daily/daily.service';
import { MacroService } from '../market/macro.service';
import { Mt5LiveService } from '../mt5-live/mt5-live.service';
import { factsToText, validateReply } from './analysis';
import { accountText, CHAT_PROMPT, checkClaims, checkSide, classify, dropScenarios, EVIDENCE_FULL, EVIDENCE_SHORT, followUps, lotsIn, newsText, numbersIn, todayText, Topic, wantsScenario } from './chat-context';
import { llmChat, LlmError, LlmMessage } from './llm';
import { detectSymbol, MarketContext } from './market-context';
import { thesisToText } from './thesis';
import { ThesisDesk, thesisNumbers } from './thesis-desk';

export type ChatMessage = { role: 'user' | 'assistant'; content: string };

/** Trả lời câu hỏi của người dùng bằng AI, có soát lại từng con số */
export class ChatDesk {
  private readonly logger = new Logger(ChatDesk.name);
  constructor(private context: MarketContext, private desk: ThesisDesk, private daily: DailyService, private macro: MacroService, private live: Mt5LiveService) {}

  /** Hỏi đáp: nhận chủ đề → lấy đúng dữ liệu cần → AI diễn giải → soát lại, sai thì bắt viết lại một lần */
  async chat(userId: string, input: ChatMessage[]) {
    // Chỉ nhận hai vai người dùng / trợ lý và cắt độ dài, để nội dung gửi lên không chen được chỉ dẫn hệ thống
    const messages = (Array.isArray(input) ? input : []).filter((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string')
      .map((m) => ({ role: m.role, content: m.content.slice(0, 1500) })).slice(-12);
    const asked = messages.filter((m) => m.role === 'user').map((m) => m.content);
    const lastUser = asked[asked.length - 1] ?? '';
    if (!lastUser.trim()) throw new BadRequestException('Chưa có câu hỏi');
    const symbol = detectSymbol(lastUser), gold = symbol === 'XAUUSD';
    const topics = classify(lastUser, asked[asked.length - 2]);
    const has = (...t: Topic[]) => t.some((x) => topics.includes(x));
    const quiet = <T>(p: Promise<T>, name: string) => p.catch((e) => { this.logger.warn(`${name}: ${e?.message ?? e}`); return null; });

    const needFacts = has('thitruong', 'lenh', 'lot'), needThesis = has('thitruong');
    const [facts, thesis, today, account, macro, bot] = await Promise.all([
      needFacts ? (has('thitruong') ? this.context.facts(userId, symbol, lastUser) : quiet(this.context.facts(userId, symbol, lastUser), 'facts')) : null,
      needThesis ? quiet(this.desk.thesis(userId, symbol), 'thesis') : null,
      gold ? quiet(this.daily.today(userId), 'daily') : null,
      has('taikhoan', 'lot') ? quiet(this.accountContext(userId), 'account') : null,
      has('thitruong', 'lenh') ? quiet(this.macro.snapshot(), 'macro') : null,
      gold && (has('lenh', 'taikhoan') || /\bbot\b/i.test(lastUser)) ? quiet(this.daily.botContext(userId), 'bot') : null,
    ]);
    const trim = wantsScenario(lastUser) ? (s: string) => s : dropScenarios;
    const blocks = [
      today && todayText(today),
      has('phuongphap') ? EVIDENCE_FULL : EVIDENCE_SHORT,
      bot, account, facts && trim(factsToText(facts)), thesis && trim(thesisToText(thesis)),
      macro && newsText(macro.upcoming ?? []),
    ].filter(Boolean).join('\n\n');
    // Giá nào có trong dữ liệu đã đưa thì được nhắc lại; lot thì chỉ nhận đúng các mức lot đã tính
    const t = thesis ? thesisNumbers(thesis) : { prices: [], lots: [] };
    const extra = { prices: [...t.prices, ...numbersIn(blocks)], lots: [...t.lots, ...lotsIn(blocks)] };
    // Chiều được phép hôm nay. Hết phiên, nghỉ hoặc luật bị ngừng = 0, tức là không được khuyên vào lệnh nào
    const open = !!today && !today.score.stop && ['CHO', 'VUNG', 'CHO_PHA', 'CHAY'].includes(today.state.phase);
    const side = !today || !has('lenh', 'thitruong') || wantsScenario(lastUser) ? null : open ? today.state.side : 0;
    const check = (reply: string) => [
      ...(facts ? validateReply(reply, facts, lastUser, extra) : []),
      ...checkClaims(reply, `${blocks}\n${lastUser}`), ...checkSide(reply, side),
    ];

    // Lịch sử: cắt ngắn câu trả lời cũ để AI không lặp lại giá đã cũ
    const history = messages.slice(-7, -1).map((m) => ({ role: m.role, content: m.role === 'assistant' ? m.content.slice(0, 500) : m.content }));
    const final = { role: 'user' as const, content: `DỮ LIỆU DO HỆ THỐNG CUNG CẤP (lúc ${new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} giờ Việt Nam)\n\n${blocks}\n\n---\nCâu hỏi: ${lastUser}` };
    const call = async (more: LlmMessage[] = []) => {
      try { return await llmChat('chat', [{ role: 'system', content: CHAT_PROMPT }, ...history, final, ...more], { temperature: 0.2 }); } catch (e) {
        const msg = e instanceof LlmError ? e.message : String(e);
        this.logger.error(`AI chat lỗi: ${msg}`);
        throw new ServiceUnavailableException(`Không gọi được AI: ${msg}`);
      }
    };
    let r = await call(), issues = check(r.content), attempts = 1;
    if (issues.length) {
      attempts = 2;
      const r2 = await call([
        { role: 'assistant', content: r.content },
        { role: 'user', content: `Bộ kiểm tra phát hiện lỗi trong câu trả lời trên:\n- ${issues.slice(0, 8).join('\n- ')}\n\nViết lại toàn bộ câu trả lời. Chỉ dùng số có trong dữ liệu, chép đúng cả dấu. Số nào không có thì bỏ. Không nhắc tới việc kiểm tra này.` },
      ]).catch(() => null);
      if (r2) { const again = check(r2.content); if (again.length <= issues.length) { r = r2; issues = again; } }
    }
    // Vẫn khuyên ngược luật sau khi đã bắt viết lại: chặn ngay ở đầu câu trả lời, không chỉ để cảnh báo nhỏ bên dưới
    if (checkSide(r.content, side).length) r = { ...r, content: `**${side ? `Lệnh hôm nay chỉ ${side > 0 ? 'mua' : 'bán'}` : 'Hôm nay app không có lệnh nào'}.** Đoạn AI viết bên dưới nói ngược với luật, đừng làm theo.\n\n${r.content}` };
    if (issues.length) this.logger.warn(`AI còn ${issues.length} chỗ lệch: ${issues.join(' | ')}`);
    return {
      reply: r.content, symbol, topics, facts: has('thitruong', 'lenh') ? facts : null, thesis, model: r.model, verified: issues.length === 0, issues, attempts,
      next: gold ? followUps(topics, today?.state.phase ?? null) : [],
    };
  }

  /** Ưu tiên số liệu trực tiếp từ MT5, chưa nối thì dùng tài khoản và nhật ký nhập tay */
  private async accountContext(userId: string): Promise<string> {
    const { accounts } = await this.live.overview(userId);
    const h = accounts[0] ? await this.live.history(userId, accounts[0].login).catch(() => null) : null;
    return accountText(accounts, h) ?? `CHƯA NỐI MT5. ${(await this.context.user(userId)).replace(/^THÔNG TIN NGƯỜI DÙNG:\n/, 'Số liệu nhập tay: ')}\nMuốn AI xem được lệnh thật thì nối ở trang Tài khoản.`;
  }
}
