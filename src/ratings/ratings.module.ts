import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Rating } from './entities/rating.entity.js';
import { RatingsService } from './ratings.service.js';
import { RatingsController } from './ratings.controller.js';
import { BureauRatingsController } from './bureau-ratings.controller.js';
import { AdminRatingsController } from './admin-ratings.controller.js';
import { BureausModule } from '../bureaus/bureaus.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';

@Module({
  imports: [TypeOrmModule.forFeature([Rating]), BureausModule, NotificationsModule],
  controllers: [RatingsController, BureauRatingsController, AdminRatingsController],
  providers: [RatingsService],
  exports: [RatingsService],
})
export class RatingsModule {}
