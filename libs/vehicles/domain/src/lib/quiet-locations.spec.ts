import {
  hasAnyQuietLocation,
  isBreakInExtensionLocked,
  QuietLocations,
  readQuietLocations,
  toggleQuietLocation,
  toQuietLocationFields,
} from './quiet-locations';

describe('The quiet locations rules', () => {
  const fakeQuietLocations: QuietLocations = {
    favorites: false,
    home: true,
    includeBreakIn: true,
    work: false,
  };
  const noQuietLocation: QuietLocations = {
    favorites: false,
    home: false,
    includeBreakIn: false,
    work: false,
  };

  describe('The readQuietLocations() function', () => {
    describe('When the vehicle has no quiet location fields', () => {
      it('should default every flag to false', () => {
        expect(readQuietLocations({})).toStrictEqual(noQuietLocation);
      });
    });

    describe('When the vehicle has quiet location fields', () => {
      it('should map them to quiet locations', () => {
        expect(
          readQuietLocations(toQuietLocationFields(fakeQuietLocations))
        ).toStrictEqual(fakeQuietLocations);
      });
    });
  });

  describe('The toQuietLocationFields() function', () => {
    it('should map quiet locations to the vehicle fields', () => {
      expect(toQuietLocationFields(fakeQuietLocations)).toStrictEqual({
        quiet_at_favorites: false,
        quiet_at_home: true,
        quiet_at_work: false,
        quiet_includes_break_in: true,
      });
    });
  });

  describe('The toggleQuietLocation() function', () => {
    it('should flip only the requested flag', () => {
      expect(toggleQuietLocation(fakeQuietLocations, 'work')).toStrictEqual({
        ...fakeQuietLocations,
        work: true,
      });
    });
  });

  describe('The hasAnyQuietLocation() function', () => {
    describe('When only the break-in extension is enabled', () => {
      it('should return false', () => {
        expect(
          hasAnyQuietLocation({ ...noQuietLocation, includeBreakIn: true })
        ).toBe(false);
      });
    });

    describe('When a place is enabled', () => {
      it('should return true', () => {
        expect(hasAnyQuietLocation(fakeQuietLocations)).toBe(true);
      });
    });
  });

  describe('The isBreakInExtensionLocked() function', () => {
    describe('When no place and no break-in extension are enabled', () => {
      it('should lock the break-in extension', () => {
        expect(isBreakInExtensionLocked(noQuietLocation)).toBe(true);
      });
    });

    describe('When the break-in extension is still enabled without any place', () => {
      it('should let the user turn it off', () => {
        expect(
          isBreakInExtensionLocked({ ...noQuietLocation, includeBreakIn: true })
        ).toBe(false);
      });
    });

    describe('When a place is enabled', () => {
      it('should unlock the break-in extension', () => {
        expect(
          isBreakInExtensionLocked({ ...noQuietLocation, home: true })
        ).toBe(false);
      });
    });
  });
});
