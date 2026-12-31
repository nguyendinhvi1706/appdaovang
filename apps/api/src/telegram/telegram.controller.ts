import { BadRequestException, Body, Controller, Get, Post, Request, UseGuards } from '@nestjs/common';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PrismaService } from '../prisma/prisma.service';
import { TelegramService } from './telegram.service';

class SaveTelegramConfigDto {
  @IsOptional() @IsString() @MaxLength(200)
  botToken?: string;

  @IsOptional() @IsString() @MaxLength(200)
  botUsername?: string;
}

@UseGuards(JwtAuthGuard)
@Controller('telegram')
export class TelegramController {
  constructor(private telegram: TelegramService, private prisma: PrismaService) {}

  @Get('status')
  async status(@Request() req: any) {
    const user = await this.prisma.user.findUnique({ where: { id: req.user.id } });
    const cfg = await this.telegram.getConfig();
    return {
      connected: !!user?.telegramChatId,
      configured: !!cfg.token && !!cfg.username,
      hasToken: !!cfg.token,
      broken: !!cfg.broken,
      canChange: await this.telegram.assertCanConfigure(req.user.id).then(() => true, () => false),
      botUsername: cfg.username ?? null,
      linkUrl: cfg.username ? `https://t.me/${cfg.username}?start=${this.telegram.linkCode(req.user.id)}` : null,
    };
  }

  @Post('config')
  async saveConfig(@Request() req: any, @Body() dto: SaveTelegramConfigDto) {
    await this.telegram.assertCanConfigure(req.user.id);
    return { ok: true, botUsername: await this.telegram.saveConfig(dto.botToken, dto.botUsername) };
  }

  @Post('test')
  async test(@Request() req: any) {
    const user = await this.prisma.user.findUnique({ where: { id: req.user.id } });
    if (!user?.telegramChatId) throw new BadRequestException('Chưa kết nối Telegram — hãy bấm "Kết nối Telegram" trước.');
    const sent = await this.telegram.sendMessage(user.telegramChatId, '🔔 Đây là tin nhắn thử từ AppDaoVang. Kết nối đang hoạt động tốt!');
    if (!sent) throw new BadRequestException('Telegram không nhận tin. Có thể bạn đã chặn bot, hãy bấm Ngắt kết nối rồi kết nối lại.');
    return { ok: true };
  }

  @Post('disconnect')
  async disconnect(@Request() req: any) {
    await this.prisma.user.update({ where: { id: req.user.id }, data: { telegramChatId: null } });
    return { ok: true };
  }
}
