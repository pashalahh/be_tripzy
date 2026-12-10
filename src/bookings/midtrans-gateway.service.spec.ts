import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import { vi } from 'vitest';
import { MidtransGatewayService } from './midtrans-gateway.service.js';

function buat(env: Record<string, string | undefined>) {
  const config = { get: vi.fn((key: string) => env[key]) } as unknown as ConfigService;
  return new MidtransGatewayService(config);
}

const sign = (orderId: string, status: string, gross: string, key: string) =>
  createHash('sha512').update(orderId + status + gross + key).digest('hex');

describe('MidtransGatewayService', () => {
  it('mode otomatis: tanpa server key = mock; dengan server key = sandbox', () => {
    expect(buat({}).mode).toBe('mock');
    expect(buat({ MIDTRANS_SERVER_KEY: 'SB-Mid-server-xxx' }).mode).toBe('sandbox');
    expect(buat({ MIDTRANS_MODE: 'production', MIDTRANS_SERVER_KEY: 'k' }).mode).toBe('production');
  });

  it('PRODUCTION menolak start jika masih mode mock (mencegah pembayaran palsu)', () => {
    expect(() => buat({ NODE_ENV: 'production' }).onModuleInit()).toThrow(/MIDTRANS/);
    expect(() => buat({ NODE_ENV: 'production', MIDTRANS_MODE: 'mock', MIDTRANS_SERVER_KEY: 'k' }).onModuleInit()).toThrow();
  });

  it('development mode mock boleh start; sandbox tanpa key tidak boleh', () => {
    expect(() => buat({ NODE_ENV: 'development' }).onModuleInit()).not.toThrow();
    expect(() => buat({ MIDTRANS_MODE: 'sandbox' }).onModuleInit()).toThrow();
  });

  describe('verifySignature', () => {
    const gateway = buat({ MIDTRANS_SERVER_KEY: 'SB-Mid-server-rahasia' });
    const body = (over: Record<string, unknown> = {}) => ({
      order_id: 'TRZ-20261220-ABC234-P1',
      status_code: '200',
      gross_amount: '850000.00',
      signature_key: sign('TRZ-20261220-ABC234-P1', '200', '850000.00', 'SB-Mid-server-rahasia'),
      ...over,
    });

    it('tanda tangan benar -> diterima (TC-13 PRD)', () => {
      expect(gateway.verifySignature(body())).toBe(true);
    });

    it('tanda tangan salah -> ditolak (TC-12 PRD)', () => {
      expect(gateway.verifySignature(body({ signature_key: 'palsu' }))).toBe(false);
    });

    it('jumlah dimanipulasi tetapi tanda tangan lama -> ditolak', () => {
      expect(gateway.verifySignature(body({ gross_amount: '1.00' }))).toBe(false);
    });

    it('dibuat dengan kunci lain -> ditolak', () => {
      const forged = sign('TRZ-20261220-ABC234-P1', '200', '850000.00', 'kunci-penyerang');
      expect(gateway.verifySignature(body({ signature_key: forged }))).toBe(false);
    });

    it('kolom wajib kosong atau bukan teks -> ditolak', () => {
      expect(gateway.verifySignature({})).toBe(false);
      expect(gateway.verifySignature(body({ gross_amount: 850000 }))).toBe(false);
    });
  });

  it('mode mock: token palsu unik dan tidak memanggil jaringan', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const gateway = buat({});

    const a = await gateway.createSnapTransaction({ orderId: 'o1', grossAmount: 1000, customer: { name: 'A', email: 'a@a.com' }, expiryMinutes: 60 });
    const b = await gateway.createSnapTransaction({ orderId: 'o2', grossAmount: 1000, customer: { name: 'A', email: 'a@a.com' }, expiryMinutes: 60 });

    expect(a.token).toMatch(/^mock-/);
    expect(a.token).not.toBe(b.token);
    expect(a.redirectUrl).toContain(a.token);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('mode sandbox: mengirim Basic auth dan gross_amount bulat; token diteruskan', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ token: 'tok-123', redirect_url: 'https://x/tok-123' }), { status: 201 }),
    );
    const gateway = buat({ MIDTRANS_SERVER_KEY: 'SB-Mid-server-rahasia' });

    const result = await gateway.createSnapTransaction({
      orderId: 'o1', grossAmount: 850000.4, customer: { name: 'Rani', email: 'r@r.com' }, expiryMinutes: 90,
    });

    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://app.sandbox.midtrans.com/snap/v1/transactions');
    expect((init.headers as Record<string, string>).Authorization).toBe(
      `Basic ${Buffer.from('SB-Mid-server-rahasia:').toString('base64')}`,
    );
    const sent = JSON.parse(init.body as string);
    expect(sent.transaction_details.gross_amount).toBe(850000);
    expect(sent.expiry).toEqual({ unit: 'minute', duration: 90 });
    expect(result.token).toBe('tok-123');
    fetchSpy.mockRestore();
  });

  it('Midtrans menolak -> 502 PAYMENT_GATEWAY_ERROR tanpa membocorkan detail', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"error":"rahasia"}', { status: 401 }));
    const gateway = buat({ MIDTRANS_SERVER_KEY: 'k' });

    await expect(
      gateway.createSnapTransaction({ orderId: 'o1', grossAmount: 1, customer: { name: 'A', email: 'a@a.com' }, expiryMinutes: 5 }),
    ).rejects.toMatchObject({ status: 502 });
    fetchSpy.mockRestore();
  });
});
