import { BookingsService } from './bookings.service.js';

describe('BookingsService.resolvePassengers (pesanan grup)', () => {
  const user = { id: 'u1', name: 'Rani Putri', phone: '081234567890' };
  const service = Object.create(BookingsService.prototype) as BookingsService;
  Object.assign(service, { userRepository: { findOneBy: vi.fn().mockResolvedValue(user) } });
  const names = (count: number) => Array.from({ length: count }, (_, i) => ({ fullName: `Peserta Nyata ${i + 1}` }));

  it('<= 10 orang: wajib lengkap (aturan lama tidak berubah)', async () => {
    await expect(service.resolvePassengers('u1', { participantCount: 4 })).rejects.toMatchObject({ status: 400 });
    await expect(service.resolvePassengers('u1', { participantCount: 4, passengers: names(3) })).rejects.toMatchObject({ status: 400 });
    expect(await service.resolvePassengers('u1', { participantCount: 4, passengers: names(4) })).toHaveLength(4);
  });

  it('1 orang tanpa data: diambil dari profil pemesan', async () => {
    expect(await service.resolvePassengers('u1', { participantCount: 1 })).toEqual([{ fullName: 'Rani Putri', phone: '081234567890' }]);
  });

  it('grup > 10 tanpa data: pemesan menjadi peserta pertama, sisanya "Peserta N"', async () => {
    const list = await service.resolvePassengers('u1', { participantCount: 32 });
    expect(list).toHaveLength(32);
    expect(list[0]).toEqual({ fullName: 'Rani Putri', phone: '081234567890' });
    expect(list[1]).toEqual({ fullName: 'Peserta 2', phone: null });
    expect(list[31].fullName).toBe('Peserta 32');
  });

  it('grup > 10 dengan sebagian data: data nyata dipertahankan, sisanya dilengkapi', async () => {
    const list = await service.resolvePassengers('u1', { participantCount: 15, passengers: names(3) });
    expect(list.slice(0, 3).map((p) => p.fullName)).toEqual(['Peserta Nyata 1', 'Peserta Nyata 2', 'Peserta Nyata 3']);
    expect(list[3].fullName).toBe('Peserta 4');
    expect(list).toHaveLength(15);
  });

  it('data peserta melebihi jumlah -> 400', async () => {
    await expect(service.resolvePassengers('u1', { participantCount: 12, passengers: names(13) })).rejects.toMatchObject({ status: 400 });
  });

  it('booking otomatis (lenient): pemesan jadi peserta pertama berapa pun jumlahnya, termasuk <= 10 orang', async () => {
    const list = await service.resolvePassengers('u1', { participantCount: 4 }, undefined, true);
    expect(list.map((p) => p.fullName)).toEqual(['Rani Putri', 'Peserta 2', 'Peserta 3', 'Peserta 4']);
  });
});
