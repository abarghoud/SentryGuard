import { AlertEventType } from '../../../entities/alert-event.entity';
import { QuietPlace } from '../enums/quiet-place.enum';
import { QuietLocationSettings } from './quiet-location.types';
import { ALL_QUIET_PLACES } from './quiet-place.config';

type QuietPlaceSetting = 'quiet_at_favorites' | 'quiet_at_home' | 'quiet_at_work';

export class QuietLocationPreferences {
  private static readonly placeSettings: Record<QuietPlace, QuietPlaceSetting> = {
    [QuietPlace.Favorite]: 'quiet_at_favorites',
    [QuietPlace.Home]: 'quiet_at_home',
    [QuietPlace.Work]: 'quiet_at_work',
  };

  constructor(private readonly settings: QuietLocationSettings) {}

  public listPlaces(): QuietPlace[] {
    return ALL_QUIET_PLACES.filter((place) => this.isQuietAt(place));
  }

  public canPause(alertType: AlertEventType): boolean {
    const hasQuietPlace = this.listPlaces().length > 0;

    return hasQuietPlace && this.covers(alertType);
  }

  public pauses(alertType: AlertEventType, presentPlaces: QuietPlace[]): boolean {
    const quietPlaces = this.listPlaces();
    const isAtQuietPlace = quietPlaces.some((place) => presentPlaces.includes(place));

    return isAtQuietPlace && this.covers(alertType);
  }

  private isQuietAt(place: QuietPlace): boolean {
    const placeSetting = QuietLocationPreferences.placeSettings[place];

    return this.settings[placeSetting];
  }

  private covers(alertType: AlertEventType): boolean {
    const isSentryAlert = alertType === AlertEventType.Sentry;
    const isIncludedBreakIn = alertType === AlertEventType.BreakIn && this.settings.quiet_includes_break_in;

    return isSentryAlert || isIncludedBreakIn;
  }
}
