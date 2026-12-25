import { Body, Controller, Get, Post, Request, UseGuards } from '@nestjs/common';
import { IsBoolean, IsNumber, IsOptional, Max, Min } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { DailyService } from './daily.service';
import { PrefsService } from './prefs.service';

class PrefsDto {
  @IsOptional() @IsNumber() @Min(0) @Max(100_000_000) capital?: number;
  @IsOptional() @IsNumber() @Min(0.1) @Max(2) riskPct?: number;
  @IsOptional() @IsBoolean() lab?: boolean;
}

@UseGuards(JwtAuthGuard)
@Controller('daily')
export class DailyController {
  constructor(private svc: DailyService, private prefs: PrefsService) {}
  @Get() today(@Request() req: any) { return this.svc.today(req.user.id); }
  @Get('prefs') getPrefs(@Request() req: any) { return this.prefs.get(req.user.id); }
  @Post('prefs') async setPrefs(@Request() req: any, @Body() dto: PrefsDto) { await this.prefs.set(req.user.id, dto); return this.svc.today(req.user.id); }
}
