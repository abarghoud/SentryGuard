import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddQuietLocations1793000000000 implements MigrationInterface {
  name = 'AddQuietLocations1793000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "vehicle_location_flags" ("vin" character varying(17) NOT NULL, "place" character varying(16) NOT NULL, "is_present" boolean, "observed_at" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "PK_vehicle_location_flags_vin_place" PRIMARY KEY ("vin", "place"))`
    );
    await queryRunner.query(`ALTER TABLE "vehicles" ADD "quiet_at_home" boolean NOT NULL DEFAULT false`);
    await queryRunner.query(`ALTER TABLE "vehicles" ADD "quiet_at_work" boolean NOT NULL DEFAULT false`);
    await queryRunner.query(`ALTER TABLE "vehicles" ADD "quiet_at_favorites" boolean NOT NULL DEFAULT false`);
    await queryRunner.query(`ALTER TABLE "vehicles" ADD "quiet_includes_break_in" boolean NOT NULL DEFAULT false`);
    await queryRunner.query(`CREATE TYPE "public"."alert_events_suppression_reason_enum" AS ENUM('muted', 'quiet_location')`);
    await queryRunner.query(`ALTER TABLE "alert_events" ADD "suppression_reason" "public"."alert_events_suppression_reason_enum"`);
    await queryRunner.query(`UPDATE "alert_events" SET "suppression_reason" = 'muted' WHERE "muted" = true`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "alert_events" DROP COLUMN "suppression_reason"`);
    await queryRunner.query(`DROP TYPE "public"."alert_events_suppression_reason_enum"`);
    await queryRunner.query(`ALTER TABLE "vehicles" DROP COLUMN "quiet_includes_break_in"`);
    await queryRunner.query(`ALTER TABLE "vehicles" DROP COLUMN "quiet_at_favorites"`);
    await queryRunner.query(`ALTER TABLE "vehicles" DROP COLUMN "quiet_at_work"`);
    await queryRunner.query(`ALTER TABLE "vehicles" DROP COLUMN "quiet_at_home"`);
    await queryRunner.query(`DROP TABLE "vehicle_location_flags"`);
  }
}
