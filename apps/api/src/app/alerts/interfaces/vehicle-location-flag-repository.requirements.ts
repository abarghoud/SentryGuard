import { QuietPlace } from '../enums/quiet-place.enum';
import { PlaceObservation, StoredPlaceFlag } from '../quiet-locations/quiet-location.types';

export const vehicleLocationFlagRepositoryRequirementsSymbol = Symbol('VehicleLocationFlagRepositoryRequirements');

export interface VehicleLocationFlagRepositoryRequirements {
  deleteByVin(vin: string): Promise<void>;
  deleteObservedBefore(cutoff: Date): Promise<number>;
  findByVin(vin: string): Promise<StoredPlaceFlag[]>;
  forget(vin: string, places: QuietPlace[]): Promise<void>;
  record(vin: string, observation: PlaceObservation, observedAt: Date): Promise<void>;
}
