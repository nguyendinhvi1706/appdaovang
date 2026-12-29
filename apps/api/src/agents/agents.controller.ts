import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import { IsBoolean } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AgentsService } from './agents.service';
import { HistoryService } from './history.service';

class SwitchDto { @IsBoolean() on: boolean; }

/** Trang Agent và phần báo cáo của trang Hôm nay. Phải đăng nhập vì mỗi lượt chạy tốn lượt gọi nguồn giá, lượt AI và chỗ trong database. */
@UseGuards(JwtAuthGuard)
@Controller('agents')
export class AgentsController {
  constructor(private svc: AgentsService, private history: HistoryService) {}
  @Get() overview() { return this.svc.overview(); }
  @Get('today') today() { return this.svc.today(); }
  /** Lịch sử báo cáo và tỷ lệ đúng. before: mã của dòng cuối đang hiện, để tải tiếp. */
  @Get('history') past(@Query('before') before?: string) { return this.history.overview(before); }
  @Get('history/csv') @Header('Content-Type', 'text/csv; charset=utf-8') @Header('Content-Disposition', 'attachment; filename="lich-su-bao-cao.csv"') csv() { return this.history.csv(); }
  @Get('reports/:id') report(@Param('id') id: string) { return this.svc.report(id); }
  @Get('runs/:id') detail(@Param('id') id: string) { return this.svc.detail(id); }
  @Post('run') @HttpCode(202) run() { return this.svc.runNow(); }
  @Post('switch') @HttpCode(200) toggle(@Body() b: SwitchDto) { return this.svc.setOff(!b.on); }
}
