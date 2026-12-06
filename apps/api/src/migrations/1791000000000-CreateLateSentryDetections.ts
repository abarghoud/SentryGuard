import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateLateSentryDetections1791000000000 implements MigrationInterface {
  name = 'CreateLateSentryDetections1791000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "late_sentry_detections" ("vin" character varying(17) NOT NULL, "detected_at" TIMESTAMP WITH TIME ZONE NOT NULL, "received_at" TIMESTAMP WITH TIME ZONE NOT NULL, "claim_id" uuid, "claimed_until" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_348bf0a5278edb9e23f987b4955" PRIMARY KEY ("vin", "detected_at"))`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "late_sentry_detections"`);
  }
}
