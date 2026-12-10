import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SeederService } from './seeder.service.js';
import { UserModule } from '../user/user.module.js';
import { Category } from '../categories/entities/category.entity.js';
import { Destination } from '../destinations/entities/destination.entity.js';
import { VehicleType } from '../vehicle_types/entities/vehicle-type.entity.js';

@Module({
  imports: [
    UserModule,
    TypeOrmModule.forFeature([Category, Destination, VehicleType]),
  ],
  providers: [SeederService],
})
export class SeederModule {}
