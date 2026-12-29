import { MigrationInterface, QueryRunner } from "typeorm";

export class AddBureauAiReview1798557575518 implements MigrationInterface {
    name = 'AddBureauAiReview1798557575518'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "bureaus" ADD "ai_review_status" character varying(20)`);
        await queryRunner.query(`ALTER TABLE "bureaus" ADD "ai_review_result" jsonb`);
        await queryRunner.query(`ALTER TABLE "bureaus" ADD "ai_reviewed_at" TIMESTAMP WITH TIME ZONE`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "bureaus" DROP COLUMN "ai_reviewed_at"`);
        await queryRunner.query(`ALTER TABLE "bureaus" DROP COLUMN "ai_review_result"`);
        await queryRunner.query(`ALTER TABLE "bureaus" DROP COLUMN "ai_review_status"`);
    }

}
