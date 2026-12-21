import { QuietPlace } from '../enums/quiet-place.enum';
import { PlaceObservations } from './place-observations';
import { FlagFreshness, StoredPlaceFlag } from './quiet-location.types';
import { ALL_QUIET_PLACES } from './quiet-place.config';

export class VehiclePlacePresence {
  constructor(
    private readonly storedFlags: StoredPlaceFlag[],
    private readonly observations: PlaceObservations,
    private readonly freshness: FlagFreshness
  ) {}

  public listPresentPlaces(): QuietPlace[] {
    return ALL_QUIET_PLACES.filter((place) => this.isPresentAt(place));
  }

  private isPresentAt(place: QuietPlace): boolean {
    const observedPresence = this.observations.findPresence(place);

    if (observedPresence !== null) {
      return observedPresence;
    }

    const storedPresence = this.findStoredPresence(place);

    return storedPresence === true;
  }

  private findStoredPresence(place: QuietPlace): boolean | null {
    const storedFlag = this.storedFlags.find((flag) => flag.place === place);

    if (!storedFlag || !this.isUsable(storedFlag)) {
      return null;
    }

    return storedFlag.isPresent;
  }

  private isUsable(storedFlag: StoredPlaceFlag): boolean {
    const ageMs = this.observations.observedAt.getTime() - storedFlag.observedAt.getTime();
    const isObservedAroundOrBeforeTheMessage = ageMs >= -this.freshness.lateFlagToleranceMs;
    const isFresh = ageMs <= this.freshness.maxFlagAgeMs;

    return isObservedAroundOrBeforeTheMessage && isFresh;
  }
}
