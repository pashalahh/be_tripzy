import { Injectable, Logger, Optional, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UserService } from '../user/user.service.js';
import { UserRole } from '../user/enums/user-role.enum.js';
import { Category } from '../categories/entities/category.entity.js';
import { Destination } from '../destinations/entities/destination.entity.js';
import { VehicleType } from '../vehicle_types/entities/vehicle-type.entity.js';
import { slugify } from '../common/utils/slug.util.js';
import { RbacSeederService } from '../rbac/rbac-seeder.service.js';

// Berjalan otomatis setiap aplikasi start. Aman dijalankan berulang:
// data yang sudah ada TIDAK dibuat dobel.
@Injectable()
export class SeederService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SeederService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly userService: UserService,
    @InjectRepository(Category)
    private readonly categoryRepository: Repository<Category>,
    @InjectRepository(Destination)
    private readonly destinationRepository: Repository<Destination>,
    @InjectRepository(VehicleType)
    private readonly vehicleTypeRepository: Repository<VehicleType>,
    // Opsional agar tes unit lama tetap berjalan tanpa RBAC
    @Optional() private readonly rbacSeeder?: RbacSeederService,
  ) {}

  async onApplicationBootstrap() {
    await this.seedAdmin();
    // Role/permission bawaan + SUPERADMIN untuk admin pertama (harus SETELAH akun admin dibuat)
    await this.rbacSeeder?.seed();
    await this.seedCategories();
    await this.seedVehicleTypes();
    await this.seedDestinations();
  }

  private async seedAdmin() {
    const email = (this.config.get<string>('ADMIN_EMAIL') ?? 'admin@tripzy.com').toLowerCase();

    if (await this.userService.findByEmail(email)) return;

    // Tidak ada password bawaan: akun admin dengan password yang bisa ditebak = celah keamanan.
    // Isi ADMIN_PASSWORD di .env (min. 8 karakter, ada angka dan simbol), lalu jalankan ulang.
    const password = this.config.get<string>('ADMIN_PASSWORD');
    if (!password) {
      this.logger.warn('ADMIN_PASSWORD belum diisi di .env, akun admin tidak dibuat');
      return;
    }

    await this.userService.create({
      name: this.config.get<string>('ADMIN_NAME') ?? 'Admin Tripzy',
      email,
      phone: this.config.get<string>('ADMIN_PHONE') ?? '081200000000',
      password,
      role: UserRole.ADMIN,
    });
    this.logger.log(`Akun admin dibuat: ${email}`);
  }

  private async seedCategories() {
    const names = [
      'Pegunungan',
      'Pantai',
      'Budaya',
      'Landmark',
      'Alam Bebas',
      'Taman Hiburan',
    ];

    for (const name of names) {
      const exists = await this.categoryRepository.findOne({
        where: { name },
        withDeleted: true,
      });
      if (exists) continue;

      await this.categoryRepository.save(
        this.categoryRepository.create({ name, slug: slugify(name) }),
      );
    }
  }

  private async seedVehicleTypes() {
    // Data contoh. Sesuaikan dengan kendaraan yang sebenarnya.
    const vehicles = [
      { name: 'Bus Besar + Legrest', seatLayout: '2-2', seatCount: 32 },
      { name: 'Bus Besar Reguler', seatLayout: '2-3', seatCount: 50 },
      { name: 'Bus Medium + Legrest', seatLayout: '2-2', seatCount: 35 },
      { name: 'Hiace Commuter', seatLayout: null, seatCount: 14 },
    ];

    for (const vehicle of vehicles) {
      const exists = await this.vehicleTypeRepository.findOne({
        where: { name: vehicle.name },
        withDeleted: true,
      });
      if (exists) continue;

      await this.vehicleTypeRepository.save(this.vehicleTypeRepository.create(vehicle));
    }
  }

  private async seedDestinations() {
    // Data contoh (koordinat perkiraan). Admin bisa menambah/mengubah lewat API.
    const destinations = [
      { name: 'Gunung Bromo', province: 'Jawa Timur', city: 'Probolinggo', latitude: -7.9425, longitude: 112.953, elevation: 2329 },
      { name: 'Kawah Ijen', province: 'Jawa Timur', city: 'Banyuwangi', latitude: -8.0583, longitude: 114.2422, elevation: 2386 },
      { name: 'Candi Borobudur', province: 'Jawa Tengah', city: 'Magelang', latitude: -7.6079, longitude: 110.2038, elevation: 265 },
      { name: 'Dataran Tinggi Dieng', province: 'Jawa Tengah', city: 'Wonosobo', latitude: -7.2095, longitude: 109.9065, elevation: 2093 },
      { name: 'Malioboro', province: 'DI Yogyakarta', city: 'Yogyakarta', latitude: -7.7926, longitude: 110.3658, elevation: 114 },
      { name: 'Pantai Kuta', province: 'Bali', city: 'Badung', latitude: -8.7184, longitude: 115.1686, elevation: 5 },
      { name: 'Pura Tanah Lot', province: 'Bali', city: 'Tabanan', latitude: -8.6212, longitude: 115.0868, elevation: 10 },
    ];

    for (const destination of destinations) {
      const exists = await this.destinationRepository.findOne({
        where: { name: destination.name },
        withDeleted: true,
      });
      if (exists) continue;

      await this.destinationRepository.save(this.destinationRepository.create(destination));
    }
  }
}
