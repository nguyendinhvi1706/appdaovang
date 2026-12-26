import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ComputeService } from '../compute/compute.service';
import { DailyService } from '../daily/daily.service';
import { PrefsService } from '../daily/prefs.service';
import { MacroService } from '../market/macro.service';
import { MarketService } from '../market/market.service';
import { Mt5LiveService } from '../mt5-live/mt5-live.service';
import { PrismaService } from '../prisma/prisma.service';
import { TelegramService } from '../telegram/telegram.service';
import { ChatDesk, ChatMessage } from './chat-desk';
import { journalInsights } from './journal-insights';
import { MarketContext } from './market-context';
import { SetupMaker } from './setup-maker';
import { SetupWatch } from './setup-watch';
import type { NonRateForce } from './thesis';
import { ThesisDesk } from './thesis-desk';
import { ThesisLab } from './thesis-lab';
import { UsageBook } from './usage-book';

const MIN = 60_000;

/**
 * Cửa vào của AI Trader. File này chỉ ghép các phần lại và hẹn giờ cho việc nền, việc thật nằm ở từng file:
 *   market-context     số liệu thị trường và tài khoản để đưa cho AI
 *   thesis-desk        bảng điểm luận điểm            thesis-lab    backtest và nhật ký chấm bảng điểm
 *   chat-desk          hỏi đáp                        usage-book    đếm lượng AI đã dùng
 *   setup-maker        tạo setup lệnh                 setup-watch   theo dõi setup và tự quét
 *   journal-insights   nhận xét nhật ký giao dịch
 */
@Injectable()
export class AiService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AiService.name);
  private context: MarketContext;
  private desk: ThesisDesk;
  private lab: ThesisLab;
  private talk: ChatDesk;
  private book: UsageBook;
  private maker: SetupMaker;
  private watch: SetupWatch;

  constructor(
    private prisma: PrismaService, market: MarketService, telegram: TelegramService, macro: MacroService,
    prefs: PrefsService, daily: DailyService, live: Mt5LiveService, compute: ComputeService,
  ) {
    this.context = new MarketContext(prisma, market);
    this.desk = new ThesisDesk(prisma, market, macro);
    this.lab = new ThesisLab(prisma, market, macro, compute, this.desk);
    this.talk = new ChatDesk(this.context, this.desk, daily, macro, live);
    this.book = new UsageBook(prisma);
    this.watch = new SetupWatch(prisma, market, telegram, prefs, (userId, symbol, method) => this.createSetup(userId, symbol, 'AUTO', method));
    this.maker = new SetupMaker(prisma, market, telegram, this.desk, (symbol, tf) => this.buildMarketContext(symbol, tf), () => this.watch.invalidateOpen());
  }

  onModuleInit() {
    this.book.open();
    // Báo Telegram khi setup đổi trạng thái, kể cả lúc không ai mở app. Không có setup nào đang mở thì gần như không tốn gì.
    setInterval(() => { this.checkAllOpenSetups().catch(() => {}); }, 90_000);
    // Tự tìm setup mới cho người đã nối Telegram. 15 phút một lần là đủ vì nhìn khung M15 và H1. Lượt đầu chạy sau 20 giây.
    const scan = () => { this.autoGenerateSetups().catch(() => {}); };
    setTimeout(scan, 20_000);
    setInterval(scan, 15 * MIN);
    // Nhật ký bảng điểm: mỗi ngày giao dịch ghi một lần sau 13:30. Đã ghi rồi thì các lượt sau không chạm database.
    const log = () => this.lab.tick().catch((e) => this.logger.warn(`forwardLog: ${e?.message ?? e}`));
    setTimeout(log, MIN);
    setInterval(log, 15 * MIN);
  }
  async onModuleDestroy() { await this.book.close(); }

  /** Để riêng thành một hàm cho bài kiểm thử setup thay được phần này */
  private buildMarketContext(symbol: string, intraday: '15m' | '1h' = '1h') { return this.context.prices(symbol, intraday); }

  // Hỏi đáp và lượng AI đã dùng
  chat(userId: string, messages: ChatMessage[]) { return this.talk.chat(userId, messages); }
  usage() { return this.book.view(); }
  journalInsights(userId: string) { return journalInsights(this.prisma, userId); }

  // Luận điểm
  thesis(userId: string, symbol: string) { return this.desk.thesis(userId, symbol); }
  getNonRate(userId: string) { return this.desk.getNonRate(userId); }
  setNonRate(userId: string, dir: NonRateForce['dir'], note: string, days: number) { return this.desk.setNonRate(userId, dir, note, days); }
  thesisBacktestStatus() { return this.lab.status(); }
  startThesisBacktest() { return this.lab.start(); }
  thesisLog(userId: string) { return this.lab.log(userId); }

  // Setup lệnh
  createSetup(userId: string, symbol: string, direction: 'AUTO' | 'BUY' | 'SELL' = 'AUTO', method: 'SMC' | 'SK' | 'ICT' = 'SMC') { return this.maker.create(userId, symbol, direction, method); }
  createThesisSetup(userId: string, symbol = 'XAUUSD') { return this.maker.createFromThesis(userId, symbol); }
  autoGenerateSetups() { return this.watch.scan(); }
  checkAllOpenSetups() { return this.watch.checkAll(); }
  listSetups(userId: string) { return this.watch.list(userId); }
  clearSetups(userId: string, keepOpen = false) { return this.watch.clear(userId, keepOpen); }
  cancelSetup(userId: string, id: string) { return this.watch.cancel(userId, id); }
}
