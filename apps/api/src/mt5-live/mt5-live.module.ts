import { Module } from '@nestjs/common';
import { TelegramModule } from '../telegram/telegram.module';
import { Mt5LiveController } from './mt5-live.controller';
import { Mt5LiveService } from './mt5-live.service';

@Module({
  imports: [TelegramModule],
  controllers: [Mt5LiveController],
  providers: [Mt5LiveService],
  exports: [Mt5LiveService],
})
export class Mt5LiveModule {}
