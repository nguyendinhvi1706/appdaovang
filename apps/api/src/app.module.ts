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
import { AiModule } from './ai/ai.module';
import { DailyModule } from './daily/daily.module';
import { SmcModule } from './smc/smc.module';
import { BacktestModule } from './backtest/backtest.module';
import { SharedModule } from './shared/shared.module';
import { MarketplaceModule } from './marketplace/marketplace.module';
import { TelegramModule } from './telegram/telegram.module';

/** Máy chủ còn sống không và đang chạy bản code nào. Không chạm database để không đánh thức Neon. */
@Controller('health')
class HealthController {
  constructor(private market: MarketService) {}

  @Get()
  health() {
    return { ok: true, version: (process.env.RENDER_GIT_COMMIT ?? 'local').slice(0, 7), upMinutes: Math.round(process.uptime() / 60), news: this.market.newsStatus() };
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
    AiModule,
    DailyModule,
    SmcModule,
    BacktestModule,
    SharedModule,
    MarketplaceModule,
    TelegramModule,
  ],
})
export class AppModule {}
