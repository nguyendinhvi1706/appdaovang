import { Module } from '@nestjs/common';
import { ComputeModule } from '../compute/compute.module';
import { DataModule } from '../data/data.module';
import { MarketModule } from '../market/market.module';
import { BacktestController } from './backtest.controller';
import { BacktestService } from './backtest.service';

@Module({
  imports: [MarketModule, ComputeModule, DataModule],
  controllers: [BacktestController],
  providers: [BacktestService],
})
export class BacktestModule {}
