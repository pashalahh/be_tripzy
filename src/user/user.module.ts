import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserService } from './user.service.js';
import { UserController } from './user.controller.js';
import { ProfileController } from './profile.controller.js';
import { AvatarController } from './avatar.controller.js';
import { UserAvatarService } from './avatar.service.js';
import { User } from './entities/user.entity.js';
import { RefreshTokensModule } from '../refresh-tokens/refresh-tokens.module.js';

@Module({
  imports: [TypeOrmModule.forFeature([User]), RefreshTokensModule],
  // URUTAN PENTING: ProfileController (/users/me) dan AvatarController (/users/me/avatar)
  // harus sebelum UserController (/users/:id)
  controllers: [ProfileController, AvatarController, UserController],
  providers: [UserService, UserAvatarService],
  exports: [UserService],
})
export class UserModule {}
