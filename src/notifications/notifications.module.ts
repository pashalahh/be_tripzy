import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Notification } from './entities/notification.entity.js';
import { NotificationDelivery } from './entities/notification-delivery.entity.js';
import { DeviceToken } from './entities/device-token.entity.js';
import { NotificationsService } from './notifications.service.js';
import { NotificationsController } from './notifications.controller.js';
import { DeviceTokensController } from './device-tokens.controller.js';
import { NotificationOutboxSubscriber } from './notification-outbox.subscriber.js';
import { NotificationDeliveryService } from './notification-delivery.service.js';
import { PushService } from './push.service.js';
import { AdminDeliveriesController } from './admin-deliveries.controller.js';
import { AdminDeliveriesService } from './admin-deliveries.service.js';
import { MailModule } from '../mail/mail.module.js';

@Module({
  imports: [TypeOrmModule.forFeature([Notification, NotificationDelivery, DeviceToken]), MailModule],
  controllers: [NotificationsController, DeviceTokensController, AdminDeliveriesController],
  providers: [NotificationsService, NotificationOutboxSubscriber, NotificationDeliveryService, PushService, AdminDeliveriesService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
