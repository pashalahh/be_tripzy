import { MigrationInterface, QueryRunner } from "typeorm";

export class AuditHardeningIndexes1798028111179 implements MigrationInterface {
    name = 'AuditHardeningIndexes1798028111179'

    // Menerapkan seluruh perubahan index, partial unique email, dan FK hasil audit Klaster 1-6
    public async up(queryRunner: QueryRunner): Promise<void> {
        // --- Hasil generate TypeORM (sinkronisasi entity Klaster 1-5B) ---
        await queryRunner.query(`ALTER TABLE "trips" DROP CONSTRAINT "FK_1116d5c537aa7d59f8304a1be9e"`);
        await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "UQ_97672ac88f789774dd47f7c8be3"`);
        await queryRunner.query(`CREATE INDEX "IDX_bureaus_verification_status" ON "bureaus" ("verification_status")`);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_users_email_active" ON "users" ("email") WHERE "deleted_at" IS NULL`);
        await queryRunner.query(`CREATE INDEX "IDX_password_reset_tokens_user_created" ON "password_reset_tokens" ("user_id", "created_at")`);
        await queryRunner.query(`CREATE INDEX "IDX_package_benefits_offer" ON "package_benefits" ("offer_id")`);
        await queryRunner.query(`CREATE INDEX "IDX_booking_logs_created" ON "booking_logs" ("created_at")`);
        await queryRunner.query(`CREATE INDEX "IDX_login_logs_created_at" ON "login_logs" ("created_at")`);
        await queryRunner.query(`CREATE INDEX "IDX_refresh_tokens_expires_at" ON "refresh_tokens" ("expires_at")`);
        await queryRunner.query(`CREATE INDEX "IDX_refresh_tokens_user_revoked" ON "refresh_tokens" ("user_id", "revoked")`);
        await queryRunner.query(`ALTER TABLE "trips" ADD CONSTRAINT "FK_1116d5c537aa7d59f8304a1be9e" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);

        // --- Tambahan performa cron/dashboard & FK orphan-guard (Klaster 6B) ---
        // Index untuk cek hapus master kendaraan & pencarian custom trip
        await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_trips_vehicle_type" ON "trips" ("vehicle_type_id")`);
        await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_trips_owner_user" ON "trips" ("owner_user_id") WHERE "owner_user_id" IS NOT NULL`);
        // Partial index untuk cron tutup pendaftaran & penyelesaian trip (TripLifecycleService)
        await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_trips_close_due" ON "trips" ("registration_close_date") WHERE "status" = 'PUBLISHED' AND "deleted_at" IS NULL`);
        await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_trips_return_due" ON "trips" ("return_date") WHERE "status" IN ('PUBLISHED', 'CLOSED') AND "deleted_at" IS NULL`);
        // Partial index untuk antrean refund otomatis & ringkasan dashboard Admin
        await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_bookings_refund_pending" ON "bookings" ("refund_status", "refund_attempts") WHERE "refund_status" = 'PENDING' AND "deleted_at" IS NULL`);
        // Bersihkan baris benefit penawaran yang sudah yatim (orphan) lalu pasang FK ke trip_offers
        await queryRunner.query(`DELETE FROM "package_benefits" pb WHERE pb."offer_id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "trip_offers" o WHERE o."id" = pb."offer_id")`);
        await queryRunner.query(`ALTER TABLE "package_benefits" ADD CONSTRAINT "FK_package_benefits_offer_id" FOREIGN KEY ("offer_id") REFERENCES "trip_offers"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    // Mengembalikan struktur index & constraint ke kondisi sebelum migrasi ini
    public async down(queryRunner: QueryRunner): Promise<void> {
        // --- Rollback tambahan Klaster 6B ---
        await queryRunner.query(`ALTER TABLE "package_benefits" DROP CONSTRAINT IF EXISTS "FK_package_benefits_offer_id"`);
        await queryRunner.query(`DROP INDEX IF EXISTS "public"."IDX_bookings_refund_pending"`);
        await queryRunner.query(`DROP INDEX IF EXISTS "public"."IDX_trips_return_due"`);
        await queryRunner.query(`DROP INDEX IF EXISTS "public"."IDX_trips_close_due"`);
        await queryRunner.query(`DROP INDEX IF EXISTS "public"."IDX_trips_owner_user"`);
        await queryRunner.query(`DROP INDEX IF EXISTS "public"."IDX_trips_vehicle_type"`);

        // --- Rollback hasil generate TypeORM ---
        await queryRunner.query(`ALTER TABLE "trips" DROP CONSTRAINT "FK_1116d5c537aa7d59f8304a1be9e"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_refresh_tokens_user_revoked"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_refresh_tokens_expires_at"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_login_logs_created_at"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_booking_logs_created"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_package_benefits_offer"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_password_reset_tokens_user_created"`);
        await queryRunner.query(`DROP INDEX "public"."UQ_users_email_active"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_bureaus_verification_status"`);
        await queryRunner.query(`ALTER TABLE "users" ADD CONSTRAINT "UQ_97672ac88f789774dd47f7c8be3" UNIQUE ("email")`);
        await queryRunner.query(`ALTER TABLE "trips" ADD CONSTRAINT "FK_1116d5c537aa7d59f8304a1be9e" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
    }
}