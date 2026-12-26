import { ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { fileName, FilesService } from '../files/files.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateItemDto, MarketCategoryVal } from './marketplace.dto';
import { RAW, SAMPLES } from './samples';

@Injectable()
export class MarketplaceService implements OnModuleInit {
  private readonly log = new Logger(MarketplaceService.name);
  constructor(private prisma: PrismaService, private files: FilesService) {}

  async list(userId: string, category?: MarketCategoryVal, q?: string) {
    const items = await this.prisma.marketItem.findMany({
      where: {
        ...(category && { category }),
        ...(q && { OR: [{ title: { contains: q, mode: 'insensitive' } }, { description: { contains: q, mode: 'insensitive' } }] }),
      },
      include: {
        author: { select: { name: true } },
        ratings: { select: { userId: true, stars: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return items.map((i) => ({
      id: i.id, category: i.category, title: i.title, description: i.description,
      content: i.content, fileUrl: i.fileUrl, fileName: i.fileName, version: i.version,
      downloads: i.downloads, createdAt: i.createdAt,
      author: i.author.name ?? 'Ẩn danh',
      isMine: i.authorId === userId,
      ratingCount: i.ratings.length,
      avgRating: i.ratings.length ? +(i.ratings.reduce((s, r) => s + r.stars, 0) / i.ratings.length).toFixed(1) : null,
      myRating: i.ratings.find((r) => r.userId === userId)?.stars ?? null,
    }));
  }

  async create(userId: string, dto: CreateItemDto, file?: Express.Multer.File) {
    const fileUrl = await this.files.save(userId, file, 'file');
    return this.prisma.marketItem.create({ data: { ...dto, authorId: userId, fileUrl, fileName: file && fileName(file.originalname) } });
  }

  /** Sản phẩm mẫu đã nạp luôn khớp với code: đổi mô tả trong samples.ts là bản trong database đổi theo */
  onModuleInit() {
    this.syncSamples().catch((e) => this.log.warn(`Cập nhật sản phẩm mẫu lỗi: ${e?.message ?? e}`));
  }
  private async syncSamples() {
    for (const { fileName, category, ...text } of SAMPLES) {
      const { count } = await this.prisma.marketItem.updateMany({ where: { fileUrl: `${RAW}/${fileName}`, NOT: text }, data: text });
      if (count) this.log.log(`Đã cập nhật mô tả ${fileName}`);
    }
  }

  /** Nạp các mẫu đi kèm app. Bấm nhiều lần cũng an toàn: mẫu nào có rồi thì bỏ qua. */
  async seedSamples(userId: string) {
    let created = 0, skipped = 0;
    for (const { fileName, ...s } of SAMPLES) {
      const fileUrl = `${RAW}/${fileName}`;
      if (await this.prisma.marketItem.findFirst({ where: { fileUrl } })) { skipped++; continue; }
      await this.prisma.marketItem.create({ data: { ...s, fileName, fileUrl, authorId: userId } });
      created++;
    }
    return { created, skipped };
  }

  async remove(userId: string, id: string) {
    const item = await this.prisma.marketItem.findUnique({ where: { id } });
    if (!item) throw new NotFoundException();
    if (item.authorId !== userId) throw new ForbiddenException('Chỉ tác giả mới xóa được');
    await this.prisma.marketItem.delete({ where: { id } });
    await this.files.remove(userId, item.fileUrl);
    return { ok: true };
  }

  async rate(userId: string, itemId: string, stars: number) {
    const s = Math.min(5, Math.max(1, Math.round(stars) || 1));
    await this.prisma.marketRating.upsert({
      where: { userId_itemId: { userId, itemId } },
      update: { stars: s },
      create: { userId, itemId, stars: s },
    });
    return { stars: s };
  }

  async download(id: string) {
    const item = await this.prisma.marketItem.update({
      where: { id },
      data: { downloads: { increment: 1 } },
    });
    return { fileUrl: item.fileUrl, fileName: item.fileName, content: item.content };
  }
}
