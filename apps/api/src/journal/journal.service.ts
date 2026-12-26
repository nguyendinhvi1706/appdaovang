import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { FilesService } from '../files/files.service';
import { CreateJournalDto } from './journal.dto';

type Images = { imageBefore?: Express.Multer.File[]; imageAfter?: Express.Multer.File[] };

@Injectable()
export class JournalService {
  constructor(private prisma: PrismaService, private files: FilesService) {}

  private async store(userId: string, f?: Images) {
    return { before: await this.files.save(userId, f?.imageBefore?.[0], 'image'), after: await this.files.save(userId, f?.imageAfter?.[0], 'image') };
  }

  list(userId: string) {
    return this.prisma.journalEntry.findMany({
      where: { userId },
      orderBy: { openedAt: 'desc' },
    });
  }

  async create(userId: string, dto: CreateJournalDto, files?: Images) {
    const images = await this.store(userId, files);
    return this.prisma.journalEntry.create({
      data: {
        ...dto,
        symbol: dto.symbol.toUpperCase(),
        userId,
        imageBefore: images.before,
        imageAfter: images.after,
      },
    });
  }

  async update(userId: string, id: string, dto: Partial<CreateJournalDto>, files?: Images) {
    const old = await this.ensureOwner(userId, id), images = await this.store(userId, files);
    const saved = await this.prisma.journalEntry.update({
      where: { id },
      data: {
        ...dto,
        ...(images.before && { imageBefore: images.before }),
        ...(images.after && { imageAfter: images.after }),
        ...(dto.result && dto.result !== 'OPEN' && { closedAt: new Date() }),
      },
    });
    await this.files.remove(userId, images.before && old.imageBefore, images.after && old.imageAfter);
    return saved;
  }

  async remove(userId: string, id: string) {
    const old = await this.ensureOwner(userId, id);
    await this.prisma.journalEntry.delete({ where: { id } });
    await this.files.remove(userId, old.imageBefore, old.imageAfter);
    return { ok: true };
  }

  async stats(userId: string) {
    const entries = await this.prisma.journalEntry.findMany({ where: { userId } });
    const closed = entries.filter((e) => e.result !== 'OPEN');
    const wins = closed.filter((e) => e.result === 'WIN').length;
    return {
      total: entries.length,
      open: entries.length - closed.length,
      wins,
      losses: closed.filter((e) => e.result === 'LOSS').length,
      winRate: closed.length ? +((wins / closed.length) * 100).toFixed(1) : 0,
      totalPnl: +closed.reduce((s, e) => s + (e.pnl ?? 0), 0).toFixed(2),
    };
  }

  private async ensureOwner(userId: string, id: string) {
    const entry = await this.prisma.journalEntry.findFirst({ where: { id, userId } });
    if (!entry) throw new NotFoundException('Không tìm thấy lệnh');
    return entry;
  }
}
