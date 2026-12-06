import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('late_sentry_detections')
export class LateSentryDetection {
  @PrimaryColumn({ type: 'varchar', length: 17 })
  vin!: string;

  @PrimaryColumn({ type: 'timestamptz' })
  detected_at!: Date;

  @Column({ type: 'timestamptz' })
  received_at!: Date;

  @Column({ type: 'uuid', nullable: true })
  claim_id!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  claimed_until!: Date | null;
}
