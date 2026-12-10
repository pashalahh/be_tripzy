import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule, type JwtSignOptions } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { UserModule } from '../user/user.module.js';
import { BureausModule } from '../bureaus/bureaus.module.js';
import { RefreshTokensModule } from '../refresh-tokens/refresh-tokens.module.js';
import { LoginLogsModule } from '../login-logs/login-logs.module.js';
import { MailModule } from '../mail/mail.module.js';
import { PasswordResetToken } from './entities/password-reset-token.entity.js';

@Module({
  imports: [
    UserModule,
    BureausModule,
    RefreshTokensModule,
    LoginLogsModule,
    MailModule,
    TypeOrmModule.forFeature([PasswordResetToken]),
    JwtModule.registerAsync({
      global: true, // JwtService bisa dipakai guard di module mana pun
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_SECRET'),
        signOptions: {
          // Access token PENDEK (15 menit). Perpanjangan lewat refresh token.
          expiresIn: (config.get<string>('JWT_EXPIRES_IN') ??
            '15m') as JwtSignOptions['expiresIn'],
        },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService],
})
export class AuthModule {}
