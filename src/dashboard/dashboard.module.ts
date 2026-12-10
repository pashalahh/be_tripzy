import { Module } from '@nestjs/common';
import { DashboardController } from './dashboard.controller.js';
import { AdminDashboardService } from './admin-dashboard.service.js';
import { UserDashboardService } from './user-dashboard.service.js';

@Module({
  controllers: [DashboardController],
  providers: [AdminDashboardService, UserDashboardService],
})
export class DashboardModule {}
