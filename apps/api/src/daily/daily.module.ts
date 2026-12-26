import { Global, Module } from '@nestjs/common';
import { MarketModule } from '../market/market.module';
import { Mt5LiveModule } from '../mt5-live/mt5-live.module';
import { TelegramModule } from '../telegram/telegram.module';
import { SessionBotService } from './bot.service';
import { DailyBotController, DailyController } from './daily.controller';
import { DailyService } from './daily.service';
import { PrefsService } from './prefs.service';

@Global()
@Module({ imports: [MarketModule, TelegramModule, Mt5LiveModule], controllers: [DailyBotController, DailyController], providers: [DailyService, PrefsService, SessionBotService], exports: [PrefsService, DailyService] })
export class DailyModule {}
