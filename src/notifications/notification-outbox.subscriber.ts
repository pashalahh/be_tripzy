import { Injectable } from '@nestjs/common';
import { DataSource, type EntitySubscriberInterface, type InsertEvent } from 'typeorm';
import { Notification } from './entities/notification.entity.js';
import { NotificationDelivery } from './entities/notification-delivery.entity.js';
import { DeliveryChannel } from './enums/delivery.enums.js';
import { NotificationType } from './enums/notification-type.enum.js';

// Jenis notifikasi yang JUGA dikirim lewat email. Sisanya (mis. chat, request baru ke semua Biro)
// cukup push dan lonceng di aplikasi, supaya kotak masuk email pengguna tidak dibanjiri.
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

// Setiap kali sebuah notifikasi DISIMPAN, baris "kotak keluar" untuk email/push ikut disimpan
// lewat manager YANG SAMA. Jika transaksinya rollback, baris kotak keluar ikut batal.
// Pengiriman sungguhan dilakukan terpisah oleh NotificationDeliveryService setelah commit.
@Injectable()
export class NotificationOutboxSubscriber implements EntitySubscriberInterface<Notification> {
  constructor(dataSource: DataSource) {
    dataSource.subscribers.push(this);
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
