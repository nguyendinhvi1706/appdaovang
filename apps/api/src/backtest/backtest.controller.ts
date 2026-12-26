import { Body, Controller, Delete, Get, Param, Post, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { BacktestService } from './backtest.service';
import { RunBacktestDto } from './backtest.dto';

@UseGuards(JwtAuthGuard)
@Controller('backtest')
export class BacktestController {
  constructor(private svc: BacktestService) {}

  /** Chờ tính xong mới trả lời. Web mới dùng /jobs, đường này giữ cho bản web cũ còn mở trên máy. */
  @Post()
  run(@Body() dto: RunBacktestDto) {
    return this.svc.run(dto);
  }

  @Post('jobs')
  start(@Request() req: any, @Body() dto: RunBacktestDto) {
    return this.svc.start(req.user.id, dto);
  }

  @Get('jobs/:id')
  get(@Request() req: any, @Param('id') id: string) {
    return this.svc.get(req.user.id, id);
  }

  @Delete('jobs/:id')
  cancel(@Request() req: any, @Param('id') id: string) {
    return this.svc.cancel(req.user.id, id);
  }
}
