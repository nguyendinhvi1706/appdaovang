import { Controller, Get, Header, Param, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { EvaluationService } from './evaluation.service';

@UseGuards(JwtAuthGuard)
@Controller('models')
export class EvaluationController {
  constructor(private svc: EvaluationService) {}

  /** Dự báo phiên tới, điểm của từng bản, tiến độ nếu đang chấm */
  @Get()
  overview() { return this.svc.overview(); }

  /** Chấm lại tất cả trên cùng dữ liệu, chạy nền */
  @Post('score')
  again() { return this.svc.again(); }

  /** Từng phiên một, mở được bằng Excel hay Google Sheets */
  @Get(':id/csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  async csv(@Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    const text = await this.svc.csv(id);
    res.setHeader('Content-Disposition', `attachment; filename="${id.replace(/[^\w-]/g, '')}.csv"`);
    return text;
  }
}
