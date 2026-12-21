import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { UpdateQuietLocationsDto } from './update-quiet-locations.dto';

describe('The UpdateQuietLocationsDto class', () => {
  const validatePayload = async (
    payload: Record<string, unknown>
  ): Promise<string[]> => {
    const errors = await validate(
      plainToInstance(UpdateQuietLocationsDto, payload)
    );
    return errors.map((error) => error.property);
  };

  describe('When every flag is a boolean', () => {
    it('should be valid', async () => {
      expect(
        await validatePayload({
          favorites: false,
          home: true,
          includeBreakIn: false,
          work: true,
        })
      ).toStrictEqual([]);
    });
  });

  describe('When a flag is missing', () => {
    it('should reject the missing flag', async () => {
      expect(
        await validatePayload({ favorites: false, home: true, work: true })
      ).toStrictEqual(['includeBreakIn']);
    });
  });

  describe('When a flag is not a boolean', () => {
    it('should reject the invalid flag', async () => {
      expect(
        await validatePayload({
          favorites: false,
          home: 'yes',
          includeBreakIn: false,
          work: true,
        })
      ).toStrictEqual(['home']);
    });
  });
});
