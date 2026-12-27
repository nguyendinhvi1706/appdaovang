import { Module } from '@nestjs/common';
import { ComputeModule } from '../compute/compute.module';
import { DataModule } from '../data/data.module';
import { EvaluationController } from './evaluation.controller';
import { EvaluationService } from './evaluation.service';

@Module({ imports: [ComputeModule, DataModule], controllers: [EvaluationController], providers: [EvaluationService], exports: [EvaluationService] })
export class EvaluationModule {}
