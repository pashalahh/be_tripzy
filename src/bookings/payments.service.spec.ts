import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import { createHash } from 'crypto';
import { DataSource } from 'typeorm';
import { vi } from 'vitest';
import { PaymentsService } from './payments.service.js';
import { BookingLogsService } from './booking-logs.service.js';
import { MidtransGatewayService } from './midtrans-gateway.service.js';
import { Booking } from './entities/booking.entity.js';
import { Payment } from './entities/payment.entity.js';
import { BookingStatus, PaymentStatus, RefundStatus } from './enums/booking.enums.js';
import { Trip } from '../trips/entities/trip.entity.js';
import { TripSeatsService } from '../trips/trip-seats.service.js';
import { Bureau } from '../bureaus/entities/bureau.entity.js';
import { User } from '../user/entities/user.entity.js';
import { NotificationsService } from '../notifications/notifications.service.js';

type Mock = ReturnType<typeof vi.fn>;
const SERVER_KEY = 'SB-Mid-server-test';

describe('PaymentsService', () => {
  let service: PaymentsService;
  let gateway: MidtransGatewayService;

  const repos = new Map<unknown, Record<string, Mock>>();
  const repo = (entity: unknown) => {
    if (!repos.has(entity)) {
      repos.set(entity, {
        find: vi.fn().mockResolvedValue([]),
        findOne: vi.fn(),
        findOneBy: vi.fn(),
        create: vi.fn((x) => ({ ...x })),
        save: vi.fn(async (x) => ({ id: 'p-new', ...x })),
        update: vi.fn(),
      });
    }
    return repos.get(entity)!;
  };
  const manager = { getRepository: vi.fn((e: unknown) => repo(e)) };
  const dataSource = { transaction: vi.fn((cb: (m: unknown) => unknown) => cb(manager)) };
  const seats = { countReserved: vi.fn() };
  const logs = { record: vi.fn() };
  const notifications = { create: vi.fn() };
  const env: Record<string, string | undefined> = {};

  let booking: Record<string, any>;
  let payment: Record<string, any>;
  const trip = { id: 't1', title: 'Bromo Sunrise', capacity: 10, bureauId: 'bureau-1' };

  // Pemberitahuan dari Midtrans, ditandatangani dengan Server Key seperti aslinya
  const signed = (over: Record<string, unknown> = {}) => {
    const body: Record<string, unknown> = {
      order_id: 'TRZ-20261220-ABC234-P1', status_code: '200', gross_amount: '1700000.00',
      transaction_status: 'settlement', payment_type: 'bank_transfer', ...over,
    };
    body.signature_key = createHash('sha512')
      .update(String(body.order_id) + String(body.status_code) + String(body.gross_amount) + SERVER_KEY)
      .digest('hex');
    return body;
  };

  beforeEach(async () => {
    repos.clear();
    vi.clearAllMocks();
    dataSource.transaction.mockImplementation((cb: (m: unknown) => unknown) => cb(manager));
    env.MIDTRANS_SERVER_KEY = SERVER_KEY;
    env.MIDTRANS_MODE = 'mock'; // tanpa jaringan, tetapi pemeriksaan tanda tangan tetap sungguhan

    booking = {
      id: 'b1', userId: 'u1', tripId: 't1', bookingCode: 'TRZ-20261220-ABC234', status: BookingStatus.PENDING_PAYMENT,
      participantCount: 2, totalAmount: 1700000, expiresAt: new Date(Date.now() + 3600_000), paidAt: null, refundStatus: RefundStatus.NONE,
    };
    payment = { id: 'p1', bookingId: 'b1', orderId: 'TRZ-20261220-ABC234-P1', amount: 1700000, status: PaymentStatus.PENDING, snapToken: 'mock-token' };

    repo(Payment).findOneBy.mockImplementation(async () => payment);
    repo(Payment).findOne.mockImplementation(async () => payment);
    repo(Booking).findOneBy.mockImplementation(async () => booking);
    repo(Booking).findOne.mockImplementation(async () => booking);
    repo(Trip).findOne.mockResolvedValue(trip);
    repo(Bureau).findOneBy.mockResolvedValue({ userId: 'biro-user' });
    seats.countReserved.mockResolvedValue(0);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentsService,
        MidtransGatewayService,
        { provide: getRepositoryToken(Booking), useValue: repo(Booking) },
        { provide: getRepositoryToken(Payment), useValue: repo(Payment) },
        { provide: getRepositoryToken(User), useValue: repo(User) },
        { provide: DataSource, useValue: dataSource },
        { provide: TripSeatsService, useValue: seats },
        { provide: BookingLogsService, useValue: logs },
        { provide: NotificationsService, useValue: notifications },
        { provide: ConfigService, useValue: { get: (k: string) => env[k] } },
      ],
    }).compile();
    service = module.get(PaymentsService);
    gateway = module.get(MidtransGatewayService);
  });

  const errorOf = async (promise: Promise<unknown>) => {
    try {
      await promise;
    } catch (error) {
      return error as { status: number; getResponse: () => Record<string, string> };
    }
    throw new Error('Seharusnya melempar error, tetapi berhasil');
  };

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  // ===================== WEBHOOK =====================
  describe('handleNotification', () => {
    it('tanda tangan SALAH -> 403 INVALID_SIGNATURE dan tidak ada yang berubah (TC-12)', async () => {
      const body = { ...signed(), signature_key: 'palsu' };

      const error = await errorOf(service.handleNotification(body));

      expect(error.status).toBe(403);
      expect(error.getResponse()).toMatchObject({ errorCode: 'INVALID_SIGNATURE' });
      expect(booking.status).toBe(BookingStatus.PENDING_PAYMENT);
      expect(payment.status).toBe(PaymentStatus.PENDING);
    });

    it('tanda tangan dibuat dengan kunci penyerang -> ditolak', async () => {
      const body = signed();
      body.signature_key = createHash('sha512').update('x' + 'kunci-lain').digest('hex');

      expect((await errorOf(service.handleNotification(body))).status).toBe(403);
    });

    it('kolom wajib tidak ada -> 400', async () => {
      expect((await errorOf(service.handleNotification({ order_id: 'x' }))).status).toBe(400);
    });

    it('order tidak dikenal (tanda tangan valid) -> dijawab OK tanpa error agar Midtrans tidak mengulang', async () => {
      repo(Payment).findOneBy.mockResolvedValue(null);

      const result = await service.handleNotification(signed({ order_id: 'payment_notif_test_123' }));

      expect(result.message).toContain('Diabaikan');
    });

    it('settlement: pembayaran lunas, pesanan PAID, log, notifikasi ke Wisatawan dan Biro (TC-10)', async () => {
      const result = await service.handleNotification(signed());

      expect(result).toMatchObject({ status: PaymentStatus.SETTLEMENT });
      expect(payment.status).toBe(PaymentStatus.SETTLEMENT);
      expect(payment.paymentMethod).toBe('bank_transfer');
      expect(payment.rawNotification).not.toHaveProperty('signature_key'); // tidak disimpan
      expect(booking.status).toBe(BookingStatus.PAID);
      expect(booking.paidAt).toBeInstanceOf(Date);
      expect(logs.record).toHaveBeenCalledWith(manager, expect.objectContaining({ fromStatus: 'PENDING_PAYMENT', toStatus: 'PAID' }));
      const types = notifications.create.mock.calls.map((c) => c[0].type);
      expect(types).toEqual(['PAYMENT_PAID', 'BOOKING_NEW']);
      expect(notifications.create.mock.calls[0][0].userId).toBe('u1');
      expect(notifications.create.mock.calls[1][0].userId).toBe('biro-user');
    });

    it('pemberitahuan yang SAMA diterima 3 kali tetap hanya mengubah sekali (idempotent, TC-13)', async () => {
      await service.handleNotification(signed());
      await service.handleNotification(signed());
      await service.handleNotification(signed());

      expect(booking.status).toBe(BookingStatus.PAID);
      expect(logs.record).toHaveBeenCalledTimes(1);
      expect(notifications.create).toHaveBeenCalledTimes(2); // 1 Wisatawan + 1 Biro, bukan 6
    });

    it('jumlah dibayar tidak sama dengan tagihan -> TIDAK dianggap lunas', async () => {
      await service.handleNotification(signed({ gross_amount: '1000.00' }));

      expect(payment.status).toBe(PaymentStatus.PENDING);
      expect(booking.status).toBe(BookingStatus.PENDING_PAYMENT);
    });

    it('bayar SETELAH pesanan hangus -> pesanan TIDAK dihidupkan, uang dicatat refund 100%', async () => {
      booking.status = BookingStatus.EXPIRED;
      payment.status = PaymentStatus.EXPIRED;

      await service.handleNotification(signed());

      expect(booking.status).toBe(BookingStatus.EXPIRED);
      expect(booking).toMatchObject({ refundAmount: 1700000, refundStatus: RefundStatus.PENDING });
      expect(payment.status).toBe(PaymentStatus.SETTLEMENT);
      expect(notifications.create).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'u1', type: 'REFUND_UPDATE' }),
        manager,
      );
    });

    it('bayar SETELAH pesanan dibatalkan -> refund 100% juga, status tetap CANCELLED', async () => {
      booking.status = BookingStatus.CANCELLED;
      payment.status = PaymentStatus.EXPIRED;

      await service.handleNotification(signed());

      expect(booking.status).toBe(BookingStatus.CANCELLED);
      expect(booking.refundStatus).toBe(RefundStatus.PENDING);
    });

    it('refund yang sudah berjalan tidak ditimpa oleh pembayaran terlambat', async () => {
      booking.status = BookingStatus.CANCELLED;
      booking.refundStatus = RefundStatus.PENDING;
      booking.refundAmount = 850000;
      payment.status = PaymentStatus.EXPIRED;

      await service.handleNotification(signed());

      expect(booking.refundAmount).toBe(850000);
    });

    it('batas bayar baru lewat (penjadwal belum jalan) dan kursi MASIH ada -> tetap PAID', async () => {
      booking.expiresAt = new Date(Date.now() - 30_000);
      seats.countReserved.mockResolvedValue(5); // 5 + 2 <= 10

      await service.handleNotification(signed());

      expect(seats.countReserved).toHaveBeenCalledWith('t1', manager, 'b1');
      expect(booking.status).toBe(BookingStatus.PAID);
    });

    it('batas bayar baru lewat dan kursi SUDAH diberikan ke orang lain -> tidak PAID, refund 100% (tanpa kursi dobel)', async () => {
      booking.expiresAt = new Date(Date.now() - 30_000);
      seats.countReserved.mockResolvedValue(9); // 9 + 2 > 10

      await service.handleNotification(signed());

      expect(booking.status).toBe(BookingStatus.EXPIRED);
      expect(booking.refundStatus).toBe(RefundStatus.PENDING);
    });

    it('pembayaran GANDA pada pesanan yang sudah lunas -> dicatat di log untuk refund manual', async () => {
      booking.status = BookingStatus.PAID;

      await service.handleNotification(signed());

      expect(booking.status).toBe(BookingStatus.PAID);
      expect(logs.record).toHaveBeenCalledWith(manager, expect.objectContaining({ note: expect.stringContaining('GANDA') }));
    });

    it('expire/deny hanya mengubah pembayaran, bukan pesanan (penjadwal yang menghanguskan pesanan)', async () => {
      await service.handleNotification(signed({ transaction_status: 'expire', status_code: '407' }));

      expect(payment.status).toBe(PaymentStatus.EXPIRED);
      expect(booking.status).toBe(BookingStatus.PENDING_PAYMENT);
    });

    it('deny -> pembayaran FAILED sehingga pengguna boleh mencoba lagi', async () => {
      await service.handleNotification(signed({ transaction_status: 'deny', status_code: '202' }));

      expect(payment.status).toBe(PaymentStatus.FAILED);
    });

    it('pembayaran yang sudah lunas tidak bisa "diturunkan" oleh pemberitahuan expire yang telat', async () => {
      payment.status = PaymentStatus.SETTLEMENT;

      await service.handleNotification(signed({ transaction_status: 'expire', status_code: '407' }));

      expect(payment.status).toBe(PaymentStatus.SETTLEMENT);
    });

    it('status pending hanya mencatat; refund dari Midtrans diabaikan (refund diurus Admin)', async () => {
      await service.handleNotification(signed({ transaction_status: 'pending', status_code: '201' }));
      expect(payment.status).toBe(PaymentStatus.PENDING);

      await service.handleNotification(signed({ transaction_status: 'refund' }));
      expect(payment.status).toBe(PaymentStatus.PENDING);
      expect(booking.status).toBe(BookingStatus.PENDING_PAYMENT);
    });

    it('kunci transaksi diambil berurutan trip -> pesanan -> pembayaran (mencegah deadlock)', async () => {
      const order: string[] = [];
      repo(Trip).findOne.mockImplementation(async () => (order.push('trip'), trip));
      repo(Booking).findOne.mockImplementation(async () => (order.push('booking'), booking));
      repo(Payment).findOne.mockImplementation(async () => (order.push('payment'), payment));

      await service.handleNotification(signed());

      expect(order.slice(0, 3)).toEqual(['trip', 'booking', 'payment']);
    });
  });

  // ===================== MEMBUAT PEMBAYARAN =====================
  describe('createPayment', () => {
    const snap = vi.fn();
    beforeEach(() => {
      snap.mockReset().mockResolvedValue({ token: 'tok-1', redirectUrl: 'https://snap/tok-1' });
      vi.spyOn(gateway, 'createSnapTransaction').mockImplementation(snap);
      repo(Payment).find.mockResolvedValue([]);
      repo(User).findOneBy.mockResolvedValue({ name: 'Rani', email: 'rani@email.com', phone: '081234567890' });
    });

    it('pesanan orang lain / tidak ada -> 404', async () => {
      repo(Booking).findOne.mockResolvedValue(null);
      expect((await errorOf(service.createPayment('u-lain', 'b1'))).status).toBe(404);
    });

    it('sudah dibayar atau sudah hangus -> 409', async () => {
      booking.status = BookingStatus.PAID;
      expect((await errorOf(service.createPayment('u1', 'b1'))).status).toBe(409);

      booking.status = BookingStatus.EXPIRED;
      expect((await errorOf(service.createPayment('u1', 'b1'))).getResponse()).toMatchObject({ errorCode: 'BOOKING_EXPIRED' });
    });

    it('batas waktu sudah lewat -> 409 BOOKING_EXPIRED (TC-10)', async () => {
      booking.expiresAt = new Date(Date.now() - 1000);
      expect((await errorOf(service.createPayment('u1', 'b1'))).getResponse()).toMatchObject({ errorCode: 'BOOKING_EXPIRED' });
    });

    it('membuat pembayaran: order id, jumlah dari pesanan, token Snap, masa berlaku sisa waktu', async () => {
      booking.expiresAt = new Date(Date.now() + 90 * 60_000 + 5_000); // 90 menit lebih sedikit

      const result = await service.createPayment('u1', 'b1');

      const created = repo(Payment).save.mock.calls[0][0];
      expect(created).toMatchObject({ bookingId: 'b1', orderId: 'TRZ-20261220-ABC234-P1', amount: 1700000, status: 'PENDING' });
      expect(snap).toHaveBeenCalledWith(expect.objectContaining({ orderId: 'TRZ-20261220-ABC234-P1', grossAmount: 1700000, expiryMinutes: 90 }));
      expect(repo(Payment).update).toHaveBeenCalledWith({ id: 'p-new' }, { snapToken: 'tok-1' });
      expect(result).toMatchObject({ snapToken: 'tok-1', orderId: 'TRZ-20261220-ABC234-P1', amount: 1700000 });
      expect(result.redirectUrl).toContain('tok-1');
    });

    it('masih ada tagihan yang berjalan -> dipakai lagi (tidak membuat tagihan ganda)', async () => {
      repo(Payment).find.mockResolvedValue([{ ...payment, snapToken: 'tok-lama' }]);

      const result = await service.createPayment('u1', 'b1');

      expect(snap).not.toHaveBeenCalled();
      expect(repo(Payment).save).not.toHaveBeenCalled();
      expect(result.snapToken).toBe('tok-lama');
    });

    it('tagihan sedang disiapkan (belum ada token) -> 409 PAYMENT_IN_PROGRESS', async () => {
      repo(Payment).find.mockResolvedValue([{ ...payment, snapToken: null }]);
      expect((await errorOf(service.createPayment('u1', 'b1'))).getResponse()).toMatchObject({ errorCode: 'PAYMENT_IN_PROGRESS' });
    });

    it('percobaan sebelumnya gagal -> order id baru P2', async () => {
      repo(Payment).find.mockResolvedValue([{ ...payment, status: PaymentStatus.FAILED }]);

      await service.createPayment('u1', 'b1');

      expect(repo(Payment).save.mock.calls[0][0].orderId).toBe('TRZ-20261220-ABC234-P2');
    });

    it('Midtrans bermasalah -> percobaan ditandai FAILED agar bisa dicoba lagi, error diteruskan', async () => {
      snap.mockRejectedValue(Object.assign(new Error('gateway'), { status: 502 }));

      const error = await errorOf(service.createPayment('u1', 'b1'));

      expect(error.status).toBe(502);
      expect(repo(Payment).update).toHaveBeenCalledWith({ id: 'p-new' }, { status: PaymentStatus.FAILED });
    });
  });

  // ===================== STATUS (POLLING) =====================
  describe('getPaymentStatus', () => {
    it('pesanan orang lain -> 404', async () => {
      repo(Booking).findOneBy.mockResolvedValue(null);
      expect((await errorOf(service.getPaymentStatus('u-lain', 'b1'))).status).toBe(404);
    });

    it('mode mock tidak menanyakan ke Midtrans; SETTLEMENT tampil PAID', async () => {
      const remote = vi.spyOn(gateway, 'getTransactionStatus');
      payment.status = PaymentStatus.SETTLEMENT;
      booking.status = BookingStatus.PAID;

      const result = await service.getPaymentStatus('u1', 'b1');

      expect(remote).not.toHaveBeenCalled();
      expect(result).toMatchObject({ bookingStatus: 'PAID', paymentStatus: 'PAID', orderId: 'TRZ-20261220-ABC234-P1' });
    });

    it('webhook tidak sampai: status ditanyakan langsung ke Midtrans lalu diterapkan (cadangan)', async () => {
      env.MIDTRANS_MODE = 'sandbox';
      vi.spyOn(gateway, 'getTransactionStatus').mockResolvedValue({
        transaction_status: 'settlement', gross_amount: '1700000.00', payment_type: 'qris',
      });

      const result = await service.getPaymentStatus('u1', 'b1');

      expect(booking.status).toBe(BookingStatus.PAID);
      expect(result.bookingStatus).toBe('PAID');
    });

    it('tampil EXPIRED jika batas lewat walau penjadwal belum mengubah baris', async () => {
      booking.expiresAt = new Date(Date.now() - 1000);

      const result = await service.getPaymentStatus('u1', 'b1');

      expect(result.bookingStatus).toBe(BookingStatus.EXPIRED);
      expect(result.secondsLeft).toBe(0);
    });
  });
});
