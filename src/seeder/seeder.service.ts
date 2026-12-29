import { Injectable, Logger, Optional, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UserService } from '../user/user.service.js';
import { UserRole } from '../user/enums/user-role.enum.js';
import { Category } from '../categories/entities/category.entity.js';
import { Destination } from '../destinations/entities/destination.entity.js';
import { VehicleType } from '../vehicle-types/entities/vehicle-type.entity.js';
import { slugify } from '../common/utils/slug.util.js';
import { RbacSeederService } from '../rbac/rbac-seeder.service.js';
import { SEED_DESTINATIONS } from './destinations.data.js';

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
  let inserted = 0;
  let updated = 0;

  for (const item of SEED_DESTINATIONS) {
    const exists = await this.destinationRepository.findOne({
      where: item.lensClassName
        ? [{ name: item.name }, { lensClassName: item.lensClassName }]
        : { name: item.name },
      withDeleted: true,
    });

    if (exists) {
      // Lengkapi metadata Lens & elevasi pada destinasi lama tanpa mengubah UUID atau merusak trip
      let changed = false;
      if (item.lensClassName && !exists.lensClassName) {
        exists.lensClassName = item.lensClassName;
        exists.isLensSupported = item.isLensSupported;
        changed = true;
      }
      if (exists.elevation === null && item.elevation !== null) {
        exists.elevation = item.elevation;
        changed = true;
      }
      if (changed) {
        await this.destinationRepository.save(exists);
        updated += 1;
      }
      continue;
    }

    await this.destinationRepository.save(this.destinationRepository.create(item));
    inserted += 1;
  }

  if (inserted > 0 || updated > 0) {
    this.logger.log(`Seeder destinasi: ${inserted} ditambah, ${updated} dilengkapi metadata Lens`);
  }
}
}
