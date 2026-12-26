import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { SessionService } from './session.service';

/** Thiếu JWT_SECRET thì máy chủ phải dừng, không được chạy với mật mã ai cũng đọc được trong mã nguồn */
function secret(): string {
  const s = process.env.JWT_SECRET;
  if (!s) throw new Error('Thiếu JWT_SECRET. Đặt biến này trong Render → Environment (hoặc apps/api/.env khi chạy trên máy).');
  return s;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private sessions: SessionService) {
    super({ jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(), secretOrKey: secret(), algorithms: ['HS256'] });
  }

  async validate(payload: { sub: string; email: string; v?: string; iat?: number }) {
    await this.sessions.check(payload);
    return { id: payload.sub, email: payload.email };
  }
}
