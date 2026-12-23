import { Body, Controller, Delete, Get, Headers, HttpCode, Param, Post, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Mt5BotService } from './mt5-bot.service';

@Controller('mt5-bot')
export class Mt5BotController {
  constructor(private svc: Mt5BotService) {}

  /** EA gọi: gửi số liệu, nhận lệnh đang chờ */
  @Post('sync')
  @HttpCode(200)
  sync(@Headers('x-mt5-key') key: string, @Body() body: any) {
    return this.svc.sync(key, body);
  }

  @UseGuards(JwtAuthGuard)
  @Get()
  overview(@Request() req: any) {
    return this.svc.overview(req.user.id);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':id/command')
  @HttpCode(200)
  command(@Request() req: any, @Param('id') id: string, @Body() body: any) {
    return this.svc.command(req.user.id, id, body);
  }

  @UseGuards(JwtAuthGuard)
  @Delete(':id')
  remove(@Request() req: any, @Param('id') id: string) {
    return this.svc.remove(req.user.id, id);
  }
}
