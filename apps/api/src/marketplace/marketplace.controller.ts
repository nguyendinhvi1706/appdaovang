import {
  Body, Controller, Delete, Get, Param, Post, Query,
  Request, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { uploadOptions } from '../files/files.service';
import { MarketplaceService } from './marketplace.service';
import { CreateItemDto, MARKET_CATEGORIES, MarketCategoryVal } from './marketplace.dto';

const fileUpload = FileInterceptor('file', uploadOptions);

@UseGuards(JwtAuthGuard)
@Controller('marketplace')
export class MarketplaceController {
  constructor(private svc: MarketplaceService) {}

  @Get()
  list(@Request() req: any, @Query('category') category?: string, @Query('q') q?: string) {
    const c = MARKET_CATEGORIES.includes(category as MarketCategoryVal) ? (category as MarketCategoryVal) : undefined;
    return this.svc.list(req.user.id, c, q);
  }

  @Post()
  @UseInterceptors(fileUpload)
  create(@Request() req: any, @Body() dto: CreateItemDto, @UploadedFile() file?: Express.Multer.File) {
    return this.svc.create(req.user.id, dto, file);
  }

  /** Nạp sẵn các EA mẫu (trỏ file vào GitHub cho bền, không phụ thuộc đĩa tạm của Render). */
  @Post('seed')
  seed(@Request() req: any) {
    return this.svc.seedSamples(req.user.id);
  }

  @Delete(':id')
  remove(@Request() req: any, @Param('id') id: string) {
    return this.svc.remove(req.user.id, id);
  }

  @Post(':id/rate')
  rate(@Request() req: any, @Param('id') id: string, @Body('stars') stars: number) {
    return this.svc.rate(req.user.id, id, Number(stars));
  }

  @Post(':id/download')
  download(@Param('id') id: string) {
    return this.svc.download(id);
  }
}
