import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, LessThan, Repository } from 'typeorm';

import { VehicleLocationFlag } from '../../../entities/vehicle-location-flag.entity';
import { QuietPlace } from '../enums/quiet-place.enum';
import { VehicleLocationFlagRepositoryRequirements } from '../interfaces/vehicle-location-flag-repository.requirements';
import { PlaceObservation, StoredPlaceFlag } from './quiet-location.types';

@Injectable()
export class VehicleLocationFlagRepository implements VehicleLocationFlagRepositoryRequirements {
  constructor(
    @InjectRepository(VehicleLocationFlag)
    private readonly flagRepository: Repository<VehicleLocationFlag>
  ) {}

  public async record(vin: string, observation: PlaceObservation, observedAt: Date): Promise<void> {
    const flag = { is_present: observation.isPresent, observed_at: observedAt };

    await this.flagRepository
      .createQueryBuilder()
      .insert()
      .values({ ...flag, place: observation.place, vin })
      .orIgnore()
      .execute();
    await this.flagRepository.update({ observed_at: LessThan(observedAt), place: observation.place, vin }, flag);
  }

  public async findByVin(vin: string): Promise<StoredPlaceFlag[]> {
    const flags = await this.flagRepository.find({ where: { vin } });

    return flags.map((flag) => ({ isPresent: flag.is_present, observedAt: flag.observed_at, place: flag.place }));
  }

  public async forget(vin: string, places: QuietPlace[]): Promise<void> {
    await this.flagRepository.update({ place: In(places), vin }, { is_present: null });
  }

  public async deleteObservedBefore(cutoff: Date): Promise<number> {
    const result = await this.flagRepository.delete({ observed_at: LessThan(cutoff) });

    return result.affected ?? 0;
  }
}
