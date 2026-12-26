import { BadRequestException, Controller, Get, Param, Query, ServiceUnavailableException, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { MarketService } from './market.service';
import { MacroService } from './macro.service';

/** Mã giao dịch hợp lệ, VD XAUUSD, USDJPY, GC=F, ^GSPC */
function sym(s: string): string {
  if (!/^[A-Za-z0-9=^.\-]{1,15}$/.test(s)) throw new BadRequestException('Mã giao dịch không hợp lệ');
  return s;
}

const down = () => { throw new ServiceUnavailableException('Nguồn dữ liệu đang lỗi, thử lại sau ít phút'); };

/**
 * Chỉ giá vàng là mở công khai (để dịch vụ ping giữ máy chủ thức). Còn lại phải đăng nhập, vì mỗi lần gọi có thể
 * tốn hạn mức 800 lượt/ngày của nguồn giá, hết hạn mức thì tối đó app không ra được lệnh.
 */
@Controller('market')
export class MarketController {
  constructor(private svc: MarketService, private macroSvc: MacroService) {}

  @Get('gold')
  gold() {
    return this.svc.gold().catch(down);
  }

  @UseGuards(JwtAuthGuard)
  @Get('quote/:symbol')
  quote(@Param('symbol') symbol: string) {
    return this.svc.quote(sym(symbol)).catch(down);
  }

  @UseGuards(JwtAuthGuard)
  @Get('candles/:symbol')
  candles(@Param('symbol') symbol: string, @Query('interval') interval?: string) {
    const ivs = ['5m', '15m', '30m', '1h', '4h', '1d'];
    const iv = (ivs.includes(interval ?? '') ? interval : '1h') as '5m' | '15m' | '30m' | '1h' | '4h' | '1d';
    return this.svc.candles(sym(symbol), iv);
  }

  /** Dữ liệu vĩ mô (Tầng 1–2 giáo trình): lợi suất, DXY, surprise, lịch tin */
  @UseGuards(JwtAuthGuard)
  @Get('macro')
  macro() {
    return this.macroSvc.snapshot();
  }

  /** Bảng biến động: biên độ theo phiên Á/Âu/Mỹ, theo giờ (giờ VN), ADR, trạng thái biến động */
  @UseGuards(JwtAuthGuard)
  @Get('volatility/:symbol')
  volatility(@Param('symbol') symbol: string) {
    return this.svc.volatility(sym(symbol));
  }

  @UseGuards(JwtAuthGuard)
  @Get('news')
  news() {
    return this.svc.news().catch(down);
  }
}
