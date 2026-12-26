import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, Logger, OnModuleInit, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { Limiter } from '../common/limit';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto, PasswordDto, RegisterDto } from './auth.dto';
import { SessionService, stamp } from './session.service';

const MIN = 60_000;
const DUMMY = bcrypt.hashSync('khong-co-tai-khoan-nay', 10);

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly log = new Logger(AuthService.name);
  // Chỉ đếm lần đăng nhập SAI, nên người dùng thật không bị ảnh hưởng
  private byAccount = new Limiter(8, 15 * MIN);
  private byIp = new Limiter(25, 15 * MIN);
  private everyone = new Limiter(200, 15 * MIN);
  private signups = new Limiter(5, 60 * MIN);
  private hasUser = false;

  constructor(private prisma: PrismaService, private jwt: JwtService, private sessions: SessionService) {}

  /**
   * Quên mật khẩu: đặt biến RESET_PASSWORD="email:mật khẩu mới" trên Render, máy chủ khởi động lại sẽ đổi. Chỉ người vào
   * được Render mới làm được. Đăng nhập xong phải xoá biến này.
   */
  async onModuleInit() {
    const m = process.env.RESET_PASSWORD?.match(/^([^:\s]+@[^:\s]+):(.{8,72})$/);
    if (!m) { if (process.env.RESET_PASSWORD) this.log.error('RESET_PASSWORD sai dạng, cần email:mật-khẩu-mới (8 đến 72 ký tự)'); return; }
    try {
      const user = await this.prisma.user.findUnique({ where: { email: m[1] } });
      if (!user) { this.log.error('RESET_PASSWORD: không có tài khoản với email này'); return; }
      if (!(await bcrypt.compare(m[2], user.password))) {
        const u = await this.prisma.user.update({ where: { id: user.id }, data: { password: await bcrypt.hash(m[2], 10) } });
        this.sessions.set(u.id, u.password, true);
      }
      this.log.warn('Đã đặt lại mật khẩu theo RESET_PASSWORD. Đăng nhập xong hãy xoá biến này trên Render.');
    } catch (e: any) { this.log.error(`RESET_PASSWORD lỗi: ${e?.message ?? e}`); }
  }

  /** App dùng cá nhân: có tài khoản đầu tiên rồi thì khoá đăng ký. Muốn mở lại, đặt ALLOW_REGISTER=true trên Render. */
  async registerOpen(): Promise<boolean> {
    if (process.env.ALLOW_REGISTER === 'true') return true;
    if (!this.hasUser) this.hasUser = (await this.prisma.user.count()) > 0;
    return !this.hasUser;
  }

  async register(dto: RegisterDto, ip: string) {
    if (!(await this.registerOpen())) throw new ForbiddenException('App này dùng cá nhân nên đã khoá đăng ký');
    this.signups.take(ip);
    const exists = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (exists) throw new ConflictException('Email đã được đăng ký');
    const user = await this.prisma.user.create({ data: { email: dto.email, password: await bcrypt.hash(dto.password, 10), name: dto.name } });
    return this.sign(user);
  }

  async login(dto: LoginDto, ip: string) {
    const acc = `${dto.email.toLowerCase()}|${ip}`;
    if (this.byAccount.blocked(acc) || this.byIp.blocked(ip) || this.everyone.blocked('*')) throw new HttpException('Nhập sai quá nhiều lần. Thử lại sau 15 phút.', 429);
    const user = await this.prisma.user.findUnique({ where: { email: dto.email } });
    // Luôn so mật khẩu để thời gian trả lời không lộ email nào có tài khoản
    const ok = await bcrypt.compare(dto.password, user?.password ?? DUMMY);
    if (!user || !ok) {
      this.byAccount.add(acc); this.byIp.add(ip); this.everyone.add('*');
      throw new UnauthorizedException('Email hoặc mật khẩu không đúng');
    }
    this.byAccount.clear(acc);
    return this.sign(user);
  }

  async changePassword(userId: string, dto: PasswordDto) {
    if (this.byAccount.blocked(userId)) throw new HttpException('Nhập sai quá nhiều lần. Thử lại sau 15 phút.', 429);
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !(await bcrypt.compare(dto.current, user.password))) {
      this.byAccount.add(userId);
      throw new BadRequestException('Mật khẩu hiện tại không đúng'); // không dùng 401, vì app sẽ hiểu là bị đăng xuất
    }
    if (dto.current === dto.next) throw new BadRequestException('Mật khẩu mới phải khác mật khẩu cũ');
    const next = await this.prisma.user.update({ where: { id: userId }, data: { password: await bcrypt.hash(dto.next, 10) } });
    this.sessions.set(userId, next.password, true);
    return this.sign(next);
  }

  /** Những điểm bảo mật mà chỉ nhìn code không biết được, vì nằm trong cài đặt trên Render */
  async security() {
    const secret = process.env.JWT_SECRET ?? '';
    return {
      users: await this.prisma.user.count(),
      registerOpen: await this.registerOpen(),
      weakSecret: secret.length < 24 || /change-me|secret|appdaovang/i.test(secret),
      cronOpen: !process.env.CRON_SECRET,
      resetLeft: !!process.env.RESET_PASSWORD,
    };
  }

  private sign(u: { id: string; email: string; name: string | null; password: string }) {
    this.sessions.set(u.id, u.password);
    this.hasUser = true;
    return { accessToken: this.jwt.sign({ sub: u.id, email: u.email, v: stamp(u.password) }), user: { id: u.id, email: u.email, name: u.name } };
  }
}
