import { VehicleOwner } from './vehicle-owner.types';

export const vehicleOwnerRepositoryRequirementsSymbol = Symbol('VehicleOwnerRepositoryRequirements');

export interface VehicleOwnerRepositoryRequirements {
  findOwnersByVin(vin: string): Promise<VehicleOwner[]>;
}
