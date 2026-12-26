import { Module } from '@nestjs/common';
import { ComputeModule } from '../compute/compute.module';
import { MarketModule } from '../market/market.module';
import { BacktestController } from './backtest.controller';
import { BacktestService } from './backtest.service';

@Module({
  imports: [MarketModule, ComputeModule],
  controllers: [BacktestController],
  providers: [BacktestService],
})
export class BacktestModule {}
