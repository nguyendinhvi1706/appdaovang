import { Module } from '@nestjs/common';
import { MarketController } from './market.controller';
import { MarketService } from './market.service';
import { MacroService } from './macro.service';

@Module({
  controllers: [MarketController],
  providers: [MarketService, MacroService],
  exports: [MarketService, MacroService],
})
export class MarketModule {}
