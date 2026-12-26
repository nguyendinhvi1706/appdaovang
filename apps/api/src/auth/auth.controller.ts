import { Body, Controller, Get, HttpCode, Post, Request, UseGuards } from '@nestjs/common';
import { clientIp } from '../common/limit';
import { AuthService } from './auth.service';
import { LoginDto, PasswordDto, RegisterDto } from './auth.dto';
import { JwtAuthGuard } from './jwt-auth.guard';

@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService) {}

  /** Trang đăng nhập hỏi để biết có nên hiện nút đăng ký không */
  @Get('open')
  async open() {
    return { open: await this.auth.registerOpen() };
  }

  @Post('register')
  register(@Body() dto: RegisterDto, @Request() req: any) {
    return this.auth.register(dto, clientIp(req));
  }

  @Post('login')
  login(@Body() dto: LoginDto, @Request() req: any) {
    return this.auth.login(dto, clientIp(req));
  }

  @UseGuards(JwtAuthGuard)
  @Post('password')
  @HttpCode(200)
  password(@Request() req: any, @Body() dto: PasswordDto) {
    return this.auth.changePassword(req.user.id, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Get('security')
  security() {
    return this.auth.security();
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  me(@Request() req: any) {
    return req.user;
  }
}
