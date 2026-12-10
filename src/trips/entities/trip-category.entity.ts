import {
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  type Relation,
} from 'typeorm';
import { Category } from '../../categories/entities/category.entity.js';
import { Trip } from './trip.entity.js';

// Tabel penghubung trips <-> categories (banyak ke banyak). Satu trip: 1 sampai 2 kategori.
// Kunci utamanya GABUNGAN (trip_id + category_id), sehingga pasangan yang sama tidak bisa dobel.
@Entity({ name: 'trip_categories' })
@Index('IDX_trip_categories_category', ['categoryId'])
export class TripCategory {
  @PrimaryColumn({ name: 'trip_id', type: 'uuid' })
  tripId: string;

  @PrimaryColumn({ name: 'category_id', type: 'uuid' })
  categoryId: string;

  @ManyToOne(() => Trip, (trip) => trip.tripCategories, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'trip_id' })
  trip: Relation<Trip>;

  @ManyToOne(() => Category, { nullable: false })
  @JoinColumn({ name: 'category_id' })
  category: Relation<Category>;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
