import { Module } from '@nestjs/common';
import { Mt5LiveModule } from '../mt5-live/mt5-live.module';
import { Mt5BotController } from './mt5-bot.controller';
import { Mt5BotService } from './mt5-bot.service';

@Module({ imports: [Mt5LiveModule], controllers: [Mt5BotController], providers: [Mt5BotService] })
export class Mt5BotModule {}
