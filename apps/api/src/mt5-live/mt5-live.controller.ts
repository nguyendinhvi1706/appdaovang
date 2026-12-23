import { Body, Controller, Delete, Get, Headers, HttpCode, Param, Patch, Post, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Mt5LiveService } from './mt5-live.service';

@Controller('mt5-live')
export class Mt5LiveController {
  constructor(private svc: Mt5LiveService) {}

  // --- EA trong MT5 gọi, xác thực bằng key riêng (không phải tài khoản đăng nhập) ---
  @Post('push')
  @HttpCode(200)
  push(@Headers('x-mt5-key') key: string, @Body() body: any) {
    return this.svc.push(key, body);
  }

  @Post('history')
  @HttpCode(200)
  pushHistory(@Headers('x-mt5-key') key: string, @Body() body: any) {
    return this.svc.pushHistory(key, body);
  }

  // --- App gọi, cần đăng nhập ---
  @UseGuards(JwtAuthGuard)
  @Get()
  overview(@Request() req: any) {
    return this.svc.overview(req.user.id);
  }

  @UseGuards(JwtAuthGuard)
  @Get(':login/history')
  history(@Request() req: any, @Param('login') login: string) {
    return this.svc.history(req.user.id, login);
  }

  @UseGuards(JwtAuthGuard)
  @Post('key')
  createKey(@Request() req: any) {
    return this.svc.createKey(req.user.id);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('settings')
  settings(@Request() req: any, @Body() body: any) {
    return this.svc.settings(req.user.id, body);
  }

  @UseGuards(JwtAuthGuard)
  @Delete(':login')
  remove(@Request() req: any, @Param('login') login: string) {
    return this.svc.remove(req.user.id, login);
  }
}
