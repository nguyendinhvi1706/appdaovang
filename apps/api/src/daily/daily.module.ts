import { Global, Module } from '@nestjs/common';
import { MarketModule } from '../market/market.module';
import { Mt5LiveModule } from '../mt5-live/mt5-live.module';
import { TelegramModule } from '../telegram/telegram.module';
import { DailyController } from './daily.controller';
import { DailyService } from './daily.service';
import { PrefsService } from './prefs.service';

@Global()
@Module({ imports: [MarketModule, TelegramModule, Mt5LiveModule], controllers: [DailyController], providers: [DailyService, PrefsService], exports: [PrefsService, DailyService] })
export class DailyModule {}
