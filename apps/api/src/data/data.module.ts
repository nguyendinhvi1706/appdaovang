import { Module } from '@nestjs/common';
import { ComputeModule } from '../compute/compute.module';
import { MarketModule } from '../market/market.module';
import { DataController } from './data.controller';
import { DataService } from './data.service';
import { IncidentLog } from './incidents';
import { CandleStore } from './store';

@Module({
  imports: [MarketModule, ComputeModule],
  controllers: [DataController],
  providers: [DataService, CandleStore, IncidentLog],
  exports: [DataService, IncidentLog],
})
export class DataModule {}
