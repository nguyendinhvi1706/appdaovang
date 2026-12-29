import { Body, Controller, Delete, Get, Headers, HttpCode, Post, Request, UseGuards } from '@nestjs/common';
import { IsBoolean, IsNumber, IsOptional, Max, Min } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { SessionBotService } from './bot.service';
import { DailyService } from './daily.service';
import { PrefsService } from './prefs.service';

class PrefsDto {
  @IsOptional() @IsNumber() @Min(0) @Max(100_000_000) capital?: number;
  @IsOptional() @IsNumber() @Min(0.1) @Max(2) riskPct?: number;
  @IsOptional() @IsBoolean() lab?: boolean;
  @IsOptional() @IsBoolean() alerts?: boolean;
}

@UseGuards(JwtAuthGuard)
@Controller('daily')
export class DailyController {
  constructor(private svc: DailyService, private prefs: PrefsService) {}
  @Get() today(@Request() req: any) { return this.svc.today(req.user.id); }
  @Get('prefs') getPrefs(@Request() req: any) { return this.prefs.get(req.user.id); }
  @Post('prefs') async setPrefs(@Request() req: any, @Body() dto: PrefsDto) { await this.prefs.set(req.user.id, dto); return this.svc.today(req.user.id); }
}

@Controller('daily/bot')
export class DailyBotController {
  constructor(private svc: DailyService, private bot: SessionBotService) {}
  /** Bot trong MT5 gọi, xác thực bằng key riêng */
  @Post() @HttpCode(200) report(@Headers('x-mt5-key') key: string, @Body() body: any) { return this.bot.report(key, body); }
  @UseGuards(JwtAuthGuard) @Get() get(@Request() req: any) { return this.svc.bot(req.user.id); }
  /** Xoá sổ so sánh, dùng khi muốn đếm lại từ đầu */
  @UseGuards(JwtAuthGuard) @Delete() async clear(@Request() req: any) { await this.bot.forget(req.user.id); return { ok: true }; }
}
