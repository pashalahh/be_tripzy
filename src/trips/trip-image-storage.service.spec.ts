import { mkdtemp, readdir, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { ConfigService } from '@nestjs/config';
import { TripImageStorageService, type PlannedTripImage } from './trip-image-storage.service.js';
import { TripImageType } from './enums/trip-image-type.enum.js';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(8)]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const file = (buffer: Buffer, size = buffer.length) => ({ buffer, size, originalname: 'foto.png' });

describe('TripImageStorageService', () => {
  let dir: string;
  let service: TripImageStorageService;
  const tripsDir = () => join(dir, 'trips');
  const listFiles = async () => readdir(tripsDir()).catch(() => [] as string[]);

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'tripzy-spec-'));
    const config = { get: () => dir } as unknown as ConfigService;
    service = new TripImageStorageService(config);
  });
  afterEach(async () => rm(dir, { recursive: true, force: true }));

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('prepare', () => {
    it('menerima PNG dan JPG, jenis dibaca dari ISI file (bukan nama)', () => {
      const result = service.prepare(TripImageType.GALLERY, [file(PNG), file(JPG)]);
      expect(result.map((r) => r.ext)).toEqual(['png', 'jpg']);
    });

    it('menolak PDF dan file bukan gambar (415)', () => {
      expect(() => service.prepare(TripImageType.GALLERY, [file(Buffer.from('%PDF-1.4'))])).toThrowError(
        expect.objectContaining({ status: 415 }),
      );
      expect(() => service.prepare(TripImageType.GALLERY, [file(Buffer.from('halo dunia'))])).toThrowError(
        expect.objectContaining({ status: 415 }),
      );
    });

    it('menolak file di atas 5 MB (413), tepat 5 MB masih boleh', () => {
      const lima = 5 * 1024 * 1024;
      expect(() => service.prepare(TripImageType.GALLERY, [file(PNG, lima + 1)])).toThrowError(
        expect.objectContaining({ status: 413 }),
      );
      expect(service.prepare(TripImageType.GALLERY, [file(PNG, lima)])).toHaveLength(1);
    });
  });

  describe('plan', () => {
    it('memberi nama acak yang berbeda dan path /uploads/trips/...', () => {
      const planned = service.plan(service.prepare(TripImageType.GALLERY, [file(PNG), file(PNG)]));
      expect(planned[0].fileName).not.toBe(planned[1].fileName);
      expect(planned[0].imagePath).toBe(`/uploads/trips/${planned[0].fileName}`);
      expect(planned[0].fileName).toMatch(/^[0-9a-f-]{36}\.png$/);
    });
  });

  describe('writeAll & removeQuietly', () => {
    it('menulis semua file', async () => {
      const planned = service.plan(service.prepare(TripImageType.GALLERY, [file(PNG), file(JPG)]));
      await service.writeAll(planned);
      expect(await listFiles()).toHaveLength(2);
    });

    it('jika satu file gagal ditulis, file yang SUDAH tertulis dihapus lagi lalu error dilempar', async () => {
      const bagus = service.plan(service.prepare(TripImageType.GALLERY, [file(PNG)]));
      // nama file mengandung subfolder yang tidak ada -> penulisan gagal (ENOENT)
      const rusak: PlannedTripImage = { ...bagus[0], fileName: 'tidak-ada/x.png', imagePath: '/uploads/trips/x.png' };

      await expect(service.writeAll([...bagus, rusak])).rejects.toThrow();
      expect(await listFiles()).toHaveLength(0);
    });

    it('removeQuietly tidak melempar error untuk file yang tidak ada / path kosong', async () => {
      await expect(service.removeQuietly(['/uploads/trips/tidak-ada.png', null, undefined])).resolves.toBeUndefined();
    });

    it('removeQuietly memakai basename: path traversal tidak keluar dari folder trips', async () => {
      const planned = service.plan(service.prepare(TripImageType.GALLERY, [file(PNG)]));
      await service.writeAll(planned);
      await service.removeQuietly([`/uploads/trips/../../${planned[0].fileName}`]);
      expect(await listFiles()).toHaveLength(0);
    });
  });

  describe('resolveFile', () => {
    it('mengembalikan lokasi dan mime; 404 jika file tidak ada', async () => {
      const planned = service.plan(service.prepare(TripImageType.GALLERY, [file(JPG)]));
      await service.writeAll(planned);

      const found = await service.resolveFile(planned[0].imagePath);
      expect(found.mime).toBe('image/jpeg');
      await expect(service.resolveFile('/uploads/trips/hilang.png')).rejects.toMatchObject({ status: 404 });
    });
  });
});
