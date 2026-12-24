import { Injectable } from '@nestjs/common';
import { DataSource, type EntitySubscriberInterface, type InsertEvent } from 'typeorm';
import { Notification } from './entities/notification.entity.js';
import { NotificationDelivery } from './entities/notification-delivery.entity.js';
import { DeliveryChannel } from './enums/delivery.enums.js';
import { NotificationType } from './enums/notification-type.enum.js';

export const EMAIL_TYPES: ReadonlySet<NotificationType> = new Set([
  NotificationType.PAYMENT_PAID,
  NotificationType.BOOKING_NEW,
  NotificationType.BOOKING_EXPIRED,
  NotificationType.BOOKING_CANCELLED,
  NotificationType.REFUND_UPDATE,
  NotificationType.TRIP_REMINDER,
  NotificationType.RATE_REMINDER,
  NotificationType.OFFER_NEW,
  NotificationType.OFFER_ACCEPTED,
  NotificationType.OFFER_REJECTED,
  NotificationType.BIRO_VERIFIED,
  NotificationType.BIRO_REJECTED,
  NotificationType.TRIP_HIDDEN,
  NotificationType.TRIP_UNHIDDEN,
]);

export function channelsFor(type: NotificationType): DeliveryChannel[] {
  return EMAIL_TYPES.has(type) ? [DeliveryChannel.EMAIL, DeliveryChannel.PUSH] : [DeliveryChannel.PUSH];
}

@Injectable()
export class NotificationOutboxSubscriber implements EntitySubscriberInterface<Notification> {
  constructor(dataSource: DataSource) {
    if (!dataSource.subscribers.includes(this)) {
      dataSource.subscribers.push(this);
    }
  }

  listenTo() {
    return Notification;
  }

  async afterInsert(event: InsertEvent<Notification>): Promise<void> {
    const notification = event.entity;
    if (!notification?.id) return;

    await event.manager
      .createQueryBuilder()
      .insert()
      .into(NotificationDelivery)
      .values(channelsFor(notification.type).map((channel) => ({ notificationId: notification.id, channel })))
      .orIgnore()
      .execute();
  }
}