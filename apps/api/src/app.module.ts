import { Controller, Get, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module';
import { FilesModule } from './files/files.module';
import { AuthModule } from './auth/auth.module';
import { Mt5AccountsModule } from './mt5-accounts/mt5-accounts.module';
import { Mt5LiveModule } from './mt5-live/mt5-live.module';
import { Mt5BotModule } from './mt5-bot/mt5-bot.module';
import { WatchlistModule } from './watchlist/watchlist.module';
import { JournalModule } from './journal/journal.module';
import { MarketModule } from './market/market.module';
import { MarketService } from './market/market.service';
import { DataModule } from './data/data.module';
import { DataService } from './data/data.service';
import { AgentsModule } from './agents/agents.module';
import { AgentsService } from './agents/agents.service';
import { EvaluationModule } from './evaluation/evaluation.module';
import { EvaluationService } from './evaluation/evaluation.service';
import { MonitorModule } from './monitor/monitor.module';
import { MonitorService } from './monitor/monitor.service';
import { AiModule } from './ai/ai.module';
import { DailyModule } from './daily/daily.module';
import { SmcModule } from './smc/smc.module';
import { BacktestModule } from './backtest/backtest.module';
import { SharedModule } from './shared/shared.module';
import { MarketplaceModule } from './marketplace/marketplace.module';
import { TelegramModule } from './telegram/telegram.module';
import { SettingsModule } from './settings/settings.module';

/** Máy chủ còn sống không và đang chạy bản code nào. Không chạm database để không đánh thức Neon. */
@Controller('health')
class HealthController {
  constructor(private market: MarketService, private data: DataService, private agents: AgentsService, private models: EvaluationService, private monitor: MonitorService) {}

  @Get()
  health() {
    // Render miễn phí cho 512 MB, quá mức đó là máy chủ bị tắt ngang. dinh: mức cao nhất từ lúc khởi động.
    const ramMB = { nay: Math.round(process.memoryUsage.rss() / 1048576), dinh: Math.round(process.resourceUsage().maxRSS / 1024) };
    return { ok: true, version: (process.env.RENDER_GIT_COMMIT ?? 'local').slice(0, 7), upMinutes: Math.round(process.uptime() / 60), ramMB, news: this.market.newsStatus(), data: this.data.brief(), agent: this.agents.brief(), moHinh: this.models.brief(), giamSat: this.monitor.brief() };
  }
}

@Module({
  controllers: [HealthController],
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    FilesModule,
    AuthModule,
    Mt5AccountsModule,
    Mt5LiveModule,
    Mt5BotModule,
    WatchlistModule,
    JournalModule,
    MarketModule,
    DataModule,
    AgentsModule,
    EvaluationModule,
    MonitorModule,
    AiModule,
    DailyModule,
    SmcModule,
    BacktestModule,
    SharedModule,
    MarketplaceModule,
    TelegramModule,
    SettingsModule,
  ],
})
export class AppModule {}
