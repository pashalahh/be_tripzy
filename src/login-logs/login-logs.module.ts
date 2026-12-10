import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoginLog } from './entities/login-log.entity.js';
import { LoginLogsService } from './login-logs.service.js';
import { LoginLogsController } from './login-logs.controller.js';

@Module({
  imports: [TypeOrmModule.forFeature([LoginLog])],
  controllers: [LoginLogsController],
  providers: [LoginLogsService],
  exports: [LoginLogsService],
})
export class LoginLogsModule {}
