import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ReminderLog } from './entities/reminder-log.entity.js';
import { TripLifecycleService } from './trip-lifecycle.service.js';
import { NotificationsModule } from '../notifications/notifications.module.js';

@Module({
  imports: [TypeOrmModule.forFeature([ReminderLog]), NotificationsModule],
  providers: [TripLifecycleService],
  exports: [TripLifecycleService],
})
export class AutomationModule {}
