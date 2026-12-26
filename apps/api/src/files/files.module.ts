import { Controller, Get, Global, Module, Param, Request, Res, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { FilesService } from './files.service';

@UseGuards(JwtAuthGuard)
@Controller('files')
export class FilesController {
  constructor(private svc: FilesService) {}

  @Get(':id')
  async get(@Request() req: any, @Param('id') id: string, @Res() res: any) {
    const f = await this.svc.read(req.user.id, id);
    res.set({
      'Content-Type': f.mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=86400',
      'Content-Disposition': `${f.mime.startsWith('image/') ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
    });
    res.send(Buffer.from(f.data));
  }
}

@Global()
@Module({ controllers: [FilesController], providers: [FilesService], exports: [FilesService] })
export class FilesModule {}
