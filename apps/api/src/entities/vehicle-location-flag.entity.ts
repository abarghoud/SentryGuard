import { Column, Entity, PrimaryColumn } from 'typeorm';

import { QuietPlace } from '../app/alerts/enums/quiet-place.enum';

@Entity('vehicle_location_flags')
export class VehicleLocationFlag {
  @PrimaryColumn({ type: 'varchar', length: 17 })
  vin!: string;

  @PrimaryColumn({ type: 'varchar', length: 16 })
  place!: QuietPlace;

  @Column({ type: 'boolean', nullable: true })
  is_present!: boolean | null;

  @Column({ type: 'timestamptz' })
  observed_at!: Date;
}
