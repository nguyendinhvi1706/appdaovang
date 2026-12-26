import { Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';

export const MIN_PASSWORD = 8;
/** Phiên đăng nhập tạo trước mốc này chưa có dấu vân tay mật khẩu, vẫn nhận cho tới khi tự hết hạn (7 ngày) */
const LEGACY_UNTIL = Date.UTC(2026, 11, 27) / 1000;
export const stamp = (hash: string) => createHash('sha256').update(hash).digest('hex').slice(0, 16);

/**
 * Gắn mỗi phiên đăng nhập với mật khẩu lúc đó: đổi mật khẩu thì mọi máy khác bị đăng xuất, tài khoản bị xoá thì
 * phiên cũ hết dùng được. Dấu vân tay giữ trong RAM nên không đánh thức database ở mỗi lần gọi.
 */
@Injectable()
export class SessionService {
  private stamps = new Map<string, string | null>();
  private changed = new Set<string>();
  constructor(private prisma: PrismaService) {}

  set(userId: string, passwordHash: string, isChange = false) {
    this.stamps.set(userId, stamp(passwordHash));
    if (isChange) this.changed.add(userId);
  }

  async check(p: { sub: string; v?: string; iat?: number }) {
    if (!p.v) {
      if ((p.iat ?? Infinity) >= LEGACY_UNTIL || this.changed.has(p.sub)) throw new UnauthorizedException('Phiên đăng nhập đã hết hạn');
      return;
    }
    let s = this.stamps.get(p.sub);
    if (s === undefined) {
      const u = await this.prisma.user.findUnique({ where: { id: p.sub }, select: { password: true } });
      s = u ? stamp(u.password) : null;
      if (this.stamps.size > 1000) this.stamps.clear();
      this.stamps.set(p.sub, s);
    }
    if (s !== p.v) throw new UnauthorizedException('Phiên đăng nhập đã hết hạn');
  }
}
