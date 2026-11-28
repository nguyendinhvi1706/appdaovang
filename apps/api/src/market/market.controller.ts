import { Controller, Get, Param, Query } from '@nestjs/common';
import { MarketService } from './market.service';
import { MacroService } from './macro.service';

@Controller('market')
export class MarketController {
  constructor(private svc: MarketService, private macroSvc: MacroService) {}

  @Get('gold')
  gold() {
    return this.svc.gold();
  }

  @Get('quote/:symbol')
  quote(@Param('symbol') symbol: string) {
    return this.svc.quote(symbol);
  }

  @Get('candles/:symbol')
  candles(@Param('symbol') symbol: string, @Query('interval') interval?: string) {
    const ivs = ['5m', '15m', '30m', '1h', '4h', '1d'];
    const iv = (ivs.includes(interval ?? '') ? interval : '1h') as '5m' | '15m' | '30m' | '1h' | '4h' | '1d';
    return this.svc.candles(symbol, iv);
  }

  /** Chẩn đoán tạm thời: xem trực tiếp Yahoo trả về gì cho từng nguồn nến (spot XAUUSD=X vs
   *  futures GC=F) — dùng để tìm hiểu tại sao nguồn spot thật luôn thất bại. */
  @Get('source/:symbol')
  source(@Param('symbol') symbol: string, @Query('interval') interval?: string) {
    const ivs = ['5m', '15m', '30m', '1h', '4h', '1d'];
    const iv = (ivs.includes(interval ?? '') ? interval : '15m') as '5m' | '15m' | '30m' | '1h' | '4h' | '1d';
    return this.svc.diagnoseCandles(symbol, iv);
  }

  /** Dữ liệu vĩ mô (Tầng 1–2 giáo trình): lợi suất, DXY, surprise, lịch tin */
  @Get('macro')
  macro() {
    return this.macroSvc.snapshot();
  }

  /** Bảng biến động: biên độ theo phiên Á/Âu/Mỹ, theo giờ (giờ VN), ADR, trạng thái biến động */
  @Get('volatility/:symbol')
  volatility(@Param('symbol') symbol: string) {
    return this.svc.volatility(symbol);
  }

  @Get('news')
  news() {
    return this.svc.news();
  }
}
