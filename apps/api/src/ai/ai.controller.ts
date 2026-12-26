import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Request, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Limiter } from '../common/limit';
import { AiService } from './ai.service';
import type { ChatMessage } from './chat-desk';

class ChatDto {
  @IsArray() @ArrayMaxSize(60)
  messages: ChatMessage[];
}

class NonRateDto {
  @IsIn(['SUPPORT', 'PRESSURE', 'NONE'])
  dir: 'SUPPORT' | 'PRESSURE' | 'NONE';

  @IsOptional() @IsString()
  note?: string;

  @IsOptional() @IsInt() @Min(1) @Max(30)
  days?: number;
}

class CreateSetupDto {
  @IsString()
  symbol: string;

  @IsOptional() @IsIn(['AUTO', 'BUY', 'SELL'])
  direction?: 'AUTO' | 'BUY' | 'SELL';

  @IsOptional() @IsIn(['SMC', 'SK', 'ICT', 'THESIS'])
  method?: 'SMC' | 'SK' | 'ICT' | 'THESIS';
}

@UseGuards(JwtAuthGuard)
@Controller('ai')
export class AiController {
  constructor(private svc: AiService) {}
  private chats = new Limiter(12, 60_000);

  @Post('chat')
  chat(@Request() req: any, @Body() dto: ChatDto) {
    this.chats.take(req.user.id, 'Bạn hỏi hơi nhanh, chờ một phút rồi hỏi tiếp');
    return this.svc.chat(req.user.id, dto.messages);
  }

  /** Hôm nay đã gọi AI bao nhiêu lượt, tốn bao nhiêu token, còn bao nhiêu lượt */
  @Get('usage')
  usage() {
    return this.svc.usage();
  }

  /** Bảng chấm điểm luận điểm theo Bài 15 giáo trình Macro → XAUUSD */
  @Get('thesis/:symbol')
  thesis(@Request() req: any, @Param('symbol') symbol: string) {
    return this.svc.thesis(req.user.id, symbol);
  }

  /** Backtest bảng điểm ~2 năm (chạy nền vài phút) — GET xem trạng thái/kết quả, POST để chạy */
  @Get('thesis-backtest')
  thesisBacktest() {
    return this.svc.thesisBacktestStatus();
  }

  @Post('thesis-backtest/run')
  runThesisBacktest() {
    return this.svc.startThesisBacktest();
  }

  /** Nhật ký forward test: bản chụp mỗi ngày + tỉ lệ đúng theo mức luận điểm */
  @Get('thesis-log')
  thesisLog(@Request() req: any) {
    return this.svc.thesisLog(req.user.id);
  }

  /** Lực không nhạy lãi suất (địa chính trị, NHTW mua vàng…) — người dùng tự đánh giá */
  @Get('non-rate')
  getNonRate(@Request() req: any) {
    return this.svc.getNonRate(req.user.id);
  }

  @Post('non-rate')
  setNonRate(@Request() req: any, @Body() dto: NonRateDto) {
    return this.svc.setNonRate(req.user.id, dto.dir, dto.note ?? '', Number(dto.days ?? 7));
  }

  @Get('journal-insights')
  journalInsights(@Request() req: any) {
    return this.svc.journalInsights(req.user.id);
  }

  @Post('setup')
  createSetup(@Request() req: any, @Body() dto: CreateSetupDto) {
    if (dto.method === 'THESIS') return this.svc.createThesisSetup(req.user.id, dto.symbol);
    return this.svc.createSetup(req.user.id, dto.symbol, dto.direction ?? 'AUTO', dto.method ?? 'SMC');
  }

  @Get('setups')
  listSetups(@Request() req: any) {
    return this.svc.listSetups(req.user.id);
  }

  /** Xoá lịch sử setup của chính người dùng. `?keepOpen=1` để giữ lại lệnh đang chờ/đang chạy. */
  @Delete('setups')
  clearSetups(@Request() req: any, @Query('keepOpen') keepOpen?: string) {
    return this.svc.clearSetups(req.user.id, keepOpen === '1');
  }

  @Patch('setups/:id/cancel')
  cancelSetup(@Request() req: any, @Param('id') id: string) {
    return this.svc.cancelSetup(req.user.id, id);
  }
}
