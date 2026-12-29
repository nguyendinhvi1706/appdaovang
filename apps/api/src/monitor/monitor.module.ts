import { Controller, Get, Module, Request, UseGuards } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { DataModule } from '../data/data.module';
import { EvaluationModule } from '../evaluation/evaluation.module';
import { MarketModule } from '../market/market.module';
import { Mt5LiveModule } from '../mt5-live/mt5-live.module';
import { TelegramModule } from '../telegram/telegram.module';
import { MonitorService } from './monitor.service';

@UseGuards(JwtAuthGuard)
@Controller('monitor')
class MonitorController {
  constructor(private svc: MonitorService) {}
  @Get() overview(@Request() req: any) { return this.svc.overview(req.user.id); }
}

/** Đứng trên các phần khác để nhìn, không phần nào được nhập ngược lại nó */
@Module({ imports: [DataModule, MarketModule, AgentsModule, EvaluationModule, Mt5LiveModule, TelegramModule], controllers: [MonitorController], providers: [MonitorService], exports: [MonitorService] })
export class MonitorModule {}
