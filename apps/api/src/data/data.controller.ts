import { Body, Controller, Get, HttpCode, Post, Query, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { DataService } from './data.service';
import { Tf, TFS } from './frames';

class BarsDto {
  @IsIn(TFS) tf: Tf;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1500) limit = 500;
  /** Lấy những nến mở trước lúc này (giây UTC), để kéo biểu đồ về quá khứ */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) before?: number;
}
class SwitchDto { @IsBoolean() on: boolean; }

/** Số liệu cho trang Thị trường. Phải đăng nhập vì mỗi lần gọi có thể tốn hạn mức của nguồn giá. */
@UseGuards(JwtAuthGuard)
@Controller('data')
export class DataController {
  constructor(private svc: DataService) {}
  @Get('bars') bars(@Query() q: BarsDto) { return this.svc.bars(q.tf, q.limit, q.before); }
  @Get('table') table() { return this.svc.table(); }
  @Get('status') status() { return this.svc.status(); }
  @Post('switch') @HttpCode(200) toggle(@Body() b: SwitchDto) { return this.svc.setOff(!b.on); }
}
