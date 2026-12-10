import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ChatbotMessage } from './entities/chatbot-message.entity.js';
import { AiController } from './ai.controller.js';
import { ChatbotService } from './chatbot.service.js';
import { LensService } from './lens.service.js';
import { AiClientModule } from './ai-client.module.js';
import { TripsModule } from '../trips/trips.module.js';

@Module({
  imports: [TypeOrmModule.forFeature([ChatbotMessage]), AiClientModule, TripsModule],
  controllers: [AiController],
  providers: [ChatbotService, LensService],
})
export class AiModule {}
