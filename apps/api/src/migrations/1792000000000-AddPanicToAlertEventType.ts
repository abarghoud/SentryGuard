import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPanicToAlertEventType1792000000000 implements MigrationInterface {
  name = 'AddPanicToAlertEventType1792000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TYPE "public"."alert_events_type_enum" ADD VALUE 'panic'`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "alert_events" WHERE "type" = 'panic'`);
    await queryRunner.query(`ALTER TYPE "public"."alert_events_type_enum" RENAME TO "alert_events_type_enum_old"`);
    await queryRunner.query(`CREATE TYPE "public"."alert_events_type_enum" AS ENUM ('break_in', 'sentry')`);
    await queryRunner.query(
      `ALTER TABLE "alert_events" ALTER COLUMN "type" TYPE "public"."alert_events_type_enum" USING "type"::text::"public"."alert_events_type_enum"`
    );
    await queryRunner.query(`DROP TYPE "public"."alert_events_type_enum_old"`);
  }
}
