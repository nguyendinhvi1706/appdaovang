import { Module } from '@nestjs/common';
import { DataModule } from '../data/data.module';
import { MarketModule } from '../market/market.module';
import { AgentsController } from './agents.controller';
import { AgentsService } from './agents.service';
import { HistoryService } from './history.service';

/** Chỉ được nhập phần giá và vĩ mô. Không nhập module bot, tài khoản MT5 hay Telegram. */
@Module({ imports: [DataModule, MarketModule], controllers: [AgentsController], providers: [AgentsService, HistoryService], exports: [AgentsService, HistoryService] })
export class AgentsModule {}
