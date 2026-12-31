import { Module } from '@nestjs/common';
import { ComputeModule } from '../compute/compute.module';
import { MarketModule } from '../market/market.module';
import { Mt5LiveModule } from '../mt5-live/mt5-live.module';
import { TelegramModule } from '../telegram/telegram.module';
import { AiController } from './ai.controller';
import { CronController } from './cron.controller';
import { AiService } from './ai.service';

@Module({
  imports: [MarketModule, TelegramModule, Mt5LiveModule, ComputeModule],
  controllers: [AiController, CronController],
  providers: [AiService],
  exports: [AiService],
})
export class AiModule {}
