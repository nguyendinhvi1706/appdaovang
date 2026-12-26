import { Module } from '@nestjs/common';
import { MulterModule } from '@nestjs/platform-express';
import { uploadOptions } from '../files/files.service';
import { JournalController } from './journal.controller';
import { JournalService } from './journal.service';

@Module({
  imports: [MulterModule.register(uploadOptions)],
  controllers: [JournalController],
  providers: [JournalService],
})
export class JournalModule {}
