import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BureausService } from './bureaus.service.js';
import { BureausController } from './bureaus.controller.js';
import { BureauDocumentsService } from './bureau-documents.service.js';
import { BureauDocumentsController } from './bureau-documents.controller.js';
import { AdminBureausService } from './admin-bureaus.service.js';
import { AdminBureausController } from './admin-bureaus.controller.js';
import { Bureau } from './entities/bureau.entity.js';
import { BureauDocument } from './entities/bureau-document.entity.js';
import { NotificationsModule } from '../notifications/notifications.module.js';

@Module({
  imports: [TypeOrmModule.forFeature([Bureau, BureauDocument]), NotificationsModule],
  controllers: [BureausController, BureauDocumentsController, AdminBureausController],
  providers: [BureausService, BureauDocumentsService, AdminBureausService],
  exports: [BureausService],
})
export class BureausModule {}
