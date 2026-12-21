export interface QuietLocations {
  favorites: boolean;
  home: boolean;
  includeBreakIn: boolean;
  work: boolean;
}

export interface QuietLocationFields {
  quiet_at_favorites?: boolean;
  quiet_at_home?: boolean;
  quiet_at_work?: boolean;
  quiet_includes_break_in?: boolean;
}

export const readQuietLocations = (
  vehicle: QuietLocationFields
): QuietLocations => ({
  favorites: vehicle.quiet_at_favorites ?? false,
  home: vehicle.quiet_at_home ?? false,
  includeBreakIn: vehicle.quiet_includes_break_in ?? false,
  work: vehicle.quiet_at_work ?? false,
});

export const toQuietLocationFields = (
  quietLocations: QuietLocations
): Required<QuietLocationFields> => ({
  quiet_at_favorites: quietLocations.favorites,
  quiet_at_home: quietLocations.home,
  quiet_at_work: quietLocations.work,
  quiet_includes_break_in: quietLocations.includeBreakIn,
});

export const toggleQuietLocation = (
  quietLocations: QuietLocations,
  key: keyof QuietLocations
): QuietLocations => ({
  ...quietLocations,
  [key]: !quietLocations[key],
});

export const hasAnyQuietLocation = (quietLocations: QuietLocations): boolean =>
  quietLocations.home || quietLocations.work || quietLocations.favorites;

export const isBreakInExtensionLocked = (
  quietLocations: QuietLocations
): boolean => {
  const hasNoQuietLocation = !hasAnyQuietLocation(quietLocations);
  const isExtensionOff = !quietLocations.includeBreakIn;

  return hasNoQuietLocation && isExtensionOff;
};
