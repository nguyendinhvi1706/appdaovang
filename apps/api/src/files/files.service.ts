import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { memoryStorage } from 'multer';
import { extname } from 'path';
import { PrismaService } from '../prisma/prisma.service';

const MB = 1024 * 1024;
const QUOTA = 80 * MB; // Neon Free có 0,5 GB cho toàn bộ database
export const FILE_EXT = ['.mq4', '.mq5', '.ex4', '.ex5', '.zip', '.txt', '.json', '.pine', '.py', '.csv', '.set', '.tpl'];
export const uploadOptions = { storage: memoryStorage(), limits: { fileSize: 3 * MB, files: 2, fields: 40, fieldSize: 200_000 } };

/** Nhận ra ảnh theo nội dung thật, không tin phần mở rộng hay kiểu do trình duyệt gửi */
export function sniffImage(b: Buffer): string | null {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (/^GIF8[79]a/.test(b.toString('latin1', 0, 6))) return 'image/gif';
  return null;
}

/** Trình duyệt gửi tên file bằng UTF-8 nhưng multer đọc thành latin1 */
export const fileName = (raw: string) => Buffer.from(raw, 'latin1').toString('utf8').replace(/[\\/\r\n"]/g, '_').slice(0, 120);

type Up = { originalname: string; buffer: Buffer; size: number };
const REF = /^file:([a-z0-9]{10,40})$/;

@Injectable()
export class FilesService {
  constructor(private prisma: PrismaService) {}

  /** Lưu file, trả về mã tham chiếu "file:<id>" để ghi vào bản ghi khác */
  async save(userId: string, f: Up | undefined, kind: 'image' | 'file'): Promise<string | undefined> {
    if (!f) return undefined;
    const name = fileName(f.originalname);
    let mime = 'application/octet-stream';
    if (kind === 'image') {
      const m = sniffImage(f.buffer);
      if (!m) throw new BadRequestException('Chỉ nhận ảnh JPG, PNG, WebP hoặc GIF');
      mime = m;
    } else if (!FILE_EXT.includes(extname(name).toLowerCase())) throw new BadRequestException(`Chỉ nhận file: ${FILE_EXT.join(', ')}`);
    const used = (await this.prisma.storedFile.aggregate({ where: { userId }, _sum: { size: true } }))._sum.size ?? 0;
    if (used + f.size > QUOTA) throw new BadRequestException('Đã hết chỗ lưu file, hãy xoá bớt nhật ký có ảnh cũ');
    const row = await this.prisma.storedFile.create({ data: { userId, name, mime, size: f.size, data: f.buffer }, select: { id: true } });
    return `file:${row.id}`;
  }

  /** Ảnh nhật ký chỉ chủ xem được. File trong Chợ công cụ thì ai đăng nhập cũng tải được. */
  async read(userId: string, id: string) {
    const f = await this.prisma.storedFile.findUnique({ where: { id } });
    if (!f) throw new NotFoundException('Không tìm thấy file');
    if (f.userId !== userId && !(await this.prisma.marketItem.count({ where: { fileUrl: `file:${id}` } }))) throw new NotFoundException('Không tìm thấy file');
    return f;
  }

  async remove(userId: string, ...refs: (string | null | undefined)[]) {
    const ids = refs.map((r) => r?.match(REF)?.[1]).filter((x): x is string => !!x);
    if (ids.length) await this.prisma.storedFile.deleteMany({ where: { userId, id: { in: ids } } });
  }
}
