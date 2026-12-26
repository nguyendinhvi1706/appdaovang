import {
  Body, Controller, Delete, Get, Param, Patch, Post, Request,
  UploadedFiles, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { JournalService } from './journal.service';
import { CreateJournalDto, UpdateJournalDto } from './journal.dto';

export type UploadedImages = { imageBefore?: Express.Multer.File[]; imageAfter?: Express.Multer.File[] };

const imageFields = FileFieldsInterceptor([
  { name: 'imageBefore', maxCount: 1 },
  { name: 'imageAfter', maxCount: 1 },
]);

@UseGuards(JwtAuthGuard)
@Controller('journal')
export class JournalController {
  constructor(private svc: JournalService) {}

  @Get()
  list(@Request() req: any) {
    return this.svc.list(req.user.id);
  }

  @Get('stats')
  stats(@Request() req: any) {
    return this.svc.stats(req.user.id);
  }

  @Post()
  @UseInterceptors(imageFields)
  create(@Request() req: any, @Body() dto: CreateJournalDto, @UploadedFiles() files: UploadedImages) {
    return this.svc.create(req.user.id, dto, files);
  }

  @Patch(':id')
  @UseInterceptors(imageFields)
  update(
    @Request() req: any,
    @Param('id') id: string,
    @Body() dto: UpdateJournalDto,
    @UploadedFiles() files: UploadedImages,
  ) {
    return this.svc.update(req.user.id, id, dto, files);
  }

  @Delete(':id')
  remove(@Request() req: any, @Param('id') id: string) {
    return this.svc.remove(req.user.id, id);
  }
}
