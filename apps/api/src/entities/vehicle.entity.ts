import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { DEFAULT_ALERT_SOUND } from '../app/alerts/enums/alert-sound.enum';
import {
  BreakInSensitivity,
  DEFAULT_BREAK_IN_REACTION_DELAY_SECONDS,
  DEFAULT_BREAK_IN_SENSITIVITY,
} from '../app/alerts/enums/break-in-sensitivity.enum';
import { OffensiveResponse } from '../app/alerts/enums/offensive-response.enum';

@Entity('vehicles')
@Index(['userId', 'vin'], { unique: true })
@Index(['vin'])
export class Vehicle {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 64 })
  userId!: string;

  @Column({ type: 'varchar', length: 17 })
  vin!: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  display_name?: string;

  @Column({ type: 'boolean', default: false })
  sentry_mode_monitoring_enabled!: boolean;

  @Column({ type: 'boolean', default: false })
  break_in_monitoring_enabled!: boolean;

  @Column({
    type: 'enum',
    enum: OffensiveResponse,
    default: OffensiveResponse.DISABLED,
  })
  break_in_offensive_response!: OffensiveResponse;

  @Column({ type: 'boolean', default: false })
  break_in_auto_sentry_mode_enabled!: boolean;

  @Column({ type: 'varchar', length: 64, default: DEFAULT_ALERT_SOUND })
  sentry_alert_sound!: string;

  @Column({ type: 'varchar', length: 64, default: DEFAULT_ALERT_SOUND })
  break_in_alert_sound!: string;

  @Column({ type: 'enum', enum: BreakInSensitivity, default: DEFAULT_BREAK_IN_SENSITIVITY })
  break_in_sensitivity!: BreakInSensitivity;

  @Column({ type: 'smallint', default: DEFAULT_BREAK_IN_REACTION_DELAY_SECONDS })
  break_in_reaction_delay_seconds!: number;

  @Column({ type: 'boolean', default: false })
  quiet_at_home!: boolean;

  @Column({ type: 'boolean', default: false })
  quiet_at_work!: boolean;

  @Column({ type: 'boolean', default: false })
  quiet_at_favorites!: boolean;

  @Column({ type: 'boolean', default: false })
  quiet_includes_break_in!: boolean;

  @CreateDateColumn()
  created_at!: Date;

  @UpdateDateColumn()
  updated_at!: Date;

  // Relations
  @ManyToOne('User', 'vehicles', { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user!: any;
}
