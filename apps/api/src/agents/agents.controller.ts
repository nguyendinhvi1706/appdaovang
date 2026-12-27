import { Body, Controller, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { IsBoolean } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AgentsService } from './agents.service';

class SwitchDto { @IsBoolean() on: boolean; }

/** Trang Agent và phần báo cáo của trang Hôm nay. Phải đăng nhập vì mỗi lượt chạy tốn lượt gọi nguồn giá, lượt AI và chỗ trong database. */
@UseGuards(JwtAuthGuard)
@Controller('agents')
export class AgentsController {
  constructor(private svc: AgentsService) {}
  @Get() overview() { return this.svc.overview(); }
  @Get('today') today() { return this.svc.today(); }
  @Get('reports/:id') report(@Param('id') id: string) { return this.svc.report(id); }
  @Get('runs/:id') detail(@Param('id') id: string) { return this.svc.detail(id); }
  @Post('run') @HttpCode(202) run() { return this.svc.runNow(); }
  @Post('switch') @HttpCode(200) toggle(@Body() b: SwitchDto) { return this.svc.setOff(!b.on); }
}
