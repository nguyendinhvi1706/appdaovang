import { Controller, Get, Injectable, Module, Request, UseGuards } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module';
import { AgentsService } from '../agents/agents.service';
import { AiModule } from '../ai/ai.module';
import { AiService } from '../ai/ai.service';
import { AuthModule } from '../auth/auth.module';
import { AuthService } from '../auth/auth.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { errorBook } from '../common/error-book';
import { keyBook } from '../common/key-book';
import { PrefsService } from '../daily/prefs.service';
import { DataModule } from '../data/data.module';
import { DataService } from '../data/data.service';
import { MacroService } from '../market/macro.service';
import { MarketModule } from '../market/market.module';
import { MarketService, TD_LIMIT } from '../market/market.service';
import { Mt5LiveModule } from '../mt5-live/mt5-live.module';
import { Mt5LiveService } from '../mt5-live/mt5-live.service';
import { PrismaService } from '../prisma/prisma.service';
import { TelegramModule } from '../telegram/telegram.module';
import { TelegramService } from '../telegram/telegram.service';
import { keyView, TROUBLE } from './keys';

const sec = (ms: number | null) => (ms ? Math.floor(ms / 1000) : null);
const RAM_LIMIT = 512;

/** Gom tình trạng của mọi thứ cài đặt được về một chỗ. Chỉ đọc; việc đổi vẫn do từng phần tự làm ở đường dẫn cũ của nó. */
@Injectable()
export class SettingsService {
  constructor(
    private prisma: PrismaService, private market: MarketService, private macro: MacroService, private data: DataService, private ai: AiService, private agents: AgentsService,
    private telegram: TelegramService, private prefs: PrefsService, private mt5: Mt5LiveService, private auth: AuthService,
  ) {}

  async overview(userId: string) {
    const [usage, agents, prefs, mt5, security, cfg, me] = await Promise.all([
      this.ai.usage(), this.agents.overview(), this.prefs.get(userId), this.mt5.overview(userId), this.auth.security(), this.telegram.getConfig(),
      this.prisma.user.findUnique({ where: { id: userId }, select: { telegramChatId: true } }),
    ]);
    const kho = this.data.brief(), cal = this.macro.calendarState(), bot = keyBook.read('telegram');
    return {
      now: Math.floor(Date.now() / 1000),
      server: { version: (process.env.RENDER_GIT_COMMIT ?? 'local').slice(0, 7), since: Math.floor(Date.now() / 1000 - process.uptime()), ramMB: Math.round(process.memoryUsage.rss() / 1048576), ramLimit: RAM_LIMIT },
      keys: [
        keyView('twelve', !!process.env.TWELVEDATA_API_KEY, keyBook.read('twelve')),
        keyView('fred', this.macro.fredConfigured, keyBook.read('fred')),
        keyView('ai', !!(process.env.AI_API_KEY || process.env.AI_BASE_URL), keyBook.read('ai')),
      ],
      feeds: [
        ...Object.entries(this.market.newsStatus()).map(([name, v]) => ({ name, ok: typeof v === 'number', text: typeof v === 'number' ? `${v} tin` : `không đọc được, ${v}` })),
        ...(cal ? [{ name: 'Lịch Forex Factory', ok: cal.ok, text: cal.ok ? 'đang đọc được' : cal.at ? 'đang dùng bản đã tải trước' : 'không đọc được' }] : []),
      ],
      price: { used: this.market.tdUsed(), limit: TD_LIMIT }, storeOff: kho.kho === 'TAT',
      ai: { model: usage.model, today: usage.today, quota: usage.quota && { ...usage.quota, at: sec(usage.quota.at) } },
      agent: { off: agents.off, running: !!agents.running, next: agents.next, used: agents.ai.used, limit: agents.ai.limit, closed: agents.ai.closed },
      telegram: { state: cfg.broken && !cfg.token ? 'LOI' : !cfg.token ? 'CHUA_DAT' : bot.trouble === 'TU_CHOI' ? 'LOI' : 'DA_DAT', note: cfg.broken && !cfg.token ? 'Không mở được token đã cất, vì JWT_SECRET trên Render đã đổi. Dán lại token.' : bot.trouble === 'TU_CHOI' ? 'Telegram không nhận token này nữa. Lấy token mới từ BotFather rồi dán lại.' : bot.trouble ? TROUBLE[bot.trouble] : null, linked: !!me?.telegramChatId, alerts: prefs.alerts, lab: prefs.lab },
      mt5: { hasKey: mt5.hasKey, accounts: mt5.accounts.map((a: any) => ({ login: a.login, demo: a.demo, online: a.online })), lossPct: mt5.lossPct, offlineAlert: mt5.offlineAlert },
      risk: { capital: prefs.capital, riskPct: prefs.riskPct },
      security,
      errors: { total: errorBook.total, lines: errorBook.list().map((l) => ({ ...l, at: sec(l.at), first: sec(l.first) })) },
    };
  }
}

@UseGuards(JwtAuthGuard)
@Controller('settings')
class SettingsController {
  constructor(private svc: SettingsService) {}
  @Get() overview(@Request() req: any) { return this.svc.overview(req.user.id); }
}

@Module({ imports: [MarketModule, DataModule, AiModule, AgentsModule, TelegramModule, Mt5LiveModule, AuthModule], controllers: [SettingsController], providers: [SettingsService], exports: [SettingsService] })
export class SettingsModule {}
